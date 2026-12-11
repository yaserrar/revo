import 'server-only';
import type { PullRequest, RepoRule } from '@revo/db';
import { CategorySchema, NOISY_RULE_SUPPRESSED_30D, type RepoRuleDto } from '@revo/shared';

/** A rule row with the PR it was learned on (number only). */
export type RuleRow = RepoRule & { sourcePullRequest: Pick<PullRequest, 'number'> | null };

/** Findings a rule hid, ever and in the last 30 days (`ruleStats` from `@revo/db/insights`). */
export type RuleSuppression = { suppressed: number; suppressed30d: number };

/** The include that gives {@link RuleRow}. */
export const RULE_INCLUDE = { sourcePullRequest: { select: { number: true } } } as const;

export function presentRule(r: RuleRow, stats: RuleSuppression | undefined): RepoRuleDto {
  const suppressed = stats?.suppressed ?? 0;
  const suppressed30d = stats?.suppressed30d ?? 0;
  return {
    id: r.id,
    repoId: r.repoId,
    text: r.text,
    category: r.category === null ? null : CategorySchema.catch('bug').parse(r.category),
    pathGlob: r.pathGlob,
    enabled: r.enabled,
    source: r.source,
    note: r.note,
    sourceFinding: {
      id: r.sourceFindingId,
      title: r.sourceTitle,
      pullRequestId: r.sourcePullRequestId,
      prNumber: r.sourcePullRequest?.number ?? null,
    },
    createdByLogin: r.createdByLogin,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    editedAt: r.editedAt?.toISOString() ?? null,
    editedBy: r.editedBy,
    suggested: r.source === 'github_resolved' && !r.enabled && r.editedAt === null,
    appliedCount: r.appliedCount,
    suppressedCount: suppressed,
    suppressed30d,
    noisy: suppressed30d >= NOISY_RULE_SUPPRESSED_30D,
  };
}
