import 'server-only';
import { Queue } from 'bullmq';
import {
  INSIGHTS_JOB_OPTIONS,
  INSIGHTS_QUEUE,
  InsightsJobPayloadSchema,
  insightsJobId,
  insightsJobIdPrefix,
  QUEUE_PREFIX,
  type InsightsJobPayload,
} from '@revo/shared';
import { env } from '../config/env';
import { ENQUEUE_TIMEOUT_MS } from './review-queue';

const globalForQueue = globalThis as unknown as { insightsQueue?: Queue };

/**
 * The producer side of the "insights" queue (spec 6.6): same Redis and prefix
 * as the review queue, failing fast while Redis is unreachable.
 */
export function insightsQueue(): Queue {
  globalForQueue.insightsQueue ??= new Queue(INSIGHTS_QUEUE, {
    connection: {
      url: env.REDIS_URL,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: ENQUEUE_TIMEOUT_MS,
    },
    prefix: env.REVO_QUEUE_PREFIX ?? QUEUE_PREFIX,
  });
  return globalForQueue.insightsQueue;
}

function withTimeout<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${what} timed out after ${ENQUEUE_TIMEOUT_MS} ms`)),
      ENQUEUE_TIMEOUT_MS,
    );
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Adds a repo job (snapshot, scan, flow sync or digest) with its
 * deterministic id (`insightsJobId`; pass a nonce for "Refresh now" and digest
 * tests) and INSIGHTS_JOB_OPTIONS. An add whose id already exists is a no-op in
 * BullMQ, so the returned id may name a job queued earlier. Ticks come from the
 * worker's schedulers, never from here.
 */
export async function enqueueInsights(
  payload: InsightsJobPayload,
  nonce?: string,
): Promise<{ jobId: string }> {
  const data = InsightsJobPayloadSchema.parse(payload);
  if (data.kind === 'daily-tick' || data.kind === 'digest-tick')
    throw new Error('Scheduler ticks are not enqueued by the web app');
  const jobId = insightsJobId(data, nonce);
  await withTimeout(
    insightsQueue().add(data.kind, data, { ...INSIGHTS_JOB_OPTIONS, jobId }),
    'Queueing the job',
  );
  return { jobId };
}

/**
 * Removes the queued and finished insights jobs of these repos (uninstall and
 * repo removal, spec 14: job data holds repo names and digest errors). Running
 * jobs find the repo gone and stop.
 */
export async function purgeInsightsJobs(repoGithubIds: number[]): Promise<void> {
  if (repoGithubIds.length === 0) return;
  const prefixes = repoGithubIds.map(insightsJobIdPrefix);
  const jobs = await withTimeout(
    insightsQueue().getJobs(['waiting', 'delayed', 'prioritized', 'completed', 'failed']),
    'Listing insights jobs',
  );
  const doomed = jobs.filter((job) => job.id && prefixes.some((p) => job.id!.startsWith(p)));
  await Promise.all(doomed.map((job) => job.remove().catch(() => undefined)));
}
