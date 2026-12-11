/**
 * First human reviews of a PR (spec 4.2, PR flow). There is no
 * `pull_request_review` event in the App: the reviews are read from GitHub
 * when Revo reviews the PR, and once a night by the insights `flow-sync` job.
 */
import type { PrismaClient, PullRequest } from '@revo/db';
import {
  getPullRequest,
  listPullRequestReviews,
  type GithubClient,
  type PullRequestReview,
  type RepoRef,
} from '@revo/github';
import { isBotLogin } from '@revo/shared';
import { pullRequestActivity } from './store';

export type SyncPullRequestReviewsOptions = {
  /**
   * Read the live PR first and store its sizes, draft flag and GitHub
   * activity (`updated_at`). State changes stay with the webhook and the
   * review job.
   */
  refreshPr?: boolean;
  now?: Date;
};

/** What the reviews say: the earliest review by a person other than the author, and who reviewed. */
export function humanReviews(
  reviews: readonly PullRequestReview[],
  author: string,
): { firstHumanReviewAt: Date | null; humanReviewers: string[] } {
  const human = reviews.filter(
    (r): r is PullRequestReview & { user: NonNullable<PullRequestReview['user']>; submittedAt: string } =>
      r.user !== null &&
      r.user.type === 'User' &&
      r.user.login.toLowerCase() !== author.toLowerCase() &&
      !isBotLogin(r.user.login) &&
      r.state !== 'PENDING' &&
      r.submittedAt !== null,
  );
  const times = human.map((r) => Date.parse(r.submittedAt)).filter((t) => Number.isFinite(t));
  const logins = new Map<string, string>();
  for (const r of human)
    if (!logins.has(r.user.login.toLowerCase())) logins.set(r.user.login.toLowerCase(), r.user.login);
  return {
    firstHumanReviewAt: times.length > 0 ? new Date(Math.min(...times)) : null,
    humanReviewers: [...logins.values()].sort((a, b) => a.localeCompare(b)),
  };
}

/**
 * Reads the PR's reviews and stores `firstHumanReviewAt`, `humanReviewers`
 * and `reviewsSyncedAt`. With `refreshPr`, the live PR's sizes, draft flag
 * and `githubUpdatedAt` are written too (never its state).
 */
export async function syncPullRequestReviews(
  prisma: PrismaClient,
  octokit: GithubClient,
  ref: RepoRef,
  pr: Pick<PullRequest, 'id' | 'number' | 'author'>,
  opts: SyncPullRequestReviewsOptions = {},
): Promise<void> {
  const live = opts.refreshPr ? await getPullRequest(octokit, ref, pr.number) : null;
  const reviews = await listPullRequestReviews(octokit, ref, pr.number);
  const { firstHumanReviewAt, humanReviewers } = humanReviews(reviews, live?.author ?? pr.author);
  await prisma.pullRequest.update({
    where: { id: pr.id },
    data: {
      ...(live ? { ...pullRequestActivity(live), draft: live.draft } : {}),
      firstHumanReviewAt,
      humanReviewers,
      reviewsSyncedAt: opts.now ?? new Date(),
    },
  });
}
