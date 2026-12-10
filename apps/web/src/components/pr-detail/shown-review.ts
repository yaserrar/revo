import type { ReviewStatus } from '@revo/shared';

type ReviewLike = { status: ReviewStatus; score: number | null };

const inFlight = (r: ReviewLike) => r.status === 'queued' || r.status === 'running';

/**
 * Index of the review the PR page opens on (reviews newest first): the latest,
 * except while it is queued, running or stalled and an earlier review finished,
 * whose result stays on screen until the new one is done (spec F9). -1 for none.
 */
export function shownReviewIndex(reviews: readonly ReviewLike[]): number {
  const latest = reviews[0];
  if (!latest) return -1;
  if (!inFlight(latest)) return 0;
  const previous = reviews.findIndex((r) => r.status === 'done');
  return previous === -1 ? 0 : previous;
}

/** Page title of a PR: `#256 Persist cart · 66` (no score when the shown review has none). */
export function pullRequestTitle(pr: {
  number: number;
  title: string;
  reviews: readonly ReviewLike[];
}): string {
  const shown = pr.reviews[shownReviewIndex(pr.reviews)];
  const score = shown?.status === 'done' ? shown.score : null;
  return score === null ? `#${pr.number} ${pr.title}` : `#${pr.number} ${pr.title} · ${score}`;
}
