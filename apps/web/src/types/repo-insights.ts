import type { ImpactNumbers, PrecisionNumbers, PrSizeBucket } from '@revo/db/insights';
import type { InsightRange, RepoSnapshotData, Severity, WindowValues } from '@revo/shared';

/** The window a repo-page tab was computed over (`resolveWindow(range, now)`, spec D1). */
export type InsightWindowDto = {
  from: string;
  to: string;
  days: number;
  bucket: 'day' | 'week';
  previousFrom: string;
  previousTo: string;
};

/**
 * A Summary tile's history and change. `points`: the `byRange[range]` value of
 * each of the range's last days (as many as the window, ending yesterday, or
 * today after a refresh; null = no snapshot that day), oldest first; the sparkline. `previous` and `delta`: live, the previous window (D1), never
 * from snapshots. `collecting`: fewer snapshot points than the range needs
 * (no sparkline then).
 */
export type Trend = {
  points: { day: string; value: number | null }[];
  previous: number | null;
  delta: number | null;
  collecting: { have: number; need: number } | null;
};

/** `GET /api/repos/[id]/summary?range=`: the Summary tab (spec 4.0, 4.1, 4.5). */
export type RepoSummaryDto = {
  range: InsightRange;
  window: InsightWindowDto;
  impact: ImpactNumbers;
  tiles: {
    avgScore: { value: number | null; trend: Trend };
    precision: PrecisionNumbers & { trend: Trend };
    costPerMergedPr: { value: number | null; n: number; trend: Trend };
    /** `reviewRuns`: finished reviews in the window (a PR reviewed after 3 pushes counts 3). */
    prsReviewed: { value: number; reviewRuns: number; trend: Trend };
  };
  /** "Needs attention": zero counts are hidden by the page. */
  attention: {
    /** Stale PRs now (not windowed). */
    stale: number;
    /** Vulnerable direct dependencies of the last dependency scan; null without one. */
    vulnerable: number | null;
    topHotspot: { path: string; commits: number; complexity: number } | null;
    noisyRules: number;
    /** Error-mode custom checks that failed in the window. */
    failedChecks: number;
  };
  /** When the newest snapshot of the sparkline days was written; null without one. */
  snapshotAsOf: string | null;
};

/** One day of the precision chart: the snapshot's rolling rate and its vote count. */
export type PrecisionPointDto = { day: string; rate: number | null; votes: number };

/** `GET /api/repos/[id]/impact?range=`: the Review quality tab's equation and precision chart (4.1, 4.6). */
export type RepoImpactDto = {
  range: InsightRange;
  window: InsightWindowDto;
  impact: ImpactNumbers;
  /** PRs with a finished review in the window: 0 shows the "No reviews" copy. */
  prsReviewed: number;
  /** Live votes of the window: under MIN_PRECISION_VOTES the chart is not drawn. */
  precision: PrecisionNumbers;
  /** One point per sparkline day (the range's days ending yesterday, or today after a refresh); rate null without a snapshot. */
  precisionSeries: PrecisionPointDto[];
  /** Snapshot points among those days and the number the range needs (4.5). */
  snapshots: { have: number; need: number };
  /** Rules created per UTC day in the window (suggestions not turned on are left out). */
  ruleEvents: { day: string; count: number }[];
  /** Day of the repo's first rule (any time), YYYY-MM-DD; null without rules. */
  firstRuleDay: string | null;
};

/** One problem of the equation, as the row of the review that first found it. */
export type ImpactFindingDto = {
  id: string;
  severity: Severity;
  category: string;
  title: string;
  file: string;
  lineStart: number;
  lineEnd: number;
  pr: { id: string; number: number; title: string };
  /** The review that first found it: `/prs/<pr.id>?review=<reviewId>`. */
  reviewId: string;
  resolvedSha: string | null;
  resolvedAt: string | null;
  foundAt: string;
};

/** `GET /api/repos/[id]/findings`: one page of a list behind the equation. */
export type ImpactFindingsPageDto = { items: ImpactFindingDto[]; nextCursor: string | null };

/** A stale PR (4.2): open, not draft, no activity for STALE_PR_DAYS. */
export type StalePrDto = {
  id: string;
  number: number;
  title: string;
  author: string;
  url: string;
  lastActivityAt: string;
  idleDays: number;
  /** The PR's latest done review. */
  latestReview: {
    id: string;
    score: number | null;
    passed: boolean | null;
    /** passed and no error-mode custom check failed. */
    checkPassed: boolean | null;
  } | null;
};

/** `GET /api/repos/[id]/flow?range=`: the Flow tab (spec 4.2). */
export type RepoFlowDto = {
  range: InsightRange;
  window: InsightWindowDto;
  firstReview: { medianH: number | null; p90H: number | null; n: number; waiting: number };
  merge: { medianH: number | null; p90H: number | null; n: number };
  sizes: { bucket: PrSizeBucket; label: string; prs: number }[];
  unknownSize: number;
  perBucket: { date: string; opened: number; merged: number }[];
  /** Oldest activity first, at most 50. */
  stale: StalePrDto[];
};

/** One snapshot day: that range's rolling values and the point-in-time values. */
export type SnapshotPointDto = { day: string } & WindowValues &
  Pick<RepoSnapshotData, 'stale' | 'rules' | 'deps' | 'hotspots'>;

/** `GET /api/repos/[id]/snapshots?range=`: the snapshots of the sparkline days (4.5). */
export type RepoSnapshotsDto = { range: InsightRange; need: number; points: SnapshotPointDto[] };
