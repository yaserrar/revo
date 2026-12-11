import { UnrecoverableError, Worker, type Job } from 'bullmq';
import { INSIGHTS_QUEUE, InsightsJobPayloadSchema, type InsightsJobPayload } from '@revo/shared';
import { runDigestJob } from './digest/send';
import { runDigestTick } from './digest/tick';
import { runDailyTick } from './insights/daily';
import type { InsightsDeps } from './insights/deps';
import { errorMessage, isRetryable, RetryableError } from './insights/errors';
import { runFlowSync } from './insights/flow-sync';
import { runSnapshotJob } from './insights/snapshot';
import { runScanJob } from './scan/run';

/** Runs one insights job of any kind (spec 6.6) at `now`. */
export async function runInsightsJob(
  payload: InsightsJobPayload,
  deps: InsightsDeps,
  now: Date,
): Promise<unknown> {
  switch (payload.kind) {
    case 'daily-tick':
      return runDailyTick(deps, now);
    case 'digest-tick':
      return runDigestTick(deps, now);
    case 'snapshot':
      return runSnapshotJob(payload, deps);
    case 'scan':
      try {
        await runScanJob(payload, {
          prisma: deps.prisma,
          github: deps.github,
          checkout: deps.checkout,
          http: deps.http,
          env: deps.scanEnv,
          log: deps.log,
          now,
        });
      } catch (err) {
        // runScanJob stores refusals and analysis errors itself and throws only what another attempt can fix.
        throw new RetryableError(errorMessage(err), { cause: err });
      }
      return { scanned: true };
    case 'flow-sync':
      return runFlowSync(payload, deps, now);
    case 'digest':
      return runDigestJob(payload, deps, now);
  }
}

/**
 * The BullMQ consumer of the "insights" queue: scheduler ticks, snapshots,
 * scans, flow syncs and digests (spec 4.2, 4.5, 4.9). Network failures
 * (rate limits, outages, timeouts) are retried with INSIGHTS_JOB_OPTIONS;
 * anything else fails at once (`UnrecoverableError`), so a bad payload or a
 * refused webhook is not tried three times.
 */
export function createInsightsWorker(
  deps: InsightsDeps,
  opts: { connection: { url: string; maxRetriesPerRequest: null }; prefix: string; concurrency: number },
): Worker<InsightsJobPayload> {
  const worker = new Worker<InsightsJobPayload>(
    INSIGHTS_QUEUE,
    async (job: Job<InsightsJobPayload>) => {
      const parsed = InsightsJobPayloadSchema.safeParse(job.data);
      if (!parsed.success) throw new UnrecoverableError(`Invalid insights job ${job.name}`);
      const payload = parsed.data;
      const log = deps.log.child({
        jobId: job.id,
        kind: payload.kind,
        ...('repoId' in payload ? { repoId: payload.repoId } : {}),
      });
      try {
        return await runInsightsJob(payload, { ...deps, log }, new Date());
      } catch (err) {
        if (isRetryable(err)) throw err;
        throw new UnrecoverableError(errorMessage(err));
      }
    },
    { connection: opts.connection, prefix: opts.prefix, concurrency: opts.concurrency },
  );
  worker.on('failed', (job, err) =>
    deps.log.warn(
      { jobId: job?.id, kind: job?.name, attemptsMade: job?.attemptsMade, err: err.message },
      'insights job failed',
    ),
  );
  worker.on('error', (err) => deps.log.error({ err: errorMessage(err) }, 'insights worker error'));
  return worker;
}
