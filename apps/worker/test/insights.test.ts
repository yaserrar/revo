import { randomBytes } from 'node:crypto';
import { Queue, type Job } from 'bullmq';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeRepoSnapshot } from '@revo/db/insights';
import {
  INSIGHTS_QUEUE,
  INSIGHTS_SCHEDULE,
  INSIGHTS_SCHEDULERS,
  insightsJobId,
  insightsJobIdPrefix,
  RepoSnapshotDataSchema,
  type InsightsRepoJobPayload,
} from '@revo/shared';
import { repoJob, runDailyTick, scanDue, SCAN_AGAIN_AFTER_MS } from '../src/insights/daily';
import { isRetryable, RetryableError } from '../src/insights/errors';
import { FLOW_SYNC_MAX_PRS, runFlowSync } from '../src/insights/flow-sync';
import { removeInsightsSchedulers, upsertInsightsSchedulers } from '../src/insights/schedulers';
import { parseDay, runSnapshotJob } from '../src/insights/snapshot';
import { createInsightsWorker, runInsightsJob } from '../src/insights-worker';
import { bullConnection } from '../src/redis';
import { syncPullRequestReviews } from '../src/review/reviewers';
import { createWorld, TEST_DATABASE_URL, type World } from './world';

// The flow sync's per-PR work belongs to the review package (W2-DE); here only which PRs it is asked for.
vi.mock('../src/review/reviewers', () => ({ syncPullRequestReviews: vi.fn(async () => undefined) }));
const syncMock = vi.mocked(syncPullRequestReviews);

const REDIS_URL = process.env.REDIS_URL;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

describe('scanDue', () => {
  const now = new Date('2026-12-10T03:00:00Z');
  const at = (msAgo: number) => new Date(now.getTime() - msAgo);
  it('is due without a scan of each kind, or when one is older than 20 h', () => {
    expect(scanDue([], now)).toBe(true);
    expect(scanDue([{ kind: 'code', startedAt: at(HOUR), finishedAt: at(HOUR) }], now)).toBe(true);
    const fresh = [
      { kind: 'code', startedAt: at(19 * HOUR), finishedAt: at(19 * HOUR) },
      { kind: 'dependencies', startedAt: at(19 * HOUR), finishedAt: null },
    ];
    expect(scanDue(fresh, now)).toBe(false);
    expect(
      scanDue(
        [fresh[0]!, { kind: 'dependencies', startedAt: null, finishedAt: at(SCAN_AGAIN_AFTER_MS + 1) }],
        now,
      ),
    ).toBe(true);
  });
});

describe('isRetryable', () => {
  const coded = (code: string) => Object.assign(new Error(code), { code });
  it('retries network failures and temporary SMTP replies, nothing else', () => {
    expect(isRetryable(new RetryableError('Slack is unavailable'))).toBe(true);
    expect(isRetryable(new TypeError('fetch failed', { cause: coded('ECONNREFUSED') }))).toBe(true);
    expect(isRetryable(new DOMException('The operation timed out.', 'TimeoutError'))).toBe(true);
    expect(isRetryable(coded('ECONNECTION'))).toBe(true);
    expect(isRetryable(coded('P1001'))).toBe(true);
    expect(isRetryable(Object.assign(new Error('mailbox busy'), { responseCode: 450 }))).toBe(true);
    expect(isRetryable(Object.assign(new Error('no such user'), { responseCode: 550 }))).toBe(false);
    expect(isRetryable(new Error('scan not built'))).toBe(false);
    expect(isRetryable(coded('P2003'))).toBe(false);
  });
});

describe('parseDay', () => {
  it('reads YYYY-MM-DD as midnight UTC and refuses anything else', () => {
    expect(parseDay('2026-12-09').toISOString()).toBe('2026-12-09T00:00:00.000Z');
    expect(() => parseDay('2026-02-30')).toThrow('Invalid snapshot day');
    expect(() => parseDay('20261209')).toThrow('Invalid snapshot day');
  });
});

describe.runIf(Boolean(TEST_DATABASE_URL && REDIS_URL))('insights jobs (revo_test, Redis db 7)', () => {
  let world: World;
  let queue: Queue;
  const prefix = `revo-test-${randomBytes(4).toString('hex')}`;
  const log = () => world.deps().log;

  beforeAll(async () => {
    world = await createWorld();
    queue = new Queue(INSIGHTS_QUEUE, { connection: bullConnection(REDIS_URL!), prefix });
    await queue.waitUntilReady();
  });
  afterAll(async () => {
    await removeInsightsSchedulers(queue);
    await queue.obliterate({ force: true });
    await queue.close();
    await world.close();
  });
  beforeEach(async () => {
    syncMock.mockReset();
    syncMock.mockResolvedValue(undefined);
    await queue.obliterate({ force: true });
  });

  const myJobs = async () =>
    (await queue.getJobs(['waiting', 'delayed', 'prioritized']))
      .filter((j) => j.id?.startsWith(insightsJobIdPrefix(world.repoGithubId)))
      .map((j) => j.id!)
      .sort();

  it('fans the daily tick out to a snapshot of yesterday, a due scan and a flow sync, once', async () => {
    const now = new Date('2026-12-10T03:00:00Z');
    const deps = { prisma: world.prisma, queue, log: log() };
    await runDailyTick(deps, now);
    const ids = {
      repoId: world.repo.id,
      repoGithubId: world.repoGithubId,
      installationGithubId: Number(world.installation.githubId),
      repoFullName: world.repo.fullName,
    };
    const expected = [
      insightsJobId({
        kind: 'snapshot',
        repoId: ids.repoId,
        repoGithubId: ids.repoGithubId,
        day: '2026-12-09',
      }),
      insightsJobId({ kind: 'scan', ...ids, trigger: 'schedule' }, undefined, now),
      insightsJobId({ kind: 'flow-sync', ...ids }, undefined, now),
    ].sort();
    expect(await myJobs()).toEqual(expected);
    const snapshot = await queue.getJob(expected.find((id) => id.includes('-snapshot-'))!);
    expect(snapshot?.name).toBe('snapshot');
    expect(snapshot?.data).toEqual({
      kind: 'snapshot',
      repoId: ids.repoId,
      repoGithubId: ids.repoGithubId,
      day: '2026-12-09',
    });
    expect(snapshot?.opts.attempts).toBe(3);

    // A retried tick (or a second worker) adds nothing new.
    await runDailyTick(deps, now);
    expect(await myJobs()).toEqual(expected);
  });

  it('skips the scan when both kinds were scanned in the last 20 hours, and suspended installations', async () => {
    const now = new Date();
    await world.prisma.repoScan.createMany({
      data: (['code', 'dependencies'] as const).map((kind) => ({
        repoId: world.repo.id,
        kind,
        status: 'done' as const,
        startedAt: new Date(now.getTime() - 2 * HOUR),
        finishedAt: new Date(now.getTime() - HOUR),
      })),
    });
    try {
      await runDailyTick({ prisma: world.prisma, queue, log: log() }, now);
      const kinds = (await myJobs()).map((id) => id.split('-')[2]);
      expect(kinds.sort()).toEqual(['flow', 'snapshot']);

      await queue.obliterate({ force: true });
      await world.prisma.installation.update({
        where: { id: world.installation.id },
        data: { suspendedAt: now },
      });
      await runDailyTick({ prisma: world.prisma, queue, log: log() }, now);
      expect(await myJobs()).toEqual([]);
    } finally {
      await world.prisma.installation.update({
        where: { id: world.installation.id },
        data: { suspendedAt: null },
      });
      await world.prisma.repoScan.deleteMany({ where: { repoId: world.repo.id } });
    }
  });

  it('upserts one snapshot row per repo and day with the metrics core values', async () => {
    const pr = await world.prisma.pullRequest.create({
      data: {
        repoId: world.repo.id,
        number: 1,
        title: 'Add order totals',
        author: 'dana',
        baseRef: 'main',
        headRef: 'totals',
        headSha: 'a'.repeat(40),
        url: 'https://github.com/acme/shop/pull/1',
        openedAt: new Date('2026-12-08T09:00:00Z'),
      },
    });
    await world.prisma.review.create({
      data: {
        pullRequestId: pr.id,
        repoId: world.repo.id,
        headSha: pr.headSha,
        model: 'claude-sonnet-5-5',
        status: 'done',
        score: 82,
        passed: true,
        createdAt: new Date('2026-12-09T10:00:00Z'),
      },
    });
    try {
      const payload = {
        kind: 'snapshot' as const,
        repoId: world.repo.id,
        repoGithubId: world.repoGithubId,
        day: '2026-12-09',
      };
      const deps = { prisma: world.prisma, log: log() };
      expect(await runSnapshotJob(payload, deps)).toEqual({ written: true });
      expect(await runSnapshotJob(payload, deps)).toEqual({ written: true });
      const rows = await world.prisma.repoSnapshot.findMany({ where: { repoId: world.repo.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.day.toISOString()).toBe('2026-12-09T00:00:00.000Z');
      const data = RepoSnapshotDataSchema.parse(rows[0]!.data);
      expect(data).toEqual(await computeRepoSnapshot(world.prisma, world.repo.id, parseDay('2026-12-09')));
      expect(data.byRange['7d'].reviewRuns).toBe(1);
      expect(data.byRange['7d'].avgScore).toBe(82);

      expect(await runSnapshotJob({ ...payload, repoId: 'gone' }, deps)).toEqual({ written: false });
    } finally {
      await world.prisma.repoSnapshot.deleteMany({ where: { repoId: world.repo.id } });
      await world.prisma.pullRequest.deleteMany({ where: { repoId: world.repo.id } });
    }
  });

  it('asks for the reviews of open and recently closed PRs not read in 12 hours, oldest read first', async () => {
    const now = new Date('2026-12-10T03:00:00Z');
    const ago = (ms: number) => new Date(now.getTime() - ms);
    const pr = (number: number, extra: object) => ({
      repoId: world.repo.id,
      number,
      title: `PR ${number}`,
      author: 'dana',
      baseRef: 'main',
      headRef: `b${number}`,
      headSha: String(number).padStart(40, '0'),
      url: `https://github.com/acme/shop/pull/${number}`,
      ...extra,
    });
    await world.prisma.pullRequest.createMany({
      data: [
        pr(10, { state: 'open', reviewsSyncedAt: null }),
        pr(11, { state: 'open', reviewsSyncedAt: ago(HOUR) }), // read an hour ago
        pr(12, { state: 'merged', mergedAt: ago(DAY), reviewsSyncedAt: ago(13 * HOUR) }),
        pr(13, { state: 'closed', closedAt: ago(5 * DAY), reviewsSyncedAt: null }), // closed too long ago
        pr(14, { state: 'open', draft: true, reviewsSyncedAt: ago(2 * DAY) }),
      ],
    });
    const payload = {
      kind: 'flow-sync' as const,
      repoId: world.repo.id,
      repoGithubId: world.repoGithubId,
      installationGithubId: Number(world.installation.githubId),
      repoFullName: world.repo.fullName,
    };
    const deps = { prisma: world.prisma, github: world.deps().github, log: log() };
    try {
      expect(await runFlowSync(payload, deps, now)).toEqual({ synced: 3, skipped: 0 });
      expect(syncMock.mock.calls.map((c) => c[3].number)).toEqual([10, 14, 12]);
      for (const call of syncMock.mock.calls) {
        expect(call[2]).toEqual({ owner: world.repo.fullName.split('/')[0], repo: 'shop' });
        expect(call[4]).toEqual({ refreshPr: true });
      }

      // A PR GitHub refuses for good is skipped; an outage stops the run for a retry.
      syncMock.mockReset();
      syncMock.mockRejectedValueOnce(new Error('Not Found')).mockResolvedValue(undefined);
      expect(await runFlowSync(payload, deps, now)).toEqual({ synced: 2, skipped: 1 });
      syncMock.mockReset();
      syncMock.mockRejectedValue(new RetryableError('GitHub is unavailable'));
      await expect(runFlowSync(payload, deps, now)).rejects.toThrow('GitHub is unavailable');
      expect(syncMock).toHaveBeenCalledTimes(1);

      expect(await runFlowSync({ ...payload, repoId: 'gone' }, deps, now)).toEqual({ synced: 0, skipped: 0 });
      expect(FLOW_SYNC_MAX_PRS).toBe(100);
    } finally {
      await world.prisma.pullRequest.deleteMany({ where: { repoId: world.repo.id } });
    }
  });

  it('keeps one of each scheduler however often it is upserted, and removes both', async () => {
    await upsertInsightsSchedulers(queue);
    await upsertInsightsSchedulers(queue);
    const schedulers = await queue.getJobSchedulers();
    expect(schedulers.map((s) => [s.key, s.pattern, s.tz]).sort()).toEqual(
      [
        [INSIGHTS_SCHEDULERS.daily, INSIGHTS_SCHEDULE.daily.pattern, 'UTC'],
        [INSIGHTS_SCHEDULERS.digest, INSIGHTS_SCHEDULE.digest.pattern, 'UTC'],
      ].sort(),
    );
    // One delayed tick each, waiting for its next time: nothing runs at start.
    const delayed = await queue.getDelayed();
    expect(delayed.map((j) => j.name).sort()).toEqual(['daily-tick', 'digest-tick']);
    expect(delayed.every((j) => j.delay > 0)).toBe(true);
    expect(await queue.getWaitingCount()).toBe(0);

    await removeInsightsSchedulers(queue);
    expect(await queue.getJobSchedulersCount()).toBe(0);
  });

  it('retries every error a scan throws: the scan has already stored the failure', async () => {
    const deps = {
      ...world.deps(),
      queue,
      checkout: async () => {
        throw new TypeError('fetch failed');
      },
      http: fetch,
      scanEnv,
      digest: unusedDigest,
      appUrl: 'https://revo.example.com',
    };
    const payload = {
      kind: 'scan' as const,
      repoId: world.repo.id,
      repoGithubId: world.repoGithubId,
      installationGithubId: Number(world.installation.githubId),
      repoFullName: world.repo.fullName,
      trigger: 'schedule' as const,
    };
    try {
      const err = await runInsightsJob(payload, deps, new Date()).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(RetryableError);
      expect(isRetryable(err)).toBe(true);
      const scans = await world.prisma.repoScan.findMany({ where: { repoId: world.repo.id } });
      expect(scans.map((s) => s.status)).toEqual(['failed', 'failed']);
    } finally {
      await world.prisma.repoScan.deleteMany({ where: { repoId: world.repo.id } });
    }
  });

  it('runs jobs through the worker and fails bad ones without retrying', async () => {
    const worker = createInsightsWorker(
      {
        ...world.deps(),
        queue,
        checkout: unusedCheckout,
        http: fetch,
        scanEnv,
        digest: unusedDigest,
        appUrl: 'https://revo.example.com',
      },
      { connection: bullConnection(REDIS_URL!), prefix, concurrency: 1 },
    );
    const settled = new Map<string, { ok: boolean; attempts: number; error?: string }>();
    worker.on('completed', (job: Job) => settled.set(job.id!, { ok: true, attempts: job.attemptsMade }));
    worker.on('failed', (job, err) =>
      settled.set(job!.id!, { ok: false, attempts: job!.attemptsMade, error: err.message }),
    );
    try {
      const day = new Date(Date.now() - DAY).toISOString().slice(0, 10);
      const snapshot: InsightsRepoJobPayload = {
        kind: 'snapshot',
        repoId: world.repo.id,
        repoGithubId: world.repoGithubId,
        day,
      };
      const job = repoJob(snapshot, new Date());
      await queue.add(job.name, job.data, job.opts);
      await queue.add(
        'snapshot',
        { kind: 'snapshot', repoId: world.repo.id },
        { attempts: 3, jobId: 'insights-bad' },
      );
      await waitFor(() => settled.size === 2);
      expect(settled.get(job.opts.jobId)).toEqual({ ok: true, attempts: 1 });
      expect(settled.get('insights-bad')).toMatchObject({
        ok: false,
        attempts: 1,
        error: 'Invalid insights job snapshot',
      });
      expect(await world.prisma.repoSnapshot.count({ where: { repoId: world.repo.id } })).toBe(1);
    } finally {
      await worker.close();
      await world.prisma.repoSnapshot.deleteMany({ where: { repoId: world.repo.id } });
    }
  });
});

const scanEnv = {
  maxRepoMb: 300,
  timeoutMs: 1000,
  osvApiUrl: 'http://localhost:1',
  npmRegistryUrl: 'http://localhost:1',
  pypiUrl: 'http://localhost:1',
};
const unusedCheckout = async () => {
  throw new Error('no scan in this test');
};
const unusedDigest = {
  transport: { kind: 'log' as const, send: async () => undefined, close: () => undefined },
  secrets: null,
  signer: null,
  allowLocalSlack: true,
};

async function waitFor(check: () => boolean, timeoutMs = 15_000) {
  const until = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
}
