import {
  formatHours,
  formatPercentValue,
  MIN_PRECISION_VOTES,
  RANGE_LABELS,
  STALE_PR_DAYS,
  type ImpactKind,
  type InsightRange,
} from '@revo/shared';
import type { RepoFlowDto, RepoSummaryDto } from '~/types/repo-insights';
import { repoPageHref } from './repo-href';
import { REPO_DEFAULT_RANGE, type RepoTab } from './tabs';

const HOUR_MS = 3_600_000;
const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** "1 PR", "3 PRs". */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Link to a section of a repo page tab, keeping the window:
 * `/repos/r1?tab=flow&range=7d#stale` (the default 30 days stays out of the URL).
 */
export function sectionHref(
  repoId: string,
  tab: RepoTab,
  range: InsightRange | null,
  anchor: string,
): string {
  return `${repoPageHref(repoId, { tab, range: range === REPO_DEFAULT_RANGE ? null : range })}#${anchor}`;
}

/** Fix rate line under the equation: "65% fixed · 31 of 48"; null without problems. */
export function fixRateText({ fixed, found }: { fixed: number; found: number }): string | null {
  if (found === 0) return null;
  return `${formatPercentValue(fixed / found)}% fixed · ${fixed} of ${found}`;
}

/** The empty copy of the impact equation, built from the window's label. */
export function noReviewsText(range: InsightRange): string {
  return `No reviews in the last ${RANGE_LABELS[range]}. Revo counts problems once it reviews a pull request here.`;
}

export const IMPACT_FOOTNOTE =
  'Fixed means a later push removed the problem Revo pointed out. Dismissed means someone voted Wrong or resolved the thread. Open problems on open PRs may still be fixed. Precision (votes) is a different number.';

/** The anchor of each list behind the equation on the Review quality tab. */
export const IMPACT_ANCHORS: Record<ImpactKind | 'raised', string> = {
  raised: 'impact',
  fixed: 'fixed',
  dismissed: 'dismissed',
  open: 'open',
};

export type AttentionItem = { key: string; text: string; href: string };

/** "Needs attention" lines (spec 4.0), zero counts left out, each linking to its section. */
export function attentionItems(
  a: RepoSummaryDto['attention'],
  repoId: string,
  range: InsightRange,
): AttentionItem[] {
  const items: AttentionItem[] = [];
  const href = (tab: RepoTab, anchor: string) => sectionHref(repoId, tab, range, anchor);
  if (a.stale > 0)
    items.push({ key: 'stale', text: plural(a.stale, 'stale PR', 'stale PRs'), href: href('flow', 'stale') });
  if (a.vulnerable !== null && a.vulnerable > 0)
    items.push({
      key: 'vulnerable',
      text: plural(a.vulnerable, 'vulnerable package', 'vulnerable packages'),
      href: href('health', 'dependencies'),
    });
  if (a.topHotspot)
    items.push({
      key: 'hotspot',
      text: `Hotspot: ${a.topHotspot.path} · ${plural(a.topHotspot.commits, 'commit', 'commits')}`,
      href: href('health', 'hotspots'),
    });
  if (a.noisyRules > 0)
    items.push({
      key: 'rules',
      text: `${a.noisyRules === 1 ? '1 rule hides' : `${a.noisyRules} rules hide`} a lot of findings`,
      href: href('quality', 'rules'),
    });
  if (a.failedChecks > 0)
    items.push({
      key: 'checks',
      text: `${plural(a.failedChecks, 'failed custom check', 'failed custom checks')} · ${RANGE_LABELS[range]}`,
      href: href('quality', 'checks'),
    });
  return items;
}

export const NOTHING_NEEDS_ATTENTION =
  'Nothing needs attention. No stale PRs, no known vulnerabilities, no noisy rules.';

/** "Collecting data, 5 of 14 days": a sparkline or chart waits for enough snapshot days. */
export function collectingText({ have, need }: { have: number; need: number }): string {
  return `Collecting data, ${have} of ${need} days`;
}

/** Under MIN_PRECISION_VOTES votes the precision chart is not drawn. */
export function notEnoughVotesText(votes: number): string {
  return `Not enough votes yet (${votes} of ${MIN_PRECISION_VOTES}).`;
}

const percent = (rate: number) => `${formatPercentValue(rate)}%`;

/**
 * The precision chart's sentence: "Precision 81% → 89% since the first rule
 * (Nov 20), 64 votes." when the first rule falls inside the plotted days,
 * else the change over the plotted days.
 */
export function precisionSummary({
  series,
  firstRuleDay,
  votes,
  range,
}: {
  series: readonly { day: string; rate: number | null }[];
  firstRuleDay: string | null;
  votes: number;
  range: InsightRange;
}): string {
  const points = series.filter((p): p is { day: string; rate: number } => p.rate !== null);
  const voteText = plural(votes, 'vote', 'votes');
  const last = points.at(-1);
  if (!last) return `No precision recorded yet, ${voteText}.`;
  const first = points[0]!;
  if (firstRuleDay !== null && firstRuleDay > first.day && firstRuleDay <= last.day) {
    const before = points.filter((p) => p.day < firstRuleDay).at(-1)!;
    const ruleDate = monthDay.format(new Date(`${firstRuleDay}T00:00:00Z`));
    return `Precision ${percent(before.rate)} → ${percent(last.rate)} since the first rule (${ruleDate}), ${voteText}.`;
  }
  if (points.length === 1)
    return `Precision ${percent(last.rate)}, rolling ${RANGE_LABELS[range]}, ${voteText}.`;
  return `Precision ${percent(first.rate)} → ${percent(last.rate)} over the plotted days, ${voteText}.`;
}

/** "2 days later", "5 hours later", "within the hour": from finding a problem to its fix. */
export function laterText(foundAt: string, resolvedAt: string): string {
  const hours = (new Date(resolvedAt).getTime() - new Date(foundAt).getTime()) / HOUR_MS;
  if (hours < 1) return 'within the hour';
  if (hours < 24) return plural(Math.round(hours), 'hour later', 'hours later');
  return plural(Math.round(hours / 24), 'day later', 'days later');
}

/**
 * The Flow tab's first-review figure as parts joined by " · ":
 * "First human review · 2 h median · 9 h for the slowest 10% · 14 PRs · 4 waiting for a first review".
 */
export function firstReviewParts(f: RepoFlowDto['firstReview'], range: InsightRange): string[] {
  if (f.n === 0)
    return [`No PRs got a human review in the last ${RANGE_LABELS[range]}`, `${f.waiting} waiting`];
  return [
    'First human review',
    `${formatHours(f.medianH ?? 0)} median`,
    f.p90H === null ? 'Not enough PRs for a P90' : `${formatHours(f.p90H)} for the slowest 10%`,
    plural(f.n, 'PR', 'PRs'),
    `${f.waiting} waiting for a first review`,
  ];
}

/** "Merge · 1.5 d median · 4.2 d for the slowest 10% · 11 PRs", or "No PRs merged in the last 7 days". */
export function mergeParts(m: RepoFlowDto['merge'], range: InsightRange): string[] {
  if (m.n === 0) return [`No PRs merged in the last ${RANGE_LABELS[range]}`];
  return [
    'Merge',
    `${formatHours(m.medianH ?? 0)} median`,
    m.p90H === null ? 'Not enough PRs for a P90' : `${formatHours(m.p90H)} for the slowest 10%`,
    plural(m.n, 'PR', 'PRs'),
  ];
}

export const FIRST_REVIEW_HELP =
  'First reviews are read from GitHub when Revo reviews a PR and once a night, so they can be up to a day late.';

export const NO_STALE_PRS = `No stale pull requests. Every open PR moved in the last ${STALE_PR_DAYS} days.`;

/** "Sparklines as of Dec 10, 03:00 UTC": the tile numbers are live, the lines are nightly. */
export function snapshotAsOfText(iso: string): string {
  const d = new Date(iso);
  const time = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  return `Sparklines as of ${monthDay.format(d)}, ${time} UTC`;
}
