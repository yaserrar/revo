import type { InsightRange, ReviewStatus, ScoreLabel, SkipReason } from '@revo/shared';
import type { BudgetDto } from './repo';

/** The latest review of one PR (one row per PR in the overview feed). */
export type ReviewFeedItemDto = {
  id: string;
  /** Commit the review is about. */
  headSha: string;
  /** Score of the PR's finished review before this one (null for the first). */
  previousScore: number | null;
  pullRequestId: string;
  repoId: string;
  repoFullName: string;
  prNumber: number;
  prTitle: string;
  author: string;
  authorAvatarUrl: string | null;
  status: ReviewStatus;
  /** Queued or running without progress for 30 minutes (`isStaleInFlight`). */
  stale: boolean;
  skipReason: SkipReason | null;
  score: number | null;
  label: ScoreLabel | null;
  passed: boolean | null;
  /** The Revo check on GitHub: `passed` and no error-mode custom check failed (null when not done). */
  checkPassed: boolean | null;
  costUsd: number;
  createdAt: string;
};

/** One bucket (day or ISO week) of finished reviews; `avgScore` is null without a scored review. */
export type ScoreBucketDto = { date: string; avgScore: number | null; reviews: number };

/**
 * The overview for one window (`resolveWindow(range, now)`): every windowed
 * number is computed over `window` and compared with the window just before it.
 */
export type OverviewDto = {
  range: InsightRange;
  window: { from: string; to: string; days: number; bucket: 'day' | 'week' };
  /** Number of repos the user can see. 0 means "install Revo first". */
  repoCount: number;
  /** Fail threshold shared by the user's repos, null when they differ. */
  threshold: number | null;
  score: {
    /** Mean score of the window's finished reviews (one decimal), null without one. */
    current: number | null;
    previous: number | null;
    /** Scored reviews in the window. */
    reviews: number;
    /** Hero bars: days for 7d, ISO weeks for 30d and 90d. */
    buckets: ScoreBucketDto[];
    /** The daily chart: one bucket per day of the window. */
    days: ScoreBucketDto[];
  };
  prsReviewed: { current: number; previous: number; perDay: { date: string; value: number }[] };
  reviewRuns: { current: number; previous: number };
  precision: { useful: number; wrong: number; rate: number | null; previousRate: number | null };
  /** Money spent in the window ÷ PRs reviewed in it; `perDay` is null on days without a reviewed PR. */
  costPerPr: {
    current: number | null;
    previous: number | null;
    perDay: { date: string; value: number | null }[];
  };
  /** Budgets are monthly: spend since the 1st (UTC) of every accessible repo. */
  month: {
    monthStart: string;
    spentUsd: number;
    /** Budgets of the repos that are enabled or spent money this month (the same set as the spend). */
    budgetUsd: number;
  };
  /** Enabled repos whose monthly budget is reached. */
  budgetReached: BudgetDto[];
  latestReviews: ReviewFeedItemDto[];
};
