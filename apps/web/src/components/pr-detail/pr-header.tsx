'use client';

import { ExportSquare, Hierarchy3, Refresh2 } from 'iconsax-react';
import type { ReactNode } from 'react';
import type { ReviewDto } from '@revo/shared';
import { Breadcrumb } from '~/components/layout/breadcrumb';
import { CheckChip, PrStateChip, ReviewStatusChip } from '~/components/revo/chips';
import { ScoreDelta } from '~/components/revo/score-badge';
import { repoPageHref } from '~/components/repo-page/repo-href';
import { ScoreDial } from '~/components/revo/score-dial';
import { UserAvatar } from '~/components/shared/user-avatar';
import { Button } from '~/components/ui/button';
import { formatDate } from '~/lib/format';
import { cn } from '~/lib/utils';
import { useUiStore } from '~/store/ui.store';
import type { PullRequestDetailDto } from '~/types/pull-request';
import type { ReviewAgainAction } from './review-again';

const DIAL_LABEL: Partial<Record<ReviewDto['status'], string>> = {
  queued: 'Queued',
  running: 'Reviewing',
  skipped: 'Skipped',
  failed: 'Failed',
};

const REASON_ID = 'review-again-reason';

/**
 * The threshold `review` ran with, when it is surely today's: the review was
 * created after the settings last changed. Otherwise undefined, so a failed
 * check reads "Check failed" instead of naming a threshold it may not have had.
 */
function thresholdOf(review: ReviewDto, pr: PullRequestDetailDto): number | undefined {
  if (pr.thresholdSince !== null && review.createdAt < pr.thresholdSince) return undefined;
  return pr.threshold;
}

function dialLabel(review: ReviewDto | null): string | undefined {
  if (!review) return 'Not reviewed';
  if (review.status === 'done') return undefined;
  return review.stale ? 'Stalled' : DIAL_LABEL[review.status];
}

/**
 * Breadcrumb, title, what is true now (PR state and the latest check), one
 * meta line and the actions; the dial shows the review on screen (spec F16:
 * one dial, `sm` on phones, `md` from 640 px).
 */
export function PrHeader({
  pr,
  review,
  previousScore,
  again,
  banner,
}: {
  pr: PullRequestDetailDto;
  /** The review on screen (may be older than the latest). */
  review: ReviewDto | null;
  previousScore: number | null;
  again: ReviewAgainAction;
  /** A note about which review is on screen, between the breadcrumb and the dial. */
  banner?: ReactNode;
}) {
  const lastPrList = useUiStore((s) => s.lastPrListSearch);
  const latest = pr.reviews[0] ?? null;
  const done = review?.status === 'done';

  return (
    <header className="mb-8 sm:mb-10">
      <Breadcrumb
        items={[
          { label: 'Pull requests', href: lastPrList },
          { label: pr.repo.fullName, href: repoPageHref(pr.repo.id) },
          { label: `#${pr.number}` },
        ]}
      />
      {banner ? <div className="mt-5">{banner}</div> : null}
      <div className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-5 sm:gap-x-6 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-x-8">
        <ScoreDial
          key={review?.id ?? 'none'}
          score={done ? review.score : null}
          passed={done ? review.passed : undefined}
          checkPassed={done ? review.checkPassed : undefined}
          blockers={done ? pr.blockersByReview[review.id] : undefined}
          threshold={done ? thresholdOf(review, pr) : undefined}
          label={dialLabel(review)}
          responsiveSize={{ base: 'sm', sm: 'md' }}
        />
        <div className="min-w-0 space-y-3">
          <h1 className="display text-[2rem] leading-[1.05] text-balance break-words sm:text-5xl">
            {pr.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-ink-soft">Now:</span>
            <PrStateChip state={pr.state} draft={pr.draft} />
            {latest?.status === 'done' ? (
              <CheckChip passed={latest.checkPassed} />
            ) : latest ? (
              <ReviewStatusChip
                status={latest.status}
                // The Draft chip beside it already names a draft skip: "Skipped", not "Draft" twice.
                skipReason={pr.draft && latest.skipReason === 'draft' ? null : latest.skipReason}
                stale={latest.stale}
              />
            ) : null}
            {done && previousScore !== null && review.score !== null ? (
              <span className="ml-1 inline-flex items-center gap-2">
                <span className="text-xs text-ink-soft">Previous</span>
                <ScoreDelta from={previousScore} to={review.score} />
              </span>
            ) : null}
          </div>
          <p className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-ink-soft">
            <span className="flex items-center gap-2 text-foreground">
              <UserAvatar login={pr.author} src={pr.authorAvatarUrl} size="sm" className="size-5" />
              {pr.author}
            </span>
            <span className="flex min-w-0 items-center gap-1.5">
              <Hierarchy3 className="size-3.5 shrink-0" />
              <span className="truncate text-foreground">{pr.headRef}</span>
              <span aria-label="into">→</span>
              <span className="text-foreground">{pr.baseRef}</span>
            </span>
            <span>opened {formatDate(pr.openedAt)}</span>
          </p>
        </div>
        <Actions pr={pr} again={again} />
      </div>
    </header>
  );
}

/**
 * "Review again" and "Open on GitHub". A blocked "Review again" stays
 * focusable with `aria-disabled` and its reason as the description (spec
 * F12); merged and closed PRs show a sentence instead of the button.
 */
function Actions({ pr, again }: { pr: PullRequestDetailDto; again: ReviewAgainAction }) {
  const closed = again.block === 'not_open';
  const blocked = !again.allowed || again.pending;
  return (
    <div className="col-span-2 flex flex-col items-start gap-2 lg:col-span-1 lg:max-w-64 lg:items-end">
      <div className="flex flex-wrap gap-2 lg:justify-end">
        {closed ? null : (
          <Button
            variant={again.allowed ? 'accent' : 'outline'}
            onClick={again.run}
            aria-disabled={blocked ? 'true' : undefined}
            aria-describedby={!again.allowed && again.reason ? REASON_ID : undefined}
            className={cn(!again.allowed && 'cursor-not-allowed text-ink-soft hover:bg-transparent')}
          >
            <Refresh2 className={cn('size-4', again.pending && 'animate-spin')} />
            {again.pending ? 'Queuing…' : 'Review again'}
          </Button>
        )}
        <Button asChild variant="outline">
          <a href={pr.url} target="_blank" rel="noreferrer">
            Open on GitHub
            <ExportSquare className="size-4" />
          </a>
        </Button>
      </div>
      {closed ? (
        <p className="text-sm text-ink-soft">
          {pr.state === 'merged'
            ? 'Merged PRs are not reviewed again.'
            : 'Closed PRs are not reviewed again.'}
        </p>
      ) : !again.allowed && again.reason ? (
        <p id={REASON_ID} className="text-sm text-ink-soft lg:text-right">
          {again.reason}
        </p>
      ) : null}
    </div>
  );
}
