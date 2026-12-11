import { repoRef } from '@revo/github';
import type { InsightsJobPayload } from '@revo/shared';
import { syncPullRequestReviews } from '../review/reviewers';
import type { InsightsDeps } from './deps';
import { errorMessage, isRetryable } from './errors';

export type FlowSyncJobPayload = Extract<InsightsJobPayload, { kind: 'flow-sync' }>;

const HOUR_MS = 3600_000;
/** PRs merged or closed this recently are still read once more (spec 4.2). */
export const FLOW_SYNC_CLOSED_WITHIN_MS = 48 * HOUR_MS;
/** A PR whose reviews were read this recently is skipped. */
export const FLOW_SYNC_FRESH_MS = 12 * HOUR_MS;
/** At most this many PRs per repo per run. */
export const FLOW_SYNC_MAX_PRS = 100;

/**
 * The nightly PR flow sync of one repo (spec 4.2): for its open PRs and the
 * PRs merged or closed in the last 2 days whose reviews were not read in the
 * last 12 hours (oldest read first, at most 100), reads the live PR and its
 * reviews (`syncPullRequestReviews` with `refreshPr`: sizes, draft and GitHub
 * activity; state changes stay with the webhook and the review job).
 *
 * A PR GitHub refuses for good (deleted, 404) is logged and skipped; a
 * rate limit or an outage stops the run so BullMQ tries again later, and the
 * PRs already read are then skipped as fresh.
 */
export async function runFlowSync(
  payload: FlowSyncJobPayload,
  deps: Pick<InsightsDeps, 'prisma' | 'github' | 'log'>,
  now: Date,
): Promise<{ synced: number; skipped: number }> {
  const repo = await deps.prisma.repo.findUnique({ where: { id: payload.repoId }, select: { id: true } });
  if (!repo) {
    deps.log.info({ repoId: payload.repoId }, 'flow sync skipped: the repo is gone');
    return { synced: 0, skipped: 0 };
  }
  const closedSince = new Date(now.getTime() - FLOW_SYNC_CLOSED_WITHIN_MS);
  const staleBefore = new Date(now.getTime() - FLOW_SYNC_FRESH_MS);
  const prs = await deps.prisma.pullRequest.findMany({
    where: {
      repoId: repo.id,
      OR: [{ state: 'open' }, { mergedAt: { gte: closedSince } }, { closedAt: { gte: closedSince } }],
      AND: [{ OR: [{ reviewsSyncedAt: null }, { reviewsSyncedAt: { lt: staleBefore } }] }],
    },
    select: { id: true, number: true, author: true },
    orderBy: [{ reviewsSyncedAt: { sort: 'asc', nulls: 'first' } }, { number: 'asc' }],
    take: FLOW_SYNC_MAX_PRS,
  });
  if (prs.length === 0) return { synced: 0, skipped: 0 };

  const octokit = await deps.github.installation(payload.installationGithubId);
  const ref = repoRef(payload.repoFullName);
  let synced = 0;
  let skipped = 0;
  for (const pr of prs) {
    try {
      await syncPullRequestReviews(deps.prisma, octokit, ref, pr, { refreshPr: true });
      synced += 1;
    } catch (err) {
      if (isRetryable(err)) throw err;
      skipped += 1;
      deps.log.warn({ repoId: repo.id, pr: pr.number, err: errorMessage(err) }, 'flow sync of a PR failed');
    }
  }
  deps.log.info({ repoId: repo.id, synced, skipped }, 'flow sync done');
  return { synced, skipped };
}
