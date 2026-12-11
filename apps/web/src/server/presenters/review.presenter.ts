import 'server-only';
import { decimalToNumber, type Review } from '@revo/db';
import { isStaleInFlight, type ReviewDto } from '@revo/shared';

/**
 * The Revo check on GitHub passed: the score verdict passed and no error-mode
 * custom check failed. Null while the review is not done.
 */
export function reviewCheckPassed(r: Pick<Review, 'status' | 'passed' | 'checksFailed'>): boolean | null {
  if (r.status !== 'done' || r.passed === null) return null;
  return r.passed && r.checksFailed === 0;
}

/** `now` decides `stale`; pass one instant when presenting several reviews. */
export function presentReview(r: Review, now: Date = new Date()): ReviewDto {
  return {
    id: r.id,
    pullRequestId: r.pullRequestId,
    headSha: r.headSha,
    status: r.status,
    skipReason: r.skipReason,
    trigger: r.trigger,
    score: r.score,
    label: r.label,
    passed: r.passed,
    model: r.model,
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
    cachedTokens: r.cachedTokens,
    cacheWriteTokens: r.cacheWriteTokens,
    costUsd: decimalToNumber(r.costUsd),
    durationMs: r.durationMs,
    filesReviewed: r.filesReviewed,
    filesSkipped: r.filesSkipped,
    skippedFiles: r.skippedFiles,
    notes: r.notes,
    error: r.error,
    aiSource: r.aiSource,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    stale: isStaleInFlight(r, now),
    checkPassed: reviewCheckPassed(r),
    checksFailed: r.checksFailed,
    checksWarned: r.checksWarned,
    finishedAt: r.finishedAt?.toISOString() ?? null,
  };
}
