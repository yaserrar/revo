'use client';

import { InfoCircle, Refresh2 } from 'iconsax-react';
import { parseAsString, useQueryState } from 'nuqs';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ReviewDto } from '@revo/shared';
import { Panel } from '~/components/dashboard/panel';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { usePullRequest } from '~/hooks/prs';
import { useReview } from '~/hooks/reviews';
import { formatDate, formatRelative, shortSha } from '~/lib/format';
import { cn } from '~/lib/utils';
import { ApiError } from '~/services/api/client';
import type { PullRequestDetailDto } from '~/types/pull-request';
import { CustomChecksRow } from './custom-checks-row';
import { FindingCard } from './finding-card';
import { FixedFindings } from './fixed-findings';
import { PrHeader } from './pr-header';
import { PullRequestNotFound } from './pull-request-not-found';
import { RejectedFindings } from './rejected-findings';
import { useReviewAgainAction, type ReviewAgainAction } from './review-again';
import { ReviewHistory } from './review-history';
import { ReviewState } from './review-state';
import { RunDetails } from './run-details';
import { ScoreBreakdown } from './score-breakdown';
import { shownReviewIndex } from './shown-review';

const inFlight = (r: Pick<ReviewDto, 'status'> | null) => r?.status === 'queued' || r?.status === 'running';

/** What the live region says when the latest review leaves the queue. */
function finishedText(r: ReviewDto): string {
  if (r.status === 'done') return r.score === null ? 'Review finished' : `Review finished: score ${r.score}`;
  if (r.status === 'failed') return 'Review failed';
  return 'Review skipped';
}

/** How the latest review ended, for the "viewing an older review" banner. */
function latestText(r: ReviewDto): string {
  if (r.status === 'done')
    return r.score === null ? 'The latest review has no score.' : `The latest review scored ${r.score}.`;
  if (inFlight(r)) return r.stale ? 'The latest review has stalled.' : 'The latest review is in progress.';
  return r.status === 'failed' ? 'The latest review failed.' : 'The latest review was skipped.';
}

export function PrDetailView({ id, login }: { id: string; login: string }) {
  const pr = usePullRequest(id);
  if (pr.isPending) return <PrDetailSkeleton />;
  if (pr.isError) {
    if (pr.error instanceof ApiError && pr.error.status === 404) return <PullRequestNotFound />;
    return <ErrorState error={pr.error} message={pr.error.message} onRetry={() => void pr.refetch()} />;
  }
  return <PrDetail data={pr.data} login={login} />;
}

function PrDetail({ data, login }: { data: PullRequestDetailDto; login: string }) {
  const again = useReviewAgainAction(data);
  const [reviewParam, setReviewParam] = useQueryState(
    'review',
    parseAsString.withOptions({ history: 'replace' }),
  );
  const reviews = data.reviews;
  const latest = reviews[0] ?? null;
  const defaultReview = reviews[shownReviewIndex(reviews)] ?? null;
  const picked = reviewParam ? reviews.find((r) => r.id === reviewParam) : undefined;
  const review = picked ?? defaultReview;
  // An earlier result kept on screen while the latest review is queued, running or stalled (spec F9).
  const keepingPrevious = !picked && review !== null && review.id !== latest?.id;
  // An older review opened on purpose (`?review=`, spec F22).
  const viewingOlder = picked !== undefined && picked.id !== latest?.id && !keepingPrevious;
  const select = (rid: string) => void setReviewParam(rid === defaultReview?.id ? null : rid);

  const detail = useReview(review?.status === 'done' ? review.id : null);
  const d = detail.data?.review.id === review?.id ? detail.data : undefined;

  // Announce the end of a review that was in flight while the page was open.
  const [announcement, setAnnouncement] = useState('');
  const [seen, setSeen] = useState(latest ? { id: latest.id, status: latest.status } : null);
  if (latest && (seen?.id !== latest.id || seen.status !== latest.status)) {
    if (seen?.id === latest.id && inFlight(seen) && !inFlight(latest)) setAnnouncement(finishedText(latest));
    setSeen({ id: latest.id, status: latest.status });
  }

  // A fixed finding opens the earlier review that found it: scroll to it once that review has loaded.
  const focusFinding = useRef<string | null>(null);
  const loadedReview = detail.data?.review.id;
  useEffect(() => {
    const fid = focusFinding.current;
    const el = fid ? document.getElementById(`finding-${fid}`) : null;
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    focusFinding.current = null;
  }, [loadedReview]);

  const banner =
    keepingPrevious && review && latest ? (
      <PreviousResultBanner shown={review} latest={latest} again={again} />
    ) : viewingOlder && review && latest ? (
      <Banner
        action={
          <Button variant="outline" size="sm" onClick={() => void setReviewParam(null)}>
            Show the latest
          </Button>
        }
      >
        You are viewing the review of <span className="font-mono">{shortSha(review.headSha)}</span> (
        {formatDate(review.createdAt)}
        {review.status === 'done' && review.score !== null ? `, score ${review.score}` : ''}).{' '}
        {latestText(latest)}
      </Banner>
    ) : null;

  return (
    <>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
      <PrHeader
        pr={data}
        review={review}
        previousScore={d?.previousScore ?? null}
        again={again}
        banner={banner}
      />
      {review?.status === 'done' && d ? (
        <CustomChecksRow checks={d.checks} repoUrl={data.repo.url} headSha={review.headSha} />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
        <div className="min-w-0 space-y-6">
          {!review ? (
            <ReviewStateEmpty />
          ) : review.status !== 'done' ? (
            <ReviewState review={review} again={again} />
          ) : detail.isError ? (
            <ErrorState
              error={detail.error}
              message={detail.error.message}
              onRetry={() => void detail.refetch()}
            />
          ) : !d ? (
            <FindingsSkeleton />
          ) : (
            <>
              <Panel eyebrow="Score breakdown" title="Every point lost has a reason">
                <ScoreBreakdown rows={d.breakdown} score={review.score ?? 0} />
              </Panel>
              {d.findings.length === 0 ? (
                <ReviewState review={review} again={again} />
              ) : (
                <section aria-labelledby="findings-heading" className="space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 pt-2">
                    <h2 id="findings-heading" className="display text-3xl sm:text-4xl">
                      {d.findings.length} {d.findings.length === 1 ? 'finding' : 'findings'}
                    </h2>
                    <p className="text-sm text-ink-soft">Confirmed by a second pass · sorted by severity</p>
                  </div>
                  {d.findings.map((f, i) => (
                    <FindingCard
                      key={f.id}
                      finding={f}
                      position={i}
                      reviewId={review.id}
                      repoId={data.repo.id}
                      login={login}
                    />
                  ))}
                </section>
              )}
              <FixedFindings
                items={d.fixed}
                onOpen={(rid, fid) => {
                  focusFinding.current = fid;
                  select(rid);
                }}
              />
              <RejectedFindings items={d.rejected} hiddenByRules={d.hiddenByRules} repoId={data.repo.id} />
            </>
          )}
        </div>

        <aside
          className="space-y-6 lg:sticky lg:top-28 lg:self-start"
          aria-label="Review history and run details"
        >
          <Panel eyebrow={`Review history · ${reviews.length}`} bodyClassName="p-2 sm:p-2 pt-2 sm:pt-2">
            {reviews.length > 0 ? (
              <ReviewHistory
                reviews={reviews}
                selectedId={review?.id ?? null}
                blockersByReview={data.blockersByReview}
                onSelect={select}
              />
            ) : (
              <p className="px-3 py-2 text-sm text-ink-soft">No review yet.</p>
            )}
          </Panel>
          {review ? (
            <Panel eyebrow="Run details">
              <RunDetails review={review} />
            </Panel>
          ) : null}
        </aside>
      </div>
    </>
  );
}

/** "Showing the previous review (7ad7f23, 2 days ago, score 72). A new review of 961875f is in progress." */
function PreviousResultBanner({
  shown,
  latest,
  again,
}: {
  shown: ReviewDto;
  latest: ReviewDto;
  again: ReviewAgainAction;
}) {
  const stalled = latest.stale;
  return (
    <Banner
      tone={stalled ? 'warn' : 'accent'}
      action={
        stalled && again.allowed ? (
          <Button variant="outline" size="sm" onClick={again.run} disabled={again.pending}>
            <Refresh2 className={cn('size-4', again.pending && 'animate-spin')} />
            {again.pending ? 'Queuing…' : 'Retry'}
          </Button>
        ) : null
      }
    >
      Showing the previous review (<span className="font-mono">{shortSha(shown.headSha)}</span>,{' '}
      {formatRelative(shown.createdAt)}
      {shown.score !== null ? `, score ${shown.score}` : ''}). A new review of{' '}
      <span className="font-mono">{shortSha(latest.headSha)}</span>{' '}
      {stalled ? 'has stalled.' : 'is in progress.'}
    </Banner>
  );
}

function Banner({
  tone = 'neutral',
  action,
  children,
}: {
  tone?: 'neutral' | 'accent' | 'warn';
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-start gap-3 rounded-2xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between',
        tone === 'neutral' && 'border-border bg-paper-sunken',
        tone === 'accent' && 'border-accent-brand/25 bg-accent-brand-soft/40',
        tone === 'warn' && 'border-warn/30 bg-warn-soft/50',
      )}
    >
      <p className="flex min-w-0 items-start gap-2 text-sm">
        <InfoCircle className="mt-0.5 size-4 shrink-0 text-ink-soft" />
        <span className="min-w-0 break-words">{children}</span>
      </p>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

function ReviewStateEmpty() {
  return (
    <section className="rounded-3xl border border-dashed border-border p-8">
      <h2 className="display text-3xl">Not reviewed yet</h2>
      <p className="mt-2 max-w-md text-sm text-ink-soft">
        Revo reviews this pull request after the next push, or when you ask it to review again.
      </p>
    </section>
  );
}

function FindingsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading findings">
      <Skeleton className="h-44 rounded-3xl" />
      <Skeleton className="h-96 rounded-3xl" />
    </div>
  );
}

/** The PR page while it loads: the slim header's shape, then findings and the aside. */
export function PrDetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading pull request" className="space-y-8 sm:space-y-10">
      <div className="space-y-5">
        <Skeleton className="h-4 w-64" />
        <div className="flex items-start gap-4 sm:gap-6">
          <Skeleton className="size-14 shrink-0 rounded-full sm:size-[132px]" />
          <div className="min-w-0 flex-1 space-y-3">
            <Skeleton className="h-10 w-4/5 sm:h-12" />
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <FindingsSkeleton />
        <Skeleton className="h-96 rounded-3xl" />
      </div>
    </div>
  );
}
