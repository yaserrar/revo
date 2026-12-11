import type { Queue } from 'bullmq';
import {
  INSIGHTS_JOB_OPTIONS,
  INSIGHTS_SCHEDULE,
  INSIGHTS_SCHEDULERS,
  type InsightsJobPayload,
} from '@revo/shared';

/** Tick jobs keep a short history: they only fan out repo jobs. */
const TICK_OPTIONS = {
  attempts: INSIGHTS_JOB_OPTIONS.attempts,
  backoff: INSIGHTS_JOB_OPTIONS.backoff,
  removeOnComplete: { count: 50 },
  removeOnFail: { count: 50 },
};

const tick = (kind: 'daily-tick' | 'digest-tick') => ({
  name: kind,
  data: { kind } satisfies InsightsJobPayload,
  opts: TICK_OPTIONS,
});

/**
 * The two repeatable insights jobs (spec 4.5, 4.9): `insights-daily` at 03:00
 * UTC (snapshots of yesterday, scans, flow sync) and `insights-digest` every
 * hour (weekly digests due). An upsert, so every worker start (and several
 * workers) leaves exactly one of each. The first tick waits for the next
 * matching time: starting a worker never runs one.
 */
export async function upsertInsightsSchedulers(queue: Queue): Promise<void> {
  await queue.upsertJobScheduler(INSIGHTS_SCHEDULERS.daily, INSIGHTS_SCHEDULE.daily, tick('daily-tick'));
  await queue.upsertJobScheduler(INSIGHTS_SCHEDULERS.digest, INSIGHTS_SCHEDULE.digest, tick('digest-tick'));
}

/** Removes both schedulers (tests and manual runs under a throwaway prefix). */
export async function removeInsightsSchedulers(queue: Queue): Promise<void> {
  await queue.removeJobScheduler(INSIGHTS_SCHEDULERS.daily);
  await queue.removeJobScheduler(INSIGHTS_SCHEDULERS.digest);
}
