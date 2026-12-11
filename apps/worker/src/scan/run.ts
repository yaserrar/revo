/**
 * The `scan` job (spec 4.3, 4.4, 4.8): clone the repo, then the code scan
 * (hotspots + ownership) and the dependency scan, each stored in its own
 * RepoScan row. Marks both rows running first, writes `data`/`dataAt`/
 * `status`/`error` per kind (a failed kind keeps its last good `data`), always
 * removes the temp dir.
 *
 * Never throws for analysis errors or refusals (too large, no access, clone
 * refused): those are stored as `failed` with a short message. It throws only
 * when another attempt can succeed (GitHub rate limits and 5xx, network
 * errors, git failing to reach the server), after storing the failure, as a
 * `RetryableError` (the original error is its `cause`), so the insights worker
 * retries it; the last attempt leaves the rows `failed`.
 */
import type { Prisma, PrismaClient } from '@revo/db';
import { githubErrorStatus, isGithubRateLimit, type GithubApp } from '@revo/github';
import { SCAN_KINDS, type InsightsJobPayload, type ScanKind } from '@revo/shared';
import { RetryableError } from '../insights/errors';
import type { Logger } from '../logger';
import {
  ScanRefusedError,
  isGitNetworkError,
  type CheckoutResult,
  type RepoCheckout,
  type ScanEnv,
} from './checkout';
import { historySince, scanCode } from './code';
import { scanDependencies } from './dependencies';
import { GitError } from './git';

export type ScanJobPayload = Extract<InsightsJobPayload, { kind: 'scan' }>;

export type ScanDeps = {
  prisma: PrismaClient;
  github: GithubApp;
  checkout: RepoCheckout;
  /** fetch for OSV and the package registries (injected in tests). */
  http: typeof fetch;
  env: ScanEnv;
  log: Logger;
  /** The scan's clock (tests); defaults to the current time. */
  now?: Date;
};

/** The clone reaches a week past the 90 days, so a shallow clone's boundary commits fall outside the history. */
const CLONE_MARGIN_DAYS = 7;
const DAY_MS = 86_400_000;

const NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function isNetworkError(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && NETWORK_CODES.has(code)) return true;
    if (e instanceof TypeError && e.message === 'fetch failed') return true;
  }
  return false;
}

export type ScanFailure = { message: string; retryable: boolean };

/** A stored message (never a token, URL or code) and whether another attempt can succeed. */
export function describeScanFailure(err: unknown): ScanFailure {
  if (err instanceof ScanRefusedError) return { message: err.message, retryable: false };
  if (isGitNetworkError(err))
    return { message: 'GitHub could not be reached during the clone.', retryable: true };
  if (err instanceof GitError)
    return {
      message: err.details.timedOut
        ? 'Reading the repo history took too long, so Revo stopped the scan.'
        : 'Revo could not read the history of this repo.',
      retryable: false,
    };
  const status = githubErrorStatus(err);
  if (status === 404) return { message: 'Revo cannot see this repo on GitHub any more.', retryable: false };
  if (status !== null) {
    const retryable = status >= 500 || isGithubRateLimit(err);
    return {
      message: retryable
        ? `GitHub answered ${status}, so the scan could not start.`
        : `GitHub refused access to this repo (${status}).`,
      retryable,
    };
  }
  if (isNetworkError(err))
    return { message: 'GitHub could not be reached, so the scan could not start.', retryable: true };
  return { message: 'Revo could not scan this repo.', retryable: false };
}

export async function runScanJob(payload: ScanJobPayload, deps: ScanDeps): Promise<void> {
  const { prisma } = deps;
  const clock = () => deps.now ?? new Date();
  const startedAt = clock();
  const log = deps.log.child({
    repo: payload.repoFullName,
    repoId: payload.repoId,
    trigger: payload.trigger,
  });

  const repo = await prisma.repo.findUnique({
    where: { id: payload.repoId },
    select: { id: true, settings: { select: { ignoreGlobs: true } } },
  });
  if (!repo) {
    log.info('scan skipped: the repo is no longer in Revo');
    return;
  }

  await prisma.$transaction(
    SCAN_KINDS.map((kind) =>
      prisma.repoScan.upsert({
        where: { repoId_kind: { repoId: repo.id, kind } },
        create: { repoId: repo.id, kind, status: 'running', trigger: payload.trigger, startedAt },
        update: { status: 'running', trigger: payload.trigger, startedAt, error: null },
      }),
    ),
  );

  const markFailed = (kinds: readonly ScanKind[], message: string) =>
    prisma.$transaction(
      kinds.map((kind) =>
        prisma.repoScan.update({
          where: { repoId_kind: { repoId: repo.id, kind } },
          data: { status: 'failed', error: message, finishedAt: clock() },
        }),
      ),
    );

  const controller = new AbortController();
  let checkout: CheckoutResult;
  try {
    checkout = await deps.checkout({
      repoFullName: payload.repoFullName,
      installationGithubId: payload.installationGithubId,
      repoGithubId: payload.repoGithubId,
      since: new Date(historySince(startedAt).getTime() - CLONE_MARGIN_DAYS * DAY_MS),
      signal: controller.signal,
    });
  } catch (err) {
    const failure = describeScanFailure(err);
    log.warn(
      { err: err instanceof Error ? err.message : String(err), retryable: failure.retryable },
      'scan checkout failed',
    );
    await markFailed(SCAN_KINDS, failure.message);
    if (!failure.retryable) return;
    const retry = new RetryableError(failure.message);
    retry.cause = err;
    throw retry;
  }

  const store = async (kind: ScanKind, analyse: () => Promise<Prisma.InputJsonValue>) => {
    const began = Date.now();
    try {
      const data = await analyse();
      const at = clock();
      await prisma.repoScan.update({
        where: { repoId_kind: { repoId: repo.id, kind } },
        data: {
          status: 'done',
          error: null,
          data,
          dataAt: at,
          finishedAt: at,
          headSha: checkout.headSha,
          defaultBranch: checkout.defaultBranch,
        },
      });
      log.info({ kind, durationMs: Date.now() - began }, 'scan done');
    } catch (err) {
      const failure = describeScanFailure(err);
      log.warn({ kind, err: err instanceof Error ? err.message : String(err) }, 'scan analysis failed');
      await markFailed([kind], failure.retryable ? 'Revo could not scan this repo.' : failure.message);
    }
  };

  try {
    const authors = await prisma.pullRequest.findMany({
      where: { repoId: repo.id },
      distinct: ['author'],
      select: { author: true },
    });
    await store('code', () =>
      scanCode({
        dir: checkout.dir,
        headSha: checkout.headSha,
        defaultBranch: checkout.defaultBranch,
        now: startedAt,
        ignoreGlobs: repo.settings?.ignoreGlobs ?? [],
        prAuthorLogins: authors.map((a) => a.author),
        signal: controller.signal,
      }),
    );
    await store('dependencies', () =>
      scanDependencies({
        dir: checkout.dir,
        headSha: checkout.headSha,
        defaultBranch: checkout.defaultBranch,
        now: clock(),
        urls: {
          osvApiUrl: deps.env.osvApiUrl,
          npmRegistryUrl: deps.env.npmRegistryUrl,
          pypiUrl: deps.env.pypiUrl,
        },
        http: deps.http,
        signal: controller.signal,
      }),
    );
  } finally {
    controller.abort();
    await checkout.cleanup();
  }
}
