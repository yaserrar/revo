import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { Queue } from 'bullmq';
import { INSIGHTS_QUEUE, INSIGHTS_SCHEDULERS } from '@revo/shared';

/** Root of the monorepo and its .env (the same file every app reads). */
export const ROOT = resolve(import.meta.dirname, '../../../..');
const ROOT_ENV = resolve(ROOT, '.env');

/** Values from the root .env, without touching this process's environment. */
export function rootEnv(): Record<string, string | undefined> {
  try {
    return parseEnv(readFileSync(ROOT_ENV, 'utf8'));
  } catch {
    return {};
  }
}

export const MOCK_URL = 'http://localhost:4830';
export const WEB_URL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3831';

export type RunningWorker = { stop: () => Promise<void>; output: () => string };

const WORKER_DIR = resolve(ROOT, 'apps/worker');
let scanFixture: string | null = null;

/**
 * The script-built git repository the worker copies instead of cloning
 * (SCAN_FIXTURE_DIR, spec 4.3), built once per run: a scan job on a seeded repo
 * then analyses the fixture and never marks the seeded scans failed.
 */
function scanFixtureDir(): string {
  if (scanFixture) return scanFixture;
  const dir = join(mkdtempSync(join(tmpdir(), 'revo-e2e-scan-')), 'repo');
  execFileSync(resolve(WORKER_DIR, 'node_modules/.bin/tsx'), ['test/support/git-fixture.ts', dir], {
    cwd: WORKER_DIR,
    stdio: 'ignore',
  });
  scanFixture = dir;
  return dir;
}

/**
 * Starts the Revo worker (tsx, root .env) with extra environment, and waits
 * for "worker ready". The e2e suite owns it, so a test can restart it with
 * another engine (e.g. a failing Claude API). Digests go to log files, scans
 * read the git fixture, and package lookups go to the mock: nothing leaves the
 * machine. Call `clearInsightsQueue()` once the last worker stopped.
 */
export async function startWorker(extraEnv: Record<string, string> = {}): Promise<RunningWorker> {
  const workerDir = WORKER_DIR;
  const child: ChildProcess = spawn(
    resolve(workerDir, 'node_modules/.bin/tsx'),
    [`--env-file-if-exists=${ROOT_ENV}`, 'src/index.ts'],
    {
      cwd: workerDir,
      env: {
        ...process.env,
        APP_URL: WEB_URL,
        GITHUB_API_URL: MOCK_URL,
        REVO_ENGINE: 'fake',
        LOG_LEVEL: 'info',
        DIGEST_TRANSPORT: 'log',
        SCAN_FIXTURE_DIR: scanFixtureDir(),
        OSV_API_URL: `${MOCK_URL}/osv`,
        NPM_REGISTRY_URL: `${MOCK_URL}/npm`,
        PYPI_URL: `${MOCK_URL}/pypi`,
        ...extraEnv,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let log = '';
  const exited = new Promise<number | null>((done) => child.once('exit', (code) => done(code)));
  await new Promise<void>((ready, fail) => {
    const timer = setTimeout(() => fail(new Error(`worker did not start:\n${log}`)), 30_000);
    const onData = (chunk: Buffer) => {
      log += chunk.toString();
      if (log.includes('worker ready')) {
        clearTimeout(timer);
        ready();
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    void exited.then((code) => {
      clearTimeout(timer);
      fail(new Error(`worker exited with ${code}:\n${log}`));
    });
  });
  return {
    output: () => log,
    stop: async () => {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await exited;
    },
  };
}

/**
 * Removes what a worker leaves in Redis under the e2e prefix: the two
 * insights schedulers it upserts on start and every insights job (spec §9
 * W2-Z), plus the scan fixture. Returns what is left (both 0 when clean).
 */
export async function clearInsightsQueue(): Promise<{ schedulers: number; jobs: number }> {
  const prefix = process.env.REVO_QUEUE_PREFIX ?? 'revo-e2e';
  // Obliterating under the real prefix (`revo`) would wipe the user's own insights queue.
  if (!prefix.startsWith('revo-e2e'))
    throw new Error(
      `Refusing to clear the insights queue under ${prefix}: e2e prefixes start with revo-e2e.`,
    );
  const queue = new Queue(INSIGHTS_QUEUE, {
    connection: { url: process.env.REDIS_URL ?? rootEnv().REDIS_URL ?? 'redis://localhost:6379/7' },
    prefix,
  });
  try {
    await queue.removeJobScheduler(INSIGHTS_SCHEDULERS.daily);
    await queue.removeJobScheduler(INSIGHTS_SCHEDULERS.digest);
    await queue.obliterate({ force: true });
    const counts = await queue.getJobCounts();
    return {
      schedulers: await queue.getJobSchedulersCount(),
      jobs: Object.values(counts).reduce((sum, n) => sum + n, 0),
    };
  } finally {
    await queue.close();
    if (scanFixture) rmSync(resolve(scanFixture, '..'), { recursive: true, force: true });
    scanFixture = null;
  }
}

type Json = Record<string, unknown>;

/** Calls a mock GitHub test hook (POST /__mock/…) and returns its JSON. */
export async function mock<T = Json>(path: string, body?: Json): Promise<T> {
  const res = await fetch(`${MOCK_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`mock ${path} answered ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
}

/** Retries `read` until `done` accepts its value (polling the mock or the API). */
export async function waitFor<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  { timeoutMs = 45_000, what = 'condition' }: { timeoutMs?: number; what?: string } = {},
): Promise<T> {
  const until = Date.now() + timeoutMs;
  let last: T | undefined;
  while (Date.now() < until) {
    last = await read();
    if (done(last)) return last;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${what}. Last value: ${JSON.stringify(last)?.slice(0, 2000)}`);
}
