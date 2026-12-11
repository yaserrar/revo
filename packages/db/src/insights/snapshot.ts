import {
  dependencyCounts,
  endOfUtcDay,
  INSIGHT_RANGES,
  RepoSnapshotDataSchema,
  resolveWindow,
  utcDayKey,
  type InsightRange,
  type RepoSnapshotData,
  type WindowValues,
} from '@revo/shared';
import { checkCounts } from './attention';
import { flow, stalePrCount } from './flow';
import { impact } from './impact';
import { precision, reviewNumbers } from './reviews';
import { lastCodeScan, lastDependencyScan } from './scans';
import type { Db } from './types';

/** The rolling values of one window: the same calls as the repo page. */
async function windowValues(db: Db, repoId: string, range: InsightRange, end: Date): Promise<WindowValues> {
  const w = resolveWindow(range, end);
  const [reviews, votes, problems, prFlow, checks] = await Promise.all([
    reviewNumbers(db, repoId, w),
    precision(db, [repoId], w),
    impact(db, repoId, w),
    flow(db, repoId, w, end),
    checkCounts(db, repoId, w),
  ]);
  return {
    avgScore: reviews.avgScore,
    reviewRuns: reviews.reviewRuns,
    prsReviewed: reviews.prsReviewed,
    precision: votes,
    impact: {
      found: problems.found,
      fixed: problems.fixed,
      dismissed: problems.dismissed,
      open: problems.open,
      fixRate: problems.fixRate,
    },
    costUsd: reviews.costUsd,
    costPerMergedPrUsd: problems.costPerMergedPrUsd,
    mergedPrs: problems.mergedPrs,
    flow: {
      firstReviewMedianH: prFlow.firstReview.medianH,
      mergeMedianH: prFlow.merge.medianH,
      opened: prFlow.perBucket.reduce((n, b) => n + b.opened, 0),
    },
    checks,
  };
}

/**
 * Metrics of one repo for one UTC day (spec 4.5): for each range the rolling
 * values of `resolveWindow(range, endOfUtcDay(day))`, plus point-in-time
 * values as of the end of that day (scans produced later are not used).
 * Validated with RepoSnapshotDataSchema; the insights worker upserts it on
 * (repoId, day).
 */
export async function computeRepoSnapshot(db: Db, repoId: string, day: Date): Promise<RepoSnapshotData> {
  const end = endOfUtcDay(day);
  const [byRange, stale, rules, suppressed, deps, code] = await Promise.all([
    Promise.all(INSIGHT_RANGES.map((range) => windowValues(db, repoId, range, end))),
    stalePrCount(db, repoId, end),
    db.repoRule.count({ where: { repoId, enabled: true, createdAt: { lte: end } } }),
    db.finding.count({ where: { suppressedByRule: { repoId }, createdAt: { lte: end } } }),
    lastDependencyScan(db, repoId, end),
    lastCodeScan(db, repoId, end),
  ]);
  const [d7, d30, d90] = byRange as [WindowValues, WindowValues, WindowValues];
  const counts = deps ? dependencyCounts(deps) : null;
  return RepoSnapshotDataSchema.parse({
    version: 1,
    day: utcDayKey(end),
    byRange: { '7d': d7, '30d': d30, '90d': d90 },
    stale,
    rules: { enabled: rules, suppressed },
    deps: counts ? { vulnerable: counts.vulnerable, outdated: counts.outdated } : null,
    hotspots: code ? { count: code.files.filter((f) => f.quadrant === 'hotspot').length } : null,
  });
}
