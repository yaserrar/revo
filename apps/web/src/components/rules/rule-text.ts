import { CATEGORY_LABELS, type RepoRuleDto } from '@revo/shared';
import { formatDate } from '~/lib/format';

const TITLE_MAX = 40;

/** A finding title cut for a one-line source: `"Date parsed in the server timez…"`. */
export function quotedTitle(title: string): string {
  const t = title.trim();
  return `“${t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1).trimEnd()}…` : t}”`;
}

/** `Applies to src/lib/** · Data`, `Applies to every file`. */
export function ruleScopeText(rule: Pick<RepoRuleDto, 'pathGlob' | 'category'>): string {
  const where = rule.pathGlob ?? 'every file';
  return rule.category ? `Applies to ${where} · ${CATEGORY_LABELS[rule.category]}` : `Applies to ${where}`;
}

/** `Used in 14 reviews · hid 3 findings`, `Not used in a review yet`. */
export function ruleUsageText(rule: Pick<RepoRuleDto, 'appliedCount' | 'suppressedCount'>): string {
  const used =
    rule.appliedCount === 0
      ? 'Not used in a review yet'
      : `Used in ${rule.appliedCount} ${rule.appliedCount === 1 ? 'review' : 'reviews'}`;
  const hid = `hid ${rule.suppressedCount} ${rule.suppressedCount === 1 ? 'finding' : 'findings'}`;
  return `${used} · ${hid}`;
}

/**
 * Where a rule came from, as a lead, the PR it was learned on (a link) and
 * the details after it: `From #256 · "Date parsed…" · Dec 3 · maya-chen`,
 * `Suggested from a resolved thread on #256 · resolved by jonas-weber`,
 * `Added by hand · Dec 3 · maya-chen`.
 */
export function ruleOrigin(rule: RepoRuleDto): {
  lead: string;
  pr: { id: string; number: number } | null;
  details: string[];
} {
  const { sourceFinding: src } = rule;
  const pr =
    src.pullRequestId !== null && src.prNumber !== null
      ? { id: src.pullRequestId, number: src.prNumber }
      : null;
  const title = src.title ? [quotedTitle(src.title)] : [];
  const by = rule.createdByLogin;
  const edited =
    rule.editedAt && rule.editedBy ? [`edited by ${rule.editedBy} ${formatDate(rule.editedAt)}`] : [];
  switch (rule.source) {
    case 'manual':
      return {
        lead: 'Added by hand',
        pr: null,
        details: [formatDate(rule.createdAt), ...(by ? [by] : []), ...edited],
      };
    case 'github_resolved':
      if (rule.suggested)
        return {
          lead: 'Suggested from a resolved thread on',
          pr,
          details: by ? [`resolved by ${by}`] : [],
        };
      return {
        lead: 'From a resolved thread on',
        pr,
        details: [...title, formatDate(rule.createdAt), ...(by ? [`resolved by ${by}`] : []), ...edited],
      };
    case 'github_vote':
      return {
        lead: 'From a 👎 on GitHub on',
        pr,
        details: [...title, formatDate(rule.createdAt), ...(by ? [by] : []), ...edited],
      };
    case 'vote':
      return {
        lead: 'From',
        pr,
        details: [...title, formatDate(rule.createdAt), ...(by ? [by] : []), ...edited],
      };
  }
}

/** Suggestions first (their own group), then every other rule in the server's order (newest first). */
export function splitRules(rules: RepoRuleDto[]): { suggested: RepoRuleDto[]; rules: RepoRuleDto[] } {
  return { suggested: rules.filter((r) => r.suggested), rules: rules.filter((r) => !r.suggested) };
}
