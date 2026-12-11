import { DIGEST_HOUR_UTC, isoWeek, type InsightsRepoJobPayload } from '@revo/shared';
import { repoJob } from '../insights/daily';
import type { InsightsDeps } from '../insights/deps';

/** ISO weekday of the UTC day of `d`: 1 = Monday … 7 = Sunday (RepoDigest.weekday). */
export function isoWeekday(d: Date): number {
  return d.getUTCDay() || 7;
}

/** Removes a finished (failed or completed) job of this id, so the same id can be queued again. */
async function removeFinished(queue: InsightsDeps['queue'], jobId: string): Promise<void> {
  const state = await queue.getJobState(jobId);
  if (state === 'failed' || state === 'completed') await queue.remove(jobId);
}

/**
 * The hourly digest check (`digest-tick`, spec 4.9): from 08:00 UTC on each
 * enabled digest's weekday, queues `insights-<repo>-digest-<isoWeek>` unless
 * this week's digest was already sent. The id is the same all week, so the
 * later ticks of the day and several workers queue it once. A finished job
 * of that id (failed after its attempts, or skipped while the digest was off)
 * is removed first, so the next tick tries again: BullMQ ignores an add whose
 * id still exists, and the job itself re-checks the `sent` delivery, so a
 * digest is never sent twice. Digests with nowhere to go (no address, no
 * Slack webhook) and repos of suspended installations are left out.
 */
export async function runDigestTick(
  deps: Pick<InsightsDeps, 'prisma' | 'queue' | 'log'>,
  now: Date,
): Promise<{ queued: number }> {
  if (now.getUTCHours() < DIGEST_HOUR_UTC) return { queued: 0 };
  const week = isoWeek(now);
  const due = await deps.prisma.repoDigest.findMany({
    where: {
      enabled: true,
      weekday: isoWeekday(now),
      repo: { installation: { suspendedAt: null } },
      OR: [
        { channel: 'email', recipients: { isEmpty: false } },
        { channel: 'slack', slackWebhookEnc: { not: null } },
      ],
      NOT: { repo: { digestDeliveries: { some: { kind: 'weekly', week, status: 'sent' } } } },
    },
    select: { repoId: true, repo: { select: { githubId: true } } },
    orderBy: { repoId: 'asc' },
  });
  const payloads = due.map((d): InsightsRepoJobPayload => ({
    kind: 'digest',
    repoId: d.repoId,
    repoGithubId: Number(d.repo.githubId),
    week,
  }));
  if (payloads.length === 0) return { queued: 0 };
  const jobs = payloads.map((p) => repoJob(p, now));
  await Promise.all(jobs.map((job) => removeFinished(deps.queue, job.opts.jobId)));
  await deps.queue.addBulk(jobs);
  deps.log.info({ week, queued: payloads.length }, 'weekly digests queued');
  return { queued: payloads.length };
}
