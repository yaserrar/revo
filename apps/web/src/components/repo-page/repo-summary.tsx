'use client';

import { ArrowRight, Chart, Clock, DocumentText, Hierarchy, Wallet2 } from 'iconsax-react';
import Link from 'next/link';
import { METRICS, resolveWindow, windowedLabel, type PullRequestSummaryDto } from '@revo/shared';
import { Panel } from '~/components/dashboard/panel';
import { CheckMark, ReviewStatusChip } from '~/components/revo/chips';
import { ScoreBadge } from '~/components/revo/score-badge';
import { Meter, StatCard } from '~/components/revo/stat-card';
import { EmptyState } from '~/components/shared/empty-state';
import { ErrorState } from '~/components/shared/error-state';
import { UserAvatar } from '~/components/shared/user-avatar';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { usePullRequests } from '~/hooks/prs';
import { formatMoney, formatRelative, shortSha } from '~/lib/format';
import type { RepoPageDto } from '~/types/repo-page';

const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
/** Window starts are UTC midnights (D1), so they read in UTC. */
const windowDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * Wave 1 Summary tab: the repo's fixed-window numbers (the same as its /repos
 * row) and its five most recently reviewed pull requests.
 */
export function RepoSummary({ page }: { page: RepoPageDto }) {
  const { repo, threshold } = page;
  const now = new Date();
  return (
    <div className="space-y-6">
      <h2 className="sr-only">Summary</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={windowedLabel('prsReviewed', '30d')}
          definition={METRICS.prsReviewed.definition}
          value={repo.prsReviewed}
          unit={METRICS.prsReviewed.unit}
          icon={<Hierarchy className="size-4" />}
          footnote={`Since ${windowDayFmt.format(resolveWindow('30d', now).from)}`}
        />
        <StatCard
          label={windowedLabel('avgScore', '30d')}
          definition={METRICS.avgScore.definition}
          value={repo.avgScore ?? '—'}
          unit={repo.avgScore === null ? undefined : METRICS.avgScore.unit}
          icon={<Chart className="size-4" />}
          footnote={repo.avgScore === null ? 'No finished review in 30 days' : `Fails below ${threshold}`}
        />
        <StatCard
          label="Last review"
          value={repo.lastReviewAt ? dayFmt.format(new Date(repo.lastReviewAt)) : '—'}
          icon={<Clock className="size-4" />}
          footnote={repo.lastReviewAt ? formatRelative(repo.lastReviewAt, now) : 'Not reviewed yet'}
        />
        <StatCard
          label={`Spent · ${monthFmt.format(now)}`}
          definition={METRICS.spentMonth.definition}
          value={formatMoney(repo.budget.spentUsd)}
          icon={<Wallet2 className="size-4" />}
          footnote={`of ${formatMoney(repo.budget.budgetUsd)} budget`}
        >
          <Meter
            kind="budget"
            value={repo.budget.spentUsd}
            max={repo.budget.budgetUsd}
            label="Spent this month against the budget"
          />
        </StatCard>
      </div>

      <Panel
        eyebrow="Latest reviews"
        title="Recently reviewed"
        labelledBy="repo-latest-reviews-title"
        divided
        bodyClassName="p-0 sm:p-0 pt-0 sm:pt-0"
        actions={
          <>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/prs?repo=${encodeURIComponent(repo.id)}`}>
                All pull requests
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/trends?repo=${encodeURIComponent(repo.id)}`}>
                Trends for this repo
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </>
        }
      >
        <RecentReviews repoId={repo.id} threshold={threshold} now={now} />
      </Panel>
    </div>
  );
}

function RecentReviews({ repoId, threshold, now }: { repoId: string; threshold: number; now: Date }) {
  const prs = usePullRequests({ repo: [repoId], pageSize: 5, sort: 'lastReviewed', dir: 'desc' });

  if (prs.isPending)
    return (
      <div className="divide-y divide-border" aria-busy="true" aria-label="Loading the latest reviews">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-5 py-4 sm:px-6">
            <Skeleton className="size-8 rounded-full" />
            <Skeleton className="h-4 flex-1" />
          </div>
        ))}
      </div>
    );
  if (prs.isError)
    return (
      <ErrorState
        error={prs.error}
        headingLevel={3}
        onRetry={() => void prs.refetch()}
        className="m-5 sm:m-6"
      />
    );

  const reviewed = prs.data.items.filter((p) => p.latestReview !== null);
  if (reviewed.length === 0)
    return (
      <EmptyState
        icon={DocumentText}
        title="No reviews yet"
        description="Revo reviews the next pull request opened on this repo."
        headingLevel={3}
        className="m-5 sm:m-6"
      />
    );
  return (
    <ol className="divide-y divide-border">
      {reviewed.map((p) => (
        <RecentReviewRow key={p.id} pr={p} threshold={threshold} now={now} />
      ))}
    </ol>
  );
}

/** One PR: its latest score and check, title (the row's link), number, author, commit and time. */
function RecentReviewRow({
  pr,
  threshold,
  now,
}: {
  pr: PullRequestSummaryDto;
  threshold: number;
  now: Date;
}) {
  const review = pr.latestReview!;
  const done = review.status === 'done';
  return (
    <li className="group relative grid grid-cols-[3.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-5 py-3.5 transition-colors focus-within:bg-paper-sunken hover:bg-paper-sunken sm:grid-cols-[4.25rem_minmax(0,1fr)_auto_auto] sm:gap-x-5 sm:px-6">
      <ScoreBadge
        score={done ? review.score : null}
        passed={done ? review.passed : undefined}
        blockers={pr.severityCounts.blocker}
        threshold={threshold}
      />
      <span className="min-w-0">
        <Link
          href={`/prs/${pr.id}`}
          className="block truncate text-[15px] font-medium underline-offset-4 outline-none group-hover:underline after:absolute after:inset-0 focus-visible:underline focus-visible:after:rounded-sm focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
        >
          {pr.title}
        </Link>
        <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs text-muted-foreground">
          <UserAvatar login={pr.author} src={pr.authorAvatarUrl} size="sm" className="size-4" />
          <span>#{pr.number}</span>
          <span>{pr.author}</span>
          <span title={`Commit ${review.headSha}`}>{shortSha(review.headSha)}</span>
        </span>
      </span>
      <span className="col-start-2 flex items-center gap-2 sm:col-start-auto sm:justify-end">
        {done ? (
          <CheckMark passed={review.passed} />
        ) : (
          <ReviewStatusChip status={review.status} skipReason={review.skipReason} stale={review.stale} />
        )}
      </span>
      <time
        dateTime={pr.lastReviewedAt ?? review.createdAt}
        className="col-start-2 font-mono text-xs whitespace-nowrap text-muted-foreground sm:col-start-auto sm:w-28 sm:text-right"
      >
        {formatRelative(pr.lastReviewedAt ?? review.createdAt, now)}
      </time>
    </li>
  );
}
