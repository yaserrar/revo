import type { HotspotFile } from '@revo/shared';
import type { PrismaClient } from '../generated/prisma/client';
import type { Severity } from '../generated/prisma/enums';

/** What the metrics core reads. Everything is filtered by one repo id. */
export type Db = Pick<
  PrismaClient,
  '$queryRaw' | 'pullRequest' | 'review' | 'finding' | 'repoScan' | 'repoRule' | 'repoSnapshot'
>;

/** The impact equation (spec 4.1) and the cost of merged PRs. */
export type ImpactNumbers = {
  /** fixed + dismissed + open. */
  found: number;
  fixed: number;
  dismissed: number;
  open: number;
  /** fixed ÷ found, null when found = 0. */
  fixRate: number | null;
  /** PRs merged in the window with at least one done review. */
  mergedPrs: number;
  /** All money spent on those PRs (ReviewCost, any date up to the window's end). */
  costMergedUsd: number;
  /** costMergedUsd ÷ mergedPrs, null without merged PRs. */
  costPerMergedPrUsd: number | null;
};

/** One problem of the equation, shown as the row of the review that first found it. */
export type ImpactFindingRow = {
  /** The first Finding row of the problem. */
  id: string;
  severity: Severity;
  category: string;
  title: string;
  file: string;
  lineStart: number;
  lineEnd: number;
  pr: { id: string; number: number; title: string };
  /** The review that first found it (link `/prs/<pr.id>?review=<reviewId>`). */
  reviewId: string;
  /** The commit whose review saw the fix (fixed), or the dismissal's (dismissed); null otherwise. */
  resolvedSha: string | null;
  resolvedAt: Date | null;
  /** createdAt of the review that first found it. */
  foundAt: Date;
};

export type ReviewNumbers = {
  /** Mean score of done reviews in the window, one decimal; null without any. */
  avgScore: number | null;
  /** Done reviews in the window. */
  reviewRuns: number;
  /** PRs with at least one done review in the window. */
  prsReviewed: number;
  /** ReviewCost spent in the window. */
  costUsd: number;
  /** costUsd ÷ prsReviewed, null without reviewed PRs. */
  costPerPrUsd: number | null;
};

export type PrecisionNumbers = { useful: number; wrong: number; rate: number | null };

export const PR_SIZE_BUCKETS = [
  { bucket: 'XS', label: 'XS ≤10', max: 10 },
  { bucket: 'S', label: 'S 11–50', max: 50 },
  { bucket: 'M', label: 'M 51–250', max: 250 },
  { bucket: 'L', label: 'L 251–1,000', max: 1000 },
  { bucket: 'XL', label: 'XL >1,000', max: Number.POSITIVE_INFINITY },
] as const;
export type PrSizeBucket = (typeof PR_SIZE_BUCKETS)[number]['bucket'];

/** Below this many PRs a P90 is not given (the UI says "Not enough PRs for a P90"). */
export const FLOW_MIN_P90 = 5;

export type FlowNumbers = {
  /** PRs opened in the window that got a human review: hours from opened to that review. */
  firstReview: {
    medianH: number | null;
    /** Null when n < FLOW_MIN_P90. */
    p90H: number | null;
    n: number;
    /** Open, non-draft PRs opened in the window with no human review yet. */
    waiting: number;
  };
  /** PRs merged in the window: hours from opened to merged. */
  merge: { medianH: number | null; p90H: number | null; n: number };
  /** PRs opened in the window by additions + deletions. */
  sizes: { bucket: PrSizeBucket; label: string; prs: number }[];
  /** PRs opened in the window without sizes (shown as a note, not a bar). */
  unknownSize: number;
  /** Opened and merged per day (7d) or ISO week (30d, 90d); `date` = bucket start, YYYY-MM-DD. */
  perBucket: { date: string; opened: number; merged: number }[];
};

export type StalePrRow = {
  id: string;
  number: number;
  title: string;
  author: string;
  /** The PR on GitHub. */
  url: string;
  openedAt: Date;
  /** greatest(githubUpdatedAt ?? openedAt, lastReviewedAt ?? openedAt). */
  lastActivityAt: Date;
  /** Whole days since lastActivityAt. */
  idleDays: number;
  /** The PR's latest done review. */
  latestReview: { id: string; score: number | null; passed: boolean | null; checksFailed: number } | null;
};

export type ReviewBalanceRow = { login: string; given: number; received: number };

export type AttentionNumbers = {
  /** Stale PRs now (not windowed). */
  stale: number;
  /** Vulnerable direct dependencies of the last dependency scan; null without one. */
  vulnerable: number | null;
  /** Top file of the last code scan in the hotspot quadrant; null without one. */
  topHotspot: HotspotFile | null;
  /** Enabled rules that hid NOISY_RULE_SUPPRESSED_30D or more findings in the last 30 days. */
  noisyRules: number;
  /** Error-mode custom checks that failed in the window. */
  failedChecks: number;
};

export type RuleStats = Map<string, { suppressed: number; suppressed30d: number }>;
