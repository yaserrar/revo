/**
 * The scan job end to end (spec 4.3, 4.4, 4.8, 8.2): revo_test rows, the
 * in-process mock GitHub (App, OSV, registries) and real git on the fixture.
 */
import { generateKeyPairSync, randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '@revo/db';
import { createGithubApp } from '@revo/github';
import { createMockGithubServer, MOCK_APP_ID } from '@revo/mock-github';
import { CodeScanDataSchema, DependencyScanDataSchema } from '@revo/shared';
import {
  createGitCheckout,
  ScanRefusedError,
  type RepoCheckout,
  type ScanEnv,
} from '../../src/scan/checkout';
import { isRetryable, RetryableError } from '../../src/insights/errors';
import { GitError, gitEnv, runGit, type GitRunner, type GitRunOptions } from '../../src/scan/git';
import { personKey } from '../../src/scan/ownership';
import { runScanJob, type ScanJobPayload } from '../../src/scan/run';
import { buildGitFixture, copyCheckout, fixtureBaseDate, fixtureHead } from '../support/git-fixture';

const DAY_MS = 86_400_000;
const installationGithubId = 910_000_000 + randomInt(1, 9_999_999);
const repoGithubId = installationGithubId + 1;
const login = `scan-test-${installationGithubId}`;
const fullName = `${login}/shop`;

// The mock's GET /repos/:owner/:repo answers size 2048 KB (2 MB) for the test repo, 404 for others.
const { server, app } = createMockGithubServer({ baseUrl: 'http://localhost' });
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
// Never fall back to DATABASE_URL: these rows belong in revo_test only.
if (!TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is not set');
const prisma: PrismaClient = createPrismaClient({ connectionString: TEST_DATABASE_URL });
const log = pino({ level: 'silent' });
const now = new Date();
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

let apiUrl = '';
let root = '';
let fixtureDir = '';
let repoId = '';
let installationId = '';
let github: ReturnType<typeof createGithubApp>;

type Call = { args: string[]; options: GitRunOptions };
/** Wraps the real git: records argv and env, and may rewrite the args or options of a call. */
function recordingGit(
  calls: Call[],
  rewrite: (args: string[], options: GitRunOptions) => [string[], GitRunOptions] = (a, o) => [a, o],
): GitRunner {
  return (args, options) => {
    calls.push({ args, options });
    return runGit(...rewrite(args, options));
  };
}

const scanEnv = (): ScanEnv => ({
  maxRepoMb: 300,
  timeoutMs: 30_000,
  osvApiUrl: `${apiUrl}/osv`,
  npmRegistryUrl: `${apiUrl}/npm`,
  pypiUrl: `${apiUrl}/pypi`,
});

const payload = (over: Partial<ScanJobPayload> = {}): ScanJobPayload => ({
  kind: 'scan',
  repoId,
  repoGithubId,
  installationGithubId,
  repoFullName: fullName,
  trigger: 'manual',
  ...over,
});

const fixtureCheckout = (calls: Call[] = [], extra: { maxRepoMb?: number } = {}) =>
  createGitCheckout({
    github,
    apiUrl,
    maxRepoMb: extra.maxRepoMb ?? 300,
    timeoutMs: 30_000,
    log,
    fixtureDir,
    git: recordingGit(calls),
  });

const run = (checkout: RepoCheckout, at: Date = now, over: Partial<ScanJobPayload> = {}) =>
  runScanJob(payload(over), { prisma, github, checkout, http: fetch, env: scanEnv(), log, now: at });

const rows = async () => {
  const scans = await prisma.repoScan.findMany({ where: { repoId }, orderBy: { kind: 'asc' } });
  return { code: scans.find((s) => s.kind === 'code')!, deps: scans.find((s) => s.kind === 'dependencies')! };
};

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  apiUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  app.addInstallation({
    id: installationGithubId,
    account: { id: installationGithubId, login, type: 'Organization' },
    repos: [{ id: repoGithubId, name: 'shop' }],
  });
  github = createGithubApp({ appId: MOCK_APP_ID, privateKey, apiUrl });
  root = await mkdtemp(join(tmpdir(), 'revo-scan-test-'));
  fixtureDir = await buildGitFixture(join(root, 'fixture'), { baseDate: fixtureBaseDate(now) });

  const installation = await prisma.installation.create({
    data: {
      githubId: BigInt(installationGithubId),
      accountLogin: login,
      accountType: 'Organization',
      accountGithubId: BigInt(installationGithubId),
    },
  });
  installationId = installation.id;
  const repo = await prisma.repo.create({
    data: {
      githubId: BigInt(repoGithubId),
      fullName,
      installationId: installation.id,
      settings: { create: { ignoreGlobs: ['src/api/**'] } },
    },
  });
  repoId = repo.id;
  await prisma.pullRequest.create({
    data: {
      repoId,
      number: 1,
      title: 'Money helpers',
      author: 'jonas-weber',
      baseRef: 'main',
      headRef: 'money',
      headSha: 'f'.repeat(40),
      url: `https://github.com/${fullName}/pull/1`,
    },
  });
});

afterAll(async () => {
  await prisma.installation.deleteMany({ where: { id: installationId } });
  await prisma.$disconnect();
  await rm(root, { recursive: true, force: true });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('runScanJob', () => {
  it('scans the fixture (SCAN_FIXTURE_DIR) and stores both kinds', async () => {
    const calls: Call[] = [];
    await run(fixtureCheckout(calls));

    const { code, deps } = await rows();
    for (const row of [code, deps]) {
      expect(row).toMatchObject({
        status: 'done',
        trigger: 'manual',
        error: null,
        headSha: fixtureHead(fixtureDir),
        defaultBranch: 'main',
      });
      expect(row.startedAt?.getTime()).toBe(now.getTime());
      expect(row.finishedAt?.getTime()).toBe(now.getTime());
      expect(row.dataAt?.getTime()).toBe(now.getTime());
    }

    const data = CodeScanDataSchema.parse(code.data);
    expect(data.since).toBe(new Date(now.getTime() - 90 * DAY_MS).toISOString());
    // Seven commits in 90 days; the 93-day shallow boundary is outside the window.
    expect(data.commits).toBe(7);
    expect(data.truncated).toBe(false);
    // Generated, built, lockfile, plain-text, symlinked and repo-ignored files are left out.
    expect(data.files.map((f) => f.path).sort()).toEqual([
      'package.json',
      'services/ml/train.py',
      'src/app/page.tsx',
      'src/lib/cart.ts',
      'src/lib/money.ts',
    ]);
    expect(data.files[0]).toMatchObject({
      path: 'src/lib/cart.ts',
      commits: 3,
      authors: 1,
      quadrant: 'hotspot',
    });
    expect(data.thresholds.commits).toBe(1);

    // Ownership: the bot's package.json bump counts for nobody, so "/" is not listed.
    expect(data.folders.map((f) => f.path)).not.toContain('/');
    const lib = data.folders.find((f) => f.path === 'src/lib')!;
    expect(lib.owners.map((o) => o.login)).toEqual(['maya-chen', 'jonas-weber']);
    expect(data.people).toEqual([
      { key: personKey('jonas@northwind.example'), login: 'jonas-weber', name: 'jonas-weber' },
      { key: personKey('12345+maya-chen@users.noreply.github.com'), login: 'maya-chen', name: 'Maya Chen' },
      { key: personKey('sam@contractor.example'), login: null, name: 'Sam Ortiz' },
    ]);
    // Commit emails stay in the worker: the stored scan names people by an opaque key.
    expect(JSON.stringify(code.data)).not.toMatch(/@(northwind|contractor)\.example|noreply\.github\.com/);

    const dependencies = DependencyScanDataSchema.parse(deps.data);
    expect(dependencies.packages.slice(0, 2).map((p) => [p.name, p.vulnerabilities[0]?.severity])).toEqual([
      ['jsonwebtoken', 'critical'],
      ['lodash', 'high'],
    ]);

    // The fixture is copied with the clone flags, after the size gate, and the temp dir is gone.
    const clone = calls.find((c) => c.args.includes('clone'))!;
    expect(clone.args).toEqual(
      expect.arrayContaining([
        '--no-tags',
        '--single-branch',
        '--no-recurse-submodules',
        '--no-local',
        `--shallow-since=${new Date(now.getTime() - 97 * DAY_MS).toISOString()}`,
      ]),
    );
    expect(clone.options.cwd).toMatch(/revo-scan-/);
    expect(existsSync(clone.options.cwd!)).toBe(false);
  });

  it('clones with --depth 1 when nothing was pushed in the window, and finds no history', async () => {
    const calls: Call[] = [];
    await run(fixtureCheckout(calls), new Date(now.getTime() + 200 * DAY_MS));
    const clones = calls.filter((c) => c.args.includes('clone'));
    expect(
      clones.map((c) => c.args.find((a) => a.startsWith('--shallow-since') || a === '--depth=1')),
    ).toEqual([expect.stringMatching(/^--shallow-since=/), '--depth=1']);
    const { code, deps } = await rows();
    expect(code.status).toBe('done');
    expect(CodeScanDataSchema.parse(code.data)).toMatchObject({
      commits: 0,
      files: [],
      folders: [],
      people: [],
    });
    expect(deps.status).toBe('done');
    expect(DependencyScanDataSchema.parse(deps.data).packages.length).toBeGreaterThan(0);
  });

  it('stores each kind on its own: a history that cannot be read fails code only', async () => {
    const dirs: string[] = [];
    const copy = copyCheckout(fixtureDir, dirs);
    const withoutGit: RepoCheckout = async (input) => {
      const result = await copy(input);
      await rm(join(result.dir, '.git'), { recursive: true, force: true });
      return result;
    };
    const before = await rows();
    await run(withoutGit);
    const { code, deps } = await rows();
    expect(code).toMatchObject({ status: 'failed', error: 'Revo could not read the history of this repo.' });
    // The last good result stays.
    expect(code.data).toEqual(before.code.data);
    expect(deps).toMatchObject({ status: 'done', error: null });
    expect(dirs.every((d) => !existsSync(d))).toBe(true);
  });

  it('refuses a repo above SCAN_MAX_REPO_MB and keeps the last data', async () => {
    const before = await rows();
    await run(fixtureCheckout([], { maxRepoMb: 1 }));
    const { code, deps } = await rows();
    for (const row of [code, deps])
      expect(row).toMatchObject({
        status: 'failed',
        error: 'This repo is larger than 1 MB, so Revo does not scan it.',
      });
    expect(code.data).toEqual(before.code.data);
    expect(deps.data).toEqual(before.deps.data);
  });

  it('fails without a retry when GitHub no longer shows the repo', async () => {
    await expect(run(fixtureCheckout(), now, { repoFullName: `${login}/gone` })).resolves.toBeUndefined();
    const { code } = await rows();
    expect(code).toMatchObject({ status: 'failed', error: 'Revo cannot see this repo on GitHub any more.' });
  });

  it('stores a GitHub outage and throws so the job is retried', async () => {
    app.failNext('GET', `/repos/${fullName}`, 503);
    const error = await run(fixtureCheckout()).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(RetryableError);
    expect(error).toMatchObject({ cause: { status: 503 } });
    expect(isRetryable(error)).toBe(true);
    const { code, deps } = await rows();
    expect(code).toMatchObject({
      status: 'failed',
      error: 'GitHub answered 503, so the scan could not start.',
    });
    expect(deps.status).toBe('failed');
  });

  it('stores a clone that cannot reach GitHub and throws an error the insights worker retries', async () => {
    const unreachable: RepoCheckout = () =>
      Promise.reject(
        new GitError('git clone failed', {
          exitCode: 128,
          stderr: "fatal: unable to access 'https://github.com/x/y.git/': Could not resolve host: github.com",
          timedOut: false,
          aborted: false,
        }),
      );
    const error = await run(unreachable).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(RetryableError);
    expect(isRetryable(error)).toBe(true);
    const { code, deps } = await rows();
    for (const row of [code, deps])
      expect(row).toMatchObject({ status: 'failed', error: 'GitHub could not be reached during the clone.' });
  });

  it('does nothing for a repo that left Revo', async () => {
    await expect(run(fixtureCheckout(), now, { repoId: 'missing-repo-id' })).resolves.toBeUndefined();
  });
});

describe('gitEnv', () => {
  it('scopes the Authorization header to the clone origin', () => {
    const env = gitEnv({ extraHeader: { baseUrl: 'https://github.com/', value: 'Authorization: Basic x' } });
    expect(env).toMatchObject({
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
      GIT_CONFIG_VALUE_0: 'Authorization: Basic x',
    });
    expect(gitEnv().GIT_CONFIG_COUNT).toBeUndefined();
  });
});

describe('createGitCheckout', () => {
  it('clones over HTTPS-style URLs with the token in git config env only, never argv, URL or .git/config', async () => {
    // A bare copy of the fixture where the clone URL points (file:// stands in for github.com).
    const remote = join(root, 'remote');
    await runGit(['clone', '--bare', '-q', fixtureDir, join(remote, login, 'shop.git')], {
      env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1' },
      timeoutMs: 30_000,
    });
    const calls: Call[] = [];
    const checkout = createGitCheckout({
      github,
      apiUrl: `file://${remote}`,
      maxRepoMb: 300,
      timeoutMs: 30_000,
      log,
      // Only this test allows the file transport, so the clone can reach the bare repo.
      git: recordingGit(calls, (args, options) => [
        args.map((a) => (a === 'protocol.file.allow=never' ? 'protocol.file.allow=always' : a)),
        options,
      ]),
    });
    const result = await checkout({
      repoFullName: fullName,
      installationGithubId,
      repoGithubId,
      since: new Date(now.getTime() - 97 * DAY_MS),
      signal: new AbortController().signal,
    });
    try {
      expect(result.headSha).toBe(fixtureHead(fixtureDir));
      expect(result.defaultBranch).toBe('main');

      const clone = calls.find((c) => c.args.includes('clone'))!;
      expect(clone.args).toEqual(
        expect.arrayContaining([
          '-c',
          'core.hooksPath=/dev/null',
          'core.fsmonitor=false',
          'filter.lfs.smudge=',
          'filter.lfs.process=',
          'filter.lfs.required=false',
          'protocol.file.allow=never',
          `file://${remote}/${login}/shop.git`,
        ]),
      );
      const header = clone.options.env.GIT_CONFIG_VALUE_0!;
      expect(clone.options.env).toMatchObject({
        GIT_CONFIG_COUNT: '1',
        // Scoped to the clone's origin: a redirect elsewhere never gets the header.
        GIT_CONFIG_KEY_0: `http.file://${remote}/.extraHeader`,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_TERMINAL_PROMPT: '0',
        GIT_LFS_SKIP_SMUDGE: '1',
        HOME: join(clone.options.cwd!, 'home'),
      });
      const token = Buffer.from(header.replace('Authorization: Basic ', ''), 'base64').toString('utf8');
      expect(token).toMatch(/^x-access-token:ghs_/);
      const secret = token.slice('x-access-token:'.length);

      for (const call of calls) {
        expect(call.args.join(' ')).not.toContain('ghs_');
        expect(call.args.join(' ')).not.toContain(secret);
      }
      const config = await readFile(join(result.dir, '.git', 'config'), 'utf8');
      expect(config).not.toContain('ghs_');
      expect(config.toLowerCase()).not.toContain('extraheader');
      // Later commands (rev-parse) carry no token at all.
      for (const call of calls.filter((c) => !c.args.includes('clone')))
        expect(call.options.env.GIT_CONFIG_VALUE_0).toBeUndefined();
    } finally {
      await result.cleanup();
    }
    expect(existsSync(result.dir)).toBe(false);
  });

  it('removes the temp dir when the clone times out', async () => {
    const calls: Call[] = [];
    const checkout = createGitCheckout({
      github,
      apiUrl,
      maxRepoMb: 300,
      timeoutMs: 30_000,
      log,
      fixtureDir,
      // The clone gets 1 ms instead of 30 s.
      git: recordingGit(calls, (args, options) => [
        args,
        args.includes('clone') ? { ...options, timeoutMs: 1 } : options,
      ]),
    });
    const attempt = checkout({
      repoFullName: fullName,
      installationGithubId,
      repoGithubId,
      since: new Date(now.getTime() - 97 * DAY_MS),
      signal: new AbortController().signal,
    });
    await expect(attempt).rejects.toBeInstanceOf(ScanRefusedError);
    await expect(attempt).rejects.toThrow('The clone took longer than 30 s, so Revo stopped the scan.');
    expect(existsSync(calls[0]!.options.cwd!)).toBe(false);
  });

  it('removes the temp dir when the scan is aborted', async () => {
    const calls: Call[] = [];
    const controller = new AbortController();
    controller.abort();
    const attempt = fixtureCheckout(calls)({
      repoFullName: fullName,
      installationGithubId,
      repoGithubId,
      since: new Date(now.getTime() - 97 * DAY_MS),
      signal: controller.signal,
    });
    await expect(attempt).rejects.toThrow('The scan was stopped before the clone finished.');
    expect(existsSync(calls[0]!.options.cwd!)).toBe(false);
  });
});
