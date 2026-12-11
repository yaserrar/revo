import {
  INSIGHTS_JOB_OPTIONS,
  insightsJobId,
  SCAN_KINDS,
  utcDayKey,
  type InsightsRepoJobPayload,
} from '@revo/shared';
import type { InsightsDeps } from './deps';

const DAY_MS = 86_400_000;
/** A repo is scanned again by the nightly run once its last scan is this old (spec 4.5). */
export const SCAN_AGAIN_AFTER_MS = 20 * 3600_000;

type ScanRow = { kind: string; startedAt: Date | null; finishedAt: Date | null };

/**
 * A scan is due when a kind was never scanned, or its last scan started or
 * finished more than 20 hours ago. A scan started recently (still running, or
 * queued by "Refresh now" and picked up) is not due.
 */
export function scanDue(scans: ScanRow[], now: Date): boolean {
  return SCAN_KINDS.some((kind) => {
    const row = scans.find((s) => s.kind === kind);
    const last = Math.max(row?.startedAt?.getTime() ?? 0, row?.finishedAt?.getTime() ?? 0);
    return now.getTime() - last > SCAN_AGAIN_AFTER_MS;
  });
}

/** BullMQ bulk entry of a repo job: name = kind, deterministic id, the shared options. */
export function repoJob(payload: InsightsRepoJobPayload, now: Date) {
  return {
    name: payload.kind,
    data: payload,
    opts: { ...INSIGHTS_JOB_OPTIONS, jobId: insightsJobId(payload, undefined, now) },
  };
}

/**
 * The nightly fan-out (`daily-tick`, 03:00 UTC, spec 4.5): for each repo of
 * every non-suspended installation, a `snapshot` of yesterday (a complete
 * day), a `scan` when the last one is older than 20 h, then a `flow-sync`
 * (spec 4.2). Ids are deterministic per day, so a retried tick or a second
 * worker adds nothing twice.
 */
export async function runDailyTick(
  deps: Pick<InsightsDeps, 'prisma' | 'queue' | 'log'>,
  now: Date,
): Promise<{ repos: number; jobs: number }> {
  const repos = await deps.prisma.repo.findMany({
    where: { installation: { suspendedAt: null } },
    select: {
      id: true,
      githubId: true,
      fullName: true,
      installation: { select: { githubId: true } },
      scans: { select: { kind: true, startedAt: true, finishedAt: true } },
    },
    orderBy: { fullName: 'asc' },
  });
  const day = utcDayKey(new Date(now.getTime() - DAY_MS));
  const payloads = repos.flatMap((repo): InsightsRepoJobPayload[] => {
    const ids = {
      repoId: repo.id,
      repoGithubId: Number(repo.githubId),
    };
    const github = {
      installationGithubId: Number(repo.installation.githubId),
      repoFullName: repo.fullName,
    };
    return [
      { kind: 'snapshot', ...ids, day },
      ...(scanDue(repo.scans, now)
        ? [{ kind: 'scan' as const, ...ids, ...github, trigger: 'schedule' as const }]
        : []),
      { kind: 'flow-sync', ...ids, ...github },
    ];
  });
  if (payloads.length > 0) await deps.queue.addBulk(payloads.map((p) => repoJob(p, now)));
  deps.log.info({ repos: repos.length, jobs: payloads.length, day }, 'insights daily jobs queued');
  return { repos: repos.length, jobs: payloads.length };
}
