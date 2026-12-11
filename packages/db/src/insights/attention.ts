import { dependencyCounts, NOISY_RULE_SUPPRESSED_30D, type ResolvedWindow } from '@revo/shared';
import { stalePrCount } from './flow';
import { lastCodeScan, lastDependencyScan, topHotspot } from './scans';
import type { AttentionNumbers, Db, RuleStats } from './types';

const DAY_MS = 86_400_000;

/**
 * Findings each rule of the repo hid (Finding.suppressedByRuleId), ever and in
 * the 30 days before `now`. Every rule of the repo has an entry.
 */
export async function ruleStats(db: Db, repoId: string, now: Date): Promise<RuleStats> {
  const since = new Date(now.getTime() - 30 * DAY_MS);
  const [rules, counts] = await Promise.all([
    db.repoRule.findMany({ where: { repoId }, select: { id: true } }),
    db.$queryRaw<{ rule_id: string; suppressed: number; suppressed_30d: number }[]>`
      SELECT f."suppressedByRuleId" AS rule_id, count(*)::int AS suppressed,
        count(*) FILTER (WHERE f."createdAt" >= ${since} AND f."createdAt" <= ${now})::int AS suppressed_30d
      FROM "Finding" f JOIN "RepoRule" rr ON rr.id = f."suppressedByRuleId"
      WHERE rr."repoId" = ${repoId} AND f."createdAt" <= ${now}
      GROUP BY f."suppressedByRuleId"`,
  ]);
  const stats: RuleStats = new Map(rules.map((r) => [r.id, { suppressed: 0, suppressed30d: 0 }]));
  for (const c of counts) stats.set(c.rule_id, { suppressed: c.suppressed, suppressed30d: c.suppressed_30d });
  return stats;
}

/** Error-mode custom checks that failed, and warning-mode ones, in the window. */
export async function checkCounts(
  db: Db,
  repoId: string,
  w: ResolvedWindow,
): Promise<{ failed: number; warned: number }> {
  const rows = await db.$queryRaw<{ failed: number; warned: number }[]>`
    SELECT count(*) FILTER (WHERE c.mode = 'error')::int AS failed,
      count(*) FILTER (WHERE c.mode = 'warning')::int AS warned
    FROM "ReviewCheckResult" c
    WHERE c."repoId" = ${repoId} AND c.status = 'fail'
      AND c."createdAt" >= ${w.from} AND c."createdAt" <= ${w.to}`;
  return rows[0] ?? { failed: 0, warned: 0 };
}

/**
 * "Needs attention" on the repo Summary (spec 4.0): stale PRs now, the last
 * scans' vulnerable packages and top hotspot, noisy rules, and error-mode
 * custom checks that failed in the window.
 */
export async function attention(
  db: Db,
  repoId: string,
  w: ResolvedWindow,
  now: Date,
): Promise<AttentionNumbers> {
  const [stale, deps, code, stats, enabled, checks] = await Promise.all([
    stalePrCount(db, repoId, now),
    lastDependencyScan(db, repoId),
    lastCodeScan(db, repoId),
    ruleStats(db, repoId, now),
    db.repoRule.findMany({ where: { repoId, enabled: true }, select: { id: true } }),
    checkCounts(db, repoId, w),
  ]);
  return {
    stale,
    vulnerable: deps ? dependencyCounts(deps).vulnerable : null,
    topHotspot: topHotspot(code),
    noisyRules: enabled.filter((r) => (stats.get(r.id)?.suppressed30d ?? 0) >= NOISY_RULE_SUPPRESSED_30D)
      .length,
    failedChecks: checks.failed,
  };
}
