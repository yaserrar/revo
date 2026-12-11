import type { PullRequestSummaryDto, RepoDto, ReviewDto, ReviewStatus } from '@revo/shared';
import type { BudgetDto } from './repo';

/** Why "Review again" is unavailable, or null when it is allowed. */
export type ReviewAgainBlock =
  | 'budget'
  | 'disabled'
  | 'not_open'
  | 'suspended'
  | 'in_progress'
  | 'no_permission'
  /** The account used its free reviews this month (free tier). */
  | 'free_limit'
  /** Revo's free reviews are paused for every account until next month. */
  | 'free_paused'
  | null;

export type PullRequestDetailDto = PullRequestSummaryDto & {
  body: string;
  headSha: string;
  repo: Pick<RepoDto, 'id' | 'fullName' | 'url' | 'enabled'>;
  /** Every review, newest first. */
  reviews: ReviewDto[];
  /** Confirmed blockers per finished review (review id → count), so a failed check names its reason. */
  blockersByReview: Record<string, number>;
  /** The repo's threshold now: the GitHub check fails below it. */
  threshold: number;
  /**
   * When the repo's settings last changed (null: never saved, the default threshold
   * all along). Reviews are not stored with the threshold they ran with, so only a
   * review created after this moment surely ran with `threshold`.
   */
  thresholdSince: string | null;
  budget: BudgetDto;
  reviewAgain: { allowed: boolean; block: ReviewAgainBlock; reason: string | null };
};

/** Values offered by the PR list filters. */
export type PullRequestFiltersDto = {
  repos: Pick<RepoDto, 'id' | 'fullName'>[];
  authors: string[];
};

export type ReviewAgainResultDto = { reviewId: string; queuedAt: string };

/** What the page title needs (`#256 Persist cart · 66`): checked before the page renders. */
export type PullRequestHeadlineDto = {
  number: number;
  title: string;
  /** Newest first. */
  reviews: { status: ReviewStatus; score: number | null }[];
};
