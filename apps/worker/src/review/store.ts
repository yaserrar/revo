import {
  freeTierUsageEntry,
  reviewCostEntry,
  type FreeTierAccount,
  type PrismaClient,
  type Prisma,
} from '@revo/db';
import type { PullRequestInfo } from '@revo/github';
import type { ReviewCheckOutcome, ReviewedFinding, ReviewOutcome } from '@revo/review';
import {
  MAX_PROMPT_RULES,
  MAX_REPO_CHECKS,
  type AiSource,
  type ReviewTrigger,
  type SkipReason,
} from '@revo/shared';

type DoneOutcome = Extract<ReviewOutcome, { status: 'done' }>;

/** The GitHub account a run bills (its Revo-paid spend goes to the free-tier ledger). */
export type BilledAccount = Omit<FreeTierAccount, 'id'>;

/**
 * Repo, installation, settings, enabled learned rules (newest first, at most
 * MAX_PROMPT_RULES) and custom checks that are not off (in their order), or
 * null when the app was uninstalled since.
 */
export function loadRepo(prisma: PrismaClient, repoGithubId: number) {
  return prisma.repo.findUnique({
    where: { githubId: BigInt(repoGithubId) },
    include: {
      installation: true,
      settings: true,
      rules: {
        where: { enabled: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: MAX_PROMPT_RULES,
        select: { id: true, text: true, category: true, pathGlob: true, titleKey: true },
      },
      checks: {
        where: { mode: { not: 'off' } },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        take: MAX_REPO_CHECKS,
        select: { id: true, name: true, mode: true, instructions: true },
      },
    },
  });
}
export type LoadedRepo = NonNullable<Awaited<ReturnType<typeof loadRepo>>>;

function prState(pr: PullRequestInfo): 'open' | 'merged' | 'closed' {
  if (pr.state === 'open') return 'open';
  return pr.merged ? 'merged' : 'closed';
}

/** Sizes and GitHub activity of a live PR (PR flow, spec 4.2). Never the row's own `updatedAt`. */
export function pullRequestActivity(
  pr: Pick<PullRequestInfo, 'additions' | 'deletions' | 'changedFiles' | 'updatedAt'>,
) {
  return {
    additions: pr.additions,
    deletions: pr.deletions,
    changedFiles: pr.changedFiles,
    githubUpdatedAt: new Date(pr.updatedAt),
  };
}

/** Creates or refreshes the PR row from GitHub's current view of it. */
export function syncPullRequest(prisma: PrismaClient, repoId: string, pr: PullRequestInfo) {
  const fields = {
    ...pullRequestActivity(pr),
    githubId: BigInt(pr.githubId),
    title: pr.title,
    body: pr.body,
    author: pr.author,
    authorAvatarUrl: pr.authorAvatarUrl,
    baseRef: pr.baseRef,
    headRef: pr.headRef,
    headSha: pr.headSha,
    draft: pr.draft,
    state: prState(pr),
    url: pr.url,
    mergedAt: pr.mergedAt ? new Date(pr.mergedAt) : null,
    closedAt: pr.closedAt ? new Date(pr.closedAt) : null,
  };
  return prisma.pullRequest.upsert({
    where: { repoId_number: { repoId, number: pr.number } },
    create: { repoId, number: pr.number, openedAt: new Date(pr.createdAt), ...fields },
    update: fields,
  });
}

/** Queued reviews of other commits of the PR: replaced by the review of the head. */
export function supersededReviews(prisma: PrismaClient, pullRequestId: string, headSha: string) {
  return prisma.review.findMany({
    where: { pullRequestId, status: 'queued', headSha: { not: headSha } },
    select: { id: true, pullRequestId: true, headSha: true, checkRunId: true },
  });
}

/** The Review row of the head commit (created when the webhook did not create it). */
export function ensureReview(
  prisma: PrismaClient,
  input: { pullRequestId: string; repoId: string; headSha: string; model: string; trigger: ReviewTrigger },
) {
  return prisma.review.upsert({
    where: { pullRequestId_headSha: { pullRequestId: input.pullRequestId, headSha: input.headSha } },
    create: { ...input, status: 'queued' },
    update: {},
  });
}

/** Score of the PR's previous finished review, for "Previous review: 58 → 72". */
export async function previousScore(
  prisma: PrismaClient,
  pullRequestId: string,
  current: { id: string; status: string; score: number | null },
): Promise<number | null> {
  // "Review again" on the same commit: compare with that commit's last result.
  if (current.status === 'done' && current.score !== null) return current.score;
  const last = await prisma.review.findFirst({
    where: { pullRequestId, status: 'done', score: { not: null }, id: { not: current.id } },
    orderBy: [{ finishedAt: 'desc' }, { createdAt: 'desc' }],
    select: { score: true },
  });
  return last?.score ?? null;
}

/**
 * Head commit of the PR's latest finished review of another commit: the
 * files changed since then are reviewed first. Null on the first review.
 */
export async function lastReviewedSha(
  prisma: PrismaClient,
  pullRequestId: string,
  headSha: string,
): Promise<string | null> {
  const last = await prisma.review.findFirst({
    where: { pullRequestId, status: 'done', headSha: { not: headSha } },
    orderBy: [{ finishedAt: 'desc' }, { createdAt: 'desc' }],
    select: { headSha: true },
  });
  return last?.headSha ?? null;
}

/**
 * The run starts: `aiSource` is what pays for it (Revo's key, the account's key, the subscription).
 * A free run counts toward the account's free reviews from here (see `accountFreeReviewsUsed`).
 */
export function markRunning(
  prisma: Pick<PrismaClient, 'review'>,
  reviewId: string,
  trigger: ReviewTrigger,
  model: string,
  aiSource: AiSource,
) {
  return prisma.review.update({
    where: { id: reviewId },
    data: {
      status: 'running',
      trigger,
      model,
      aiSource,
      startedAt: new Date(),
      finishedAt: null,
      error: null,
      skipReason: null,
    },
  });
}

export function setCheckRunId(prisma: PrismaClient, reviewId: string, checkRunId: number) {
  return prisma.review.update({ where: { id: reviewId }, data: { checkRunId: BigInt(checkRunId) } });
}

/** Nothing was billed for a skipped run: `aiSource` goes back to null (an earlier run's payer is gone). */
export function markSkipped(
  prisma: PrismaClient,
  reviewId: string,
  reason: SkipReason,
  extra: { filesSkipped?: number; skippedFiles?: string[]; notes?: string[] } = {},
) {
  return prisma.review.update({
    where: { id: reviewId },
    data: {
      status: 'skipped',
      skipReason: reason,
      aiSource: null,
      error: null,
      filesReviewed: 0,
      ...extra,
      finishedAt: new Date(),
    },
  });
}

/** Usage billed by an attempt (tokens already spent count toward the budget). */
export type SpentUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
};

/** The spend of a finished engine run. */
export function spentFrom(usage: SpentUsage): SpentUsage {
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cachedTokens: usage.cachedTokens,
    cacheWriteTokens: usage.cacheWriteTokens,
    costUsd: usage.costUsd,
  };
}

function spentIncrements(spent: SpentUsage) {
  return {
    inputTokens: { increment: spent.inputTokens },
    outputTokens: { increment: spent.outputTokens },
    cachedTokens: { increment: spent.cachedTokens },
    cacheWriteTokens: { increment: spent.cacheWriteTokens },
    costUsd: { increment: spent.costUsd },
  };
}

/**
 * A failed attempt: back to queued (BullMQ retries) or failed on the last one.
 * What the attempt already billed is added to the review and to the dated
 * cost ledger, so the monthly budget sees it (and the free-tier ledger, when
 * Revo's key paid).
 */
export async function markAttemptFailed(
  prisma: PrismaClient,
  reviewId: string,
  input: {
    repoId: string;
    account: BilledAccount;
    final: boolean;
    error: string;
    spent: SpentUsage | null;
    /** What paid for the attempt (unknown when it failed before choosing). */
    aiSource?: AiSource;
  },
) {
  const spent = input.spent;
  await prisma.$transaction([
    prisma.review.update({
      where: { id: reviewId },
      data: {
        status: input.final ? 'failed' : 'queued',
        error: input.error,
        ...(input.final ? { finishedAt: new Date() } : {}),
        ...(spent ? spentIncrements(spent) : {}),
      },
    }),
    prisma.reviewCost.createMany({
      data: spent
        ? reviewCostEntry({
            repoId: input.repoId,
            reviewId,
            costUsd: spent.costUsd,
            ...(input.aiSource ? { aiSource: input.aiSource } : {}),
          })
        : [],
    }),
    prisma.freeTierUsage.createMany({
      data: spent
        ? freeTierUsageEntry({ account: input.account, aiSource: input.aiSource, costUsd: spent.costUsd })
        : [],
    }),
  ]);
}

/** Inline comment id of each confirmed finding shown on GitHub, by finding index. */
export type PostedFindings = Map<number, number>;

function findingRow(
  reviewId: string,
  f: ReviewedFinding,
  verified: boolean,
  posted: PostedFindings,
): Prisma.FindingCreateManyInput {
  const commentId = verified ? posted.get(f.index) : undefined;
  return {
    reviewId,
    index: f.index,
    category: f.category,
    severity: f.severity,
    originalSeverity: f.originalSeverity,
    file: f.file,
    lineStart: f.lineStart,
    lineEnd: f.lineEnd,
    title: f.title,
    explanation: f.explanation,
    suggestion: f.suggestion,
    snippet: f.snippet,
    snippetStartLine: f.snippetStartLine,
    confidence: f.confidence,
    verified,
    rejectReason: verified ? null : f.reason,
    posted: commentId !== undefined,
    githubCommentId: commentId === undefined ? null : BigInt(commentId),
    replacement: f.replacement ?? null,
    openSince: verified ? (f.openSince ?? null) : null,
    suppressedByRuleId: verified ? null : (f.suppressedByRuleId ?? null),
  };
}

/** Error-mode (`failed`) and warning-mode (`warned`) custom checks that failed. */
export function checkCounts(checks: readonly Pick<ReviewCheckOutcome, 'mode' | 'status'>[]) {
  return {
    failed: checks.filter((c) => c.status === 'fail' && c.mode === 'error').length,
    warned: checks.filter((c) => c.status === 'fail' && c.mode === 'warning').length,
  };
}

/**
 * Saves a finished review (spec 7.9): the review row, its confirmed and
 * rejected findings (replacing those of an earlier run of the same commit),
 * its custom check results and counts (spec 4.7), the rules it was sent, and
 * the PR's summary comment id. Tokens and cost add up across runs of the
 * same commit, and the run's cost is written to the dated ledger, so "Review
 * again" counts toward this month's budget whenever the commit was first reviewed.
 */
export async function saveDone(
  prisma: PrismaClient,
  input: {
    reviewId: string;
    repoId: string;
    account: BilledAccount;
    pullRequestId: string;
    outcome: DoneOutcome;
    posted: PostedFindings;
    summaryCommentId: number | null;
    aiSource: AiSource;
    /**
     * Findings of earlier reviews that this commit fixed: open ones, and ones a
     * person resolved on GitHub before the push that removed their lines.
     */
    fixedFindingIds?: readonly string[];
    /** The reviewed commit (where the fixes were seen). */
    headSha?: string;
    /** Learned rules sent with this review (their `appliedCount` goes up by one). */
    ruleIds?: readonly string[];
  },
) {
  const { outcome } = input;
  const now = new Date();
  const fixedIds = [...(input.fixedFindingIds ?? [])];
  const ruleIds = [...(input.ruleIds ?? [])];
  // A rule or check deleted while the review ran must not fail the save: its links are dropped.
  const referenced = [
    ...new Set(outcome.rejected.flatMap((f) => (f.suppressedByRuleId ? [f.suppressedByRuleId] : []))),
  ];
  const liveRules = new Set(
    referenced.length > 0
      ? (await prisma.repoRule.findMany({ where: { id: { in: referenced } }, select: { id: true } })).map(
          (r) => r.id,
        )
      : [],
  );
  const checkIds = outcome.checks.map((c) => c.checkId);
  const liveChecks = new Set(
    checkIds.length > 0
      ? (await prisma.repoCheck.findMany({ where: { id: { in: checkIds } }, select: { id: true } })).map(
          (c) => c.id,
        )
      : [],
  );
  const rejected = outcome.rejected.map((f) =>
    f.suppressedByRuleId && !liveRules.has(f.suppressedByRuleId)
      ? { ...f, suppressedByRuleId: undefined }
      : f,
  );
  const counts = checkCounts(outcome.checks);
  await prisma.$transaction([
    // A fix is the author agreeing with the finding: it counts as useful feedback.
    prisma.finding.updateMany({
      where: { id: { in: fixedIds }, OR: [{ resolution: null }, { resolution: 'dismissed' }] },
      data: { resolution: 'fixed', resolvedAt: now, resolvedSha: input.headSha ?? null },
    }),
    // A resolved thread whose code was then fixed was a fix, not a dismissal: drop its suggestion.
    prisma.repoRule.deleteMany({
      where: {
        repoId: input.repoId,
        sourceFindingId: { in: fixedIds },
        source: 'github_resolved',
        enabled: false,
        editedAt: null,
      },
    }),
    prisma.feedback.createMany({
      data: fixedIds.map((findingId) => ({
        findingId,
        source: 'fixed' as const,
        outcome: 'useful' as const,
      })),
    }),
    prisma.finding.deleteMany({ where: { reviewId: input.reviewId } }),
    prisma.finding.createMany({
      data: [
        ...outcome.findings.map((f) => findingRow(input.reviewId, f, true, input.posted)),
        ...rejected.map((f) => findingRow(input.reviewId, f, false, input.posted)),
      ],
    }),
    prisma.reviewCheckResult.deleteMany({ where: { reviewId: input.reviewId } }),
    prisma.reviewCheckResult.createMany({
      data: outcome.checks.map((c) => ({
        reviewId: input.reviewId,
        repoId: input.repoId,
        checkId: liveChecks.has(c.checkId) ? c.checkId : null,
        name: c.name,
        mode: c.mode,
        status: c.status,
        reason: c.reason,
        file: c.file,
        line: c.line,
      })),
    }),
    prisma.repoRule.updateMany({
      where: { id: { in: ruleIds }, repoId: input.repoId },
      data: { appliedCount: { increment: 1 } },
    }),
    prisma.review.update({
      where: { id: input.reviewId },
      data: {
        status: 'done',
        skipReason: null,
        error: null,
        score: outcome.score,
        label: outcome.label,
        passed: outcome.passed,
        model: outcome.model,
        ...spentIncrements(spentFrom(outcome.usage)),
        durationMs: outcome.durationMs,
        filesReviewed: outcome.filesReviewed,
        filesSkipped: outcome.filesSkipped,
        skippedFiles: outcome.skippedFiles.map((f) => f.path),
        notes: outcome.notes,
        aiSource: input.aiSource,
        checksFailed: counts.failed,
        checksWarned: counts.warned,
        finishedAt: now,
      },
    }),
    prisma.reviewCost.createMany({
      data: reviewCostEntry({
        repoId: input.repoId,
        reviewId: input.reviewId,
        costUsd: outcome.usage.costUsd,
        spentAt: now,
        aiSource: input.aiSource,
      }),
    }),
    prisma.freeTierUsage.createMany({
      data: freeTierUsageEntry({
        account: input.account,
        aiSource: input.aiSource,
        costUsd: outcome.usage.costUsd,
        spentAt: now,
      }),
    }),
    prisma.pullRequest.update({
      where: { id: input.pullRequestId },
      data: {
        lastReviewedAt: now,
        ...(input.summaryCommentId !== null ? { summaryCommentId: BigInt(input.summaryCommentId) } : {}),
      },
    }),
  ]);
}
