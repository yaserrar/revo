import { z } from 'zod';
import { REVIEW_TRIGGERS } from './constants';

/** BullMQ queue that carries review jobs from apps/web to apps/worker. */
export const REVIEW_QUEUE = 'reviews';

/** BullMQ key prefix so Revo never collides with other apps on the same Redis. */
export const QUEUE_PREFIX = 'revo';

export const ReviewJobPayloadSchema = z.object({
  installationGithubId: z.number().int().positive(),
  repoGithubId: z.number().int().positive(),
  /** owner/name, for logs and API calls. */
  repoFullName: z.string().min(3),
  prNumber: z.number().int().positive(),
  headSha: z.string().regex(/^[0-9a-f]{7,64}$/i, 'headSha must be a git SHA'),
  trigger: z.enum(REVIEW_TRIGGERS),
  /** Revo user id for manual "Review again". */
  requestedByUserId: z.string().optional(),
  /** X-GitHub-Delivery of the webhook that caused the job (auto trigger). */
  deliveryId: z.string().optional(),
  /** ISO time the job was enqueued. */
  enqueuedAt: z.string(),
});
export type ReviewJobPayload = z.infer<typeof ReviewJobPayloadSchema>;

/** Name given to every job in the queue. */
export const REVIEW_JOB_NAME = 'review';

/**
 * Debounce key, one per PR (spec 6). Used as BullMQ's
 * `deduplication: { id, replace: true, keepLastIfActive: true }` together with
 * `delay`: a new push replaces the job still waiting for that PR, and a push
 * during a running review is kept and runs when it finishes.
 * BullMQ ids may not contain ":".
 */
export function reviewDebounceKey(repoGithubId: number, prNumber: number): string {
  return `pr-${repoGithubId}-${prNumber}`;
}

/**
 * Job id: the commit plus a nonce unique to each enqueue, so a commit can be
 * queued again after its earlier job finished (BullMQ ignores an add whose id
 * still exists, even a completed one kept for history). Idempotency per head
 * SHA (spec 6) is the Review row: the webhook and the worker check it.
 * BullMQ ids may not contain ":". All ids of a repo start with `review-<repo>-`.
 */
export function reviewJobId(
  p: Pick<ReviewJobPayload, 'repoGithubId' | 'prNumber' | 'headSha' | 'trigger'>,
  nonce: string,
): string {
  return `review-${p.repoGithubId}-${p.prNumber}-${p.headSha.toLowerCase()}-${p.trigger}-${nonce}`;
}

/** Prefix of every job id of a repo (to purge them when the repo or its installation goes away). */
export function reviewJobIdPrefix(repoGithubId: number): string {
  return `review-${repoGithubId}-`;
}

/** Default job options: 1 try + 2 retries with exponential backoff (spec 7.9). */
export const REVIEW_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 15_000 },
  removeOnComplete: { age: 7 * 24 * 3600, count: 1_000 },
  removeOnFail: { age: 30 * 24 * 3600 },
};

/**
 * Options for `queue.add(REVIEW_JOB_NAME, payload, opts)`. Automatic reviews
 * wait `debounceMs` and replace a job still delayed for the same PR; while a
 * review of that PR runs, the newest push is kept and starts after it
 * (`keepLastIfActive`). Manual reviews run now. `nonce` is unique per enqueue.
 */
export function reviewJobAddOptions(payload: ReviewJobPayload, debounceMs: number, nonce: string) {
  const jobId = reviewJobId(payload, nonce);
  if (payload.trigger === 'manual') return { ...REVIEW_JOB_OPTIONS, jobId };
  return {
    ...REVIEW_JOB_OPTIONS,
    jobId,
    delay: debounceMs,
    deduplication: {
      id: reviewDebounceKey(payload.repoGithubId, payload.prNumber),
      replace: true,
      keepLastIfActive: true,
    },
  };
}

// ── Insights queue (docs/specs/repo-insights.md §6.6) ───────────────────────

/** BullMQ queue for repo insights: daily ticks, snapshots, scans, flow syncs and digests. */
export const INSIGHTS_QUEUE = 'insights';

const ScanTriggerSchema = z.enum(['schedule', 'manual']);

export const InsightsJobPayloadSchema = z.discriminatedUnion('kind', [
  /** Daily scheduler (03:00 UTC): fans out snapshot, scan and flow-sync jobs per repo. */
  z.object({ kind: z.literal('daily-tick') }),
  /** Hourly scheduler: enqueues the weekly digests due now. */
  z.object({ kind: z.literal('digest-tick') }),
  z.object({
    kind: z.literal('snapshot'),
    repoId: z.string(),
    repoGithubId: z.number(),
    /** UTC day, YYYY-MM-DD. */
    day: z.string(),
  }),
  z.object({
    kind: z.literal('scan'),
    repoId: z.string(),
    repoGithubId: z.number(),
    installationGithubId: z.number(),
    repoFullName: z.string(),
    trigger: ScanTriggerSchema,
  }),
  z.object({
    kind: z.literal('flow-sync'),
    repoId: z.string(),
    repoGithubId: z.number(),
    installationGithubId: z.number(),
    repoFullName: z.string(),
  }),
  z.object({
    kind: z.literal('digest'),
    repoId: z.string(),
    repoGithubId: z.number(),
    /** ISO week, e.g. 2026-W50 (`isoWeek`). */
    week: z.string(),
    /** Present for "Send a test": one address (email channel) or the saved Slack webhook. */
    test: z.object({ email: z.string().email().optional(), requestedByUserId: z.string() }).optional(),
  }),
]);
export type InsightsJobPayload = z.infer<typeof InsightsJobPayloadSchema>;
export type InsightsJobKind = InsightsJobPayload['kind'];
/** A job about one repo (everything but the scheduler ticks). */
export type InsightsRepoJobPayload = Exclude<InsightsJobPayload, { kind: 'daily-tick' | 'digest-tick' }>;

/** Prefix of every insights job id of a repo (purged on uninstall and repo removal). */
export const insightsJobIdPrefix = (repoGithubId: number): string => `insights-${repoGithubId}-`;

/** `2026-12-10` or a Date → `20261210` (UTC). */
function compactDay(day: string | Date): string {
  const iso = typeof day === 'string' ? day : day.toISOString();
  return iso.slice(0, 10).replaceAll('-', '');
}

/**
 * Job id of a repo job. Ticks come from `upsertJobScheduler`, which assigns its
 * own ids. Deterministic per day (snapshot, scan, flow) or per ISO week
 * (digest), so retries and several workers never run one twice. Pass a nonce
 * for "Refresh now" (snapshot and scan get `-manual-<nonce>`) and for a digest
 * test (`now` stands in when it is missing). No ":" (BullMQ refuses it).
 *
 * snapshot `insights-<repo>-snapshot-<YYYYMMDD>[-manual-<nonce>]`, scan
 * `insights-<repo>-scan-<YYYYMMDD>[-manual-<nonce>]` (the day is today's UTC day),
 * flow `insights-<repo>-flow-<YYYYMMDD>`, digest `insights-<repo>-digest-<week>`,
 * test `insights-<repo>-digesttest-<nonce>`.
 */
export function insightsJobId(p: InsightsRepoJobPayload, nonce?: string, now: Date = new Date()): string {
  const prefix = insightsJobIdPrefix(p.repoGithubId);
  const manual = nonce ? `-manual-${nonce}` : '';
  switch (p.kind) {
    case 'snapshot':
      return `${prefix}snapshot-${compactDay(p.day)}${manual}`;
    case 'scan':
      return `${prefix}scan-${compactDay(now)}${manual}`;
    case 'flow-sync':
      return `${prefix}flow-${compactDay(now)}`;
    case 'digest':
      return p.test ? `${prefix}digesttest-${nonce ?? now.getTime()}` : `${prefix}digest-${p.week}`;
  }
}

/** Repeatable jobs (BullMQ `upsertJobScheduler` ids). Remove both on teardown under a throwaway prefix. */
export const INSIGHTS_SCHEDULERS = { daily: 'insights-daily', digest: 'insights-digest' } as const;

/** Cron patterns (UTC) of the two schedulers. */
export const INSIGHTS_SCHEDULE = {
  /** Snapshots of yesterday, scans older than 20 h, flow reviews sync. */
  daily: { pattern: '0 3 * * *', tz: 'UTC' },
  /** Weekly digests due this hour. */
  digest: { pattern: '0 * * * *', tz: 'UTC' },
} as const;

/** 1 try + 2 retries with exponential backoff from 30 s; history kept like review jobs. */
export const INSIGHTS_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 30_000 },
  removeOnComplete: { age: 7 * 86_400, count: 1000 },
  removeOnFail: { age: 30 * 86_400 },
};
