import { computeRepoSnapshot } from '@revo/db/insights';
import type { InsightsJobPayload } from '@revo/shared';
import type { InsightsDeps } from './deps';

export type SnapshotJobPayload = Extract<InsightsJobPayload, { kind: 'snapshot' }>;

/** `YYYY-MM-DD` → midnight UTC of that day; throws on anything else. */
export function parseDay(day: string): Date {
  const date = new Date(`${day}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== day
  )
    throw new Error(`Invalid snapshot day "${day}"`);
  return date;
}

/**
 * Writes the metrics of one repo for one UTC day (spec 4.5): the metrics core
 * computes it (validated), and it is upserted on (repoId, day), so a retry,
 * a second worker or a "Refresh now" of today overwrite the same row. A repo
 * removed meanwhile is skipped.
 */
export async function runSnapshotJob(
  payload: SnapshotJobPayload,
  deps: Pick<InsightsDeps, 'prisma' | 'log'>,
): Promise<{ written: boolean }> {
  const day = parseDay(payload.day);
  const repo = await deps.prisma.repo.findUnique({ where: { id: payload.repoId }, select: { id: true } });
  if (!repo) {
    deps.log.info({ repoId: payload.repoId }, 'snapshot skipped: the repo is gone');
    return { written: false };
  }
  const data = await computeRepoSnapshot(deps.prisma, repo.id, day);
  await deps.prisma.repoSnapshot.upsert({
    where: { repoId_day: { repoId: repo.id, day } },
    create: { repoId: repo.id, day, data, version: 1 },
    update: { data, version: 1 },
  });
  deps.log.info({ repoId: repo.id, day: payload.day }, 'snapshot written');
  return { written: true };
}
