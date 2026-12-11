/**
 * Metrics core (`@revo/db/insights`, docs/specs/repo-insights.md §4.0, §6.3):
 * every per-repo number of the repo page, the daily snapshots, the digest and
 * the seed comes from these functions, so they always agree. Each takes the
 * Prisma client, a repo id and a `ResolvedWindow` (or `now`), runs SQL
 * filtered by that repo and returns plain numbers.
 */
export { endOfUtcDay } from '@revo/shared';
export { attention, checkCounts, ruleStats } from './attention';
export { digestData } from './digest';
export { bucketKeys, flow, reviewBalance, stalePrCount, stalePrs } from './flow';
export { impact, impactFindings } from './impact';
export { precision, reviewNumbers } from './reviews';
export { lastCodeScan, lastDependencyScan, topHotspot } from './scans';
export { computeRepoSnapshot } from './snapshot';
export {
  FLOW_MIN_P90,
  PR_SIZE_BUCKETS,
  type AttentionNumbers,
  type Db,
  type FlowNumbers,
  type ImpactFindingRow,
  type ImpactNumbers,
  type PrecisionNumbers,
  type PrSizeBucket,
  type ReviewBalanceRow,
  type ReviewNumbers,
  type RuleStats,
  type StalePrRow,
} from './types';
