'use client';

import { toast } from 'sonner';
import { useReviewAgain } from '~/hooks/prs';
import { shortSha } from '~/lib/format';
import type { PullRequestDetailDto } from '~/types/pull-request';

/** "Review again" as the header button, the stalled panel's Retry and the banner's Retry share it. */
export type ReviewAgainAction = {
  allowed: boolean;
  block: PullRequestDetailDto['reviewAgain']['block'];
  /** Why it is unavailable (server text), null when allowed. */
  reason: string | null;
  pending: boolean;
  run: () => void;
};

export function useReviewAgainAction(pr: PullRequestDetailDto): ReviewAgainAction {
  const again = useReviewAgain(pr.id);
  return {
    allowed: pr.reviewAgain.allowed,
    block: pr.reviewAgain.block,
    reason: pr.reviewAgain.reason,
    pending: again.isPending,
    run: () => {
      if (!pr.reviewAgain.allowed || again.isPending) return;
      again.mutate(undefined, {
        onSuccess: () =>
          toast.success('Review queued', {
            description: `Revo will review ${shortSha(pr.headSha)} again. This page updates when it finishes.`,
          }),
      });
    },
  };
}
