import type {
  CheckMode,
  CheckStatus,
  EngineKind,
  Finding,
  LearnedRule,
  ModelId,
  RepoSettings,
  ScoreBreakdownRow,
  ScoreLabel,
  Severity,
  SeverityCounts,
  Verification,
} from '@revo/shared';
import type { ReviewContext } from './context';
import type { CallUsage } from './pricing';
import type { FileReader } from './related';

/** Status of a file in a PR, as GitHub reports it. */
export type ChangedFileStatus =
  'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed' | 'unchanged';

export type ChangedFile = {
  /** Path in the new version. */
  path: string;
  previousPath?: string;
  status: ChangedFileStatus;
  /** Unified diff from GitHub. Missing for binary or very large files. */
  patch?: string;
  additions: number;
  deletions: number;
  /** Full new content, when fetched (used for context and snippets). */
  newContent?: string;
  /**
   * Set when the file changed since Revo's last review of this PR (a later
   * push): reviewed first, and `patch` is the diff of those new commits alone
   * (missing when GitHub gives none, e.g. binary or too large).
   */
  sinceLastReview?: { patch?: string };
};

/** A file not changed by the PR but given as context (imports, Prisma schema, users of a removed name). */
export type RelatedFile = {
  path: string;
  content: string;
  /** Why it is in the context, when it is not a plain import (shown to the model). */
  reason?: string;
};

/**
 * Paths of repo files that may contain `name` (a text search, e.g. GitHub code
 * search). Results are re-checked against the file content at the PR head.
 */
export type UsageSearch = (name: string) => Promise<string[]>;

export type PrInfo = { title: string; body: string };

/** The repo settings the engine needs. */
export type ReviewSettingsInput = Pick<
  RepoSettings,
  'model' | 'categories' | 'ignoreGlobs' | 'threshold' | 'maxFindings' | 'instructions'
>;

/** A custom check of the repo, evaluated in pass 1 (checks turned off are never sent). */
export type CustomCheck = {
  id: string;
  name: string;
  mode: Exclude<CheckMode, 'off'>;
  instructions: string;
};

/** Pass 1's answer for one custom check. `file`/`line` point at the code that decides a failure. */
export type CheckResult = {
  checkId: string;
  status: CheckStatus;
  /** Why, at most CHECK_REASON_MAX characters. */
  reason: string;
  file: string | null;
  line: number | null;
};

/** A check result with the check's name and mode, as the review outcome lists it. */
export type ReviewCheckOutcome = CheckResult & Pick<CustomCheck, 'name' | 'mode'>;

/** What an engine sees: the files kept after filtering and size limits. */
export type EngineContext = {
  pr: PrInfo;
  files: ChangedFile[];
  related: RelatedFile[];
  settings: ReviewSettingsInput;
  model: ModelId;
  /** The rendered context (PR, files, related files), within the token budget. */
  context: ReviewContext;
  /** Rules learned from this repo's feedback (both passes see them). */
  rules?: LearnedRule[];
  /** Custom checks to evaluate in pass 1. */
  checks?: CustomCheck[];
};

/** Pass 2's answer, plus the learned rule a rejection follows (a known rule id only). */
export type RuleVerification = Verification & { suppressedByRule?: string };

/** `checks`: one result per custom check of the context (engines that cannot answer leave it out). */
export type FindResult = { findings: Finding[]; checks?: CheckResult[]; usage: CallUsage };
export type VerifyResult = { verifications: RuleVerification[]; usage: CallUsage };

/**
 * A review engine runs the two AI passes. `fakeEngine` is deterministic and
 * offline; the Claude engine calls the API. Engines throw on failure; the
 * caller (the worker) marks the review failed and retries.
 */
export interface ReviewEngine {
  readonly kind: EngineKind;
  /** Pass 1: find up to 10 problems in the change. */
  find(ctx: EngineContext): Promise<FindResult>;
  /** Pass 2: confirm or reject every finding of pass 1, in one call. */
  verify(ctx: EngineContext, findings: Finding[]): Promise<VerifyResult>;
}

export type ReviewInput = {
  pr: PrInfo;
  files: ChangedFile[];
  related: RelatedFile[];
  settings: ReviewSettingsInput;
  engine: ReviewEngine;
  /**
   * Reads repo files at the PR head. When given, related files (imports and
   * the Prisma schema, spec 7.4) are collected for the files kept after the
   * size limits and added to `related`.
   */
  readFile?: FileReader;
  /**
   * Searches the repo for files containing a term: users of a name the change
   * removes or renames, and importers of a changed module (their callers of
   * changed functions are given as context). Needs `readFile`.
   */
  searchUsages?: UsageSearch;
  /**
   * Enabled rules learned from this repo's feedback (newest first, at most
   * MAX_PROMPT_RULES): shown to both passes, and a confirmed finding a rule
   * matches is rejected.
   */
  rules?: LearnedRule[];
  /** Custom checks (mode error or warning), evaluated in pass 1 with no extra call. */
  checks?: CustomCheck[];
};

/** A finding ready to save and show. */
export type ReviewedFinding = Finding & {
  /** Position in its list, 0 = most important. */
  index: number;
  /** Severity from pass 1 when pass 2 lowered it. */
  originalSeverity: Severity | null;
  /** Pass 2's reason (why it was kept or rejected). */
  reason: string;
  /** Code lines for display (at most 30). */
  snippet: string;
  /** Line number of the first snippet line. */
  snippetStartLine: number;
  /**
   * Head commit of an earlier review of the PR that already found it (still
   * open since then); absent for a problem first found by this review.
   */
  openSince?: string;
  /** The learned rule that rejected it (pass 2 or the rule filter). */
  suppressedByRuleId?: string;
};

/** `size_limit`: over the line or file limits; `token_budget`: did not fit in the tokens of a pass. */
export type SkippedFileReason = 'ignored' | 'removed' | 'binary' | 'size_limit' | 'token_budget';
export type SkippedFile = { path: string; reason: SkippedFileReason };

export type ReviewUsage = {
  inputTokens: number;
  outputTokens: number;
  /** Cache-read tokens (Review.cachedTokens). */
  cachedTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
};

type OutcomeBase = {
  model: ModelId;
  engine: EngineKind;
  filesReviewed: number;
  filesSkipped: number;
  skippedFiles: SkippedFile[];
  /** Notes for the comment and dashboard, e.g. "Large PR: reviewed 18 of 52 files." */
  notes: string[];
  durationMs: number;
};

export type ReviewOutcome =
  | (OutcomeBase & {
      status: 'done';
      /** Confirmed findings, deduplicated, sorted by severity then confidence, capped at maxFindings. */
      findings: ReviewedFinding[];
      /** Rejected by pass 2 (or outside the change), with the reason. Never posted. */
      rejected: ReviewedFinding[];
      score: number;
      label: ScoreLabel;
      passed: boolean;
      counts: SeverityCounts;
      breakdown: ScoreBreakdownRow[];
      usage: ReviewUsage;
      /** One result per custom check sent (never change the score, label or passed). */
      checks: ReviewCheckOutcome[];
    })
  | (OutcomeBase & {
      status: 'skipped';
      /** `too_large`: not even one file fits in the per-pass token limit. */
      skipReason: 'no_reviewable_files' | 'too_large';
    });
