import type {
  FeedbackDto,
  FeedbackOutcome,
  FindingDto,
  RepoRuleDto,
  ReviewCheckResultDto,
  ReviewDto,
  ScoreBreakdownRow,
} from '@revo/shared';

export type ReviewDetailDto = {
  review: ReviewDto;
  /** Threshold of the repo now (the check is red under it). */
  threshold: number;
  /** Score of the review before this one on the same PR, for "58 → 72". */
  previousScore: number | null;
  breakdown: ScoreBreakdownRow[];
  /** Confirmed findings, in review order. */
  findings: FindingDto[];
  /** Findings pass 2 rejected, with their reasons. */
  rejected: FindingDto[];
  /** Problems of the previous review that this review's commit fixed. */
  fixed: FixedFindingDto[];
  /** Custom checks evaluated by this review, in the repo's check order (empty: none ran). */
  checks: ReviewCheckResultDto[];
  /** Rejected findings a learned rule hid, per rule (rules deleted since are not named). */
  hiddenByRules: HiddenByRulesDto;
};

/** "2 findings hidden by rules": the count and the rules behind it, most findings first. */
export type HiddenByRulesDto = {
  count: number;
  rules: { id: string; text: string; count: number }[];
};

/** A problem an earlier review found and a later commit fixed (its flagged lines changed). */
export type FixedFindingDto = Pick<
  FindingDto,
  'id' | 'reviewId' | 'category' | 'severity' | 'file' | 'lineStart' | 'lineEnd' | 'title'
>;

/** Result of saving or clearing feedback on a finding. */
export type FindingFeedbackDto = {
  findingId: string;
  myFeedback: FeedbackDto | null;
  feedbackCounts: Record<FeedbackOutcome, number>;
  feedbackFrom: FindingDto['feedbackFrom'];
  /** The rule a Wrong vote created or refreshed (spec 4.6); null otherwise. */
  rule: RepoRuleDto | null;
  /** A Wrong vote that made no rule because the voter has less than Write on GitHub. */
  ruleSkippedReason: 'permission' | null;
  /** The voter may edit the rule (Maintain or Admin on GitHub). */
  canEditRule: boolean;
};
