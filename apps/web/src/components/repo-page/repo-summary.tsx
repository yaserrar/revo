'use client';

import { ArrowRight, Chart, Coin1, DocumentText, Like1, TaskSquare, TickCircle } from 'iconsax-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  METRICS,
  RANGE_LABELS,
  windowedLabel,
  type InsightRange,
  type PullRequestSummaryDto,
} from '@revo/shared';
import { Panel } from '~/components/dashboard/panel';
import { HowCounted, metricRows } from '~/components/overview/how-counted';
import { formatScoreValue } from '~/components/revo/charts';
import { CheckMark, ReviewStatusChip } from '~/components/revo/chips';
import { ScoreBadge } from '~/components/revo/score-badge';
import { Sparkline } from '~/components/revo/sparkline';
import { Delta, StatCard } from '~/components/revo/stat-card';
import { EmptyState } from '~/components/shared/empty-state';
import { ErrorState } from '~/components/shared/error-state';
import { UserAvatar } from '~/components/shared/user-avatar';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { usePullRequests } from '~/hooks/prs';
import { useRepoSummary } from '~/hooks/repo-insights';
import { formatInt, formatMoney, formatPercentValue, formatRelative, shortSha } from '~/lib/format';
import { cn } from '~/lib/utils';
import type { RepoSummaryDto, Trend } from '~/types/repo-insights';
import { ImpactHero } from './impact-hero';
import {
  attentionItems,
  collectingText,
  IMPACT_ANCHORS,
  NOTHING_NEEDS_ATTENTION,
  plural,
  sectionHref,
  snapshotAsOfText,
} from './insight-text';
import { RepoSummarySkeleton } from './repo-page-skeleton';
import { RepoInsightError } from './repo-insight-error';

/**
 * Summary tab (spec 4.0): the impact equation, four tiles (live value and
 * change against the previous window, a sparkline of the nightly snapshots),
 * what needs attention, the latest reviews and a link to Trends.
 */
export function RepoSummary({
  repoId,
  range,
  threshold,
}: {
  repoId: string;
  range: InsightRange;
  /** The repo's fail threshold, for the latest reviews' verdicts (null while the page loads). */
  threshold: number | null;
}) {
  const summary = useRepoSummary(repoId, range);
  if (summary.isPending) return <RepoSummarySkeleton />;
  if (summary.isError)
    return <RepoInsightError error={summary.error} onRetry={() => void summary.refetch()} />;
  const data = summary.data;
  const loading = summary.isPlaceholderData;
  const r = data.range;
  const span = RANGE_LABELS[r];

  return (
    <div className={cn('space-y-4 transition-opacity', loading && 'opacity-70')} aria-busy={loading}>
      <h2 className="sr-only">Summary</h2>
      <ImpactHero
        impact={data.impact}
        range={r}
        prsReviewed={data.tiles.prsReviewed.value}
        href={(kind) => sectionHref(repoId, 'quality', r, IMPACT_ANCHORS[kind])}
      />
      <SummaryTiles data={data} />
      {data.snapshotAsOf ? (
        <p className="px-1 font-mono text-xs text-muted-foreground">
          {snapshotAsOfText(data.snapshotAsOf)}. The numbers above are live.
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <NeedsAttention data={data} repoId={repoId} />
        <Panel
          eyebrow="Latest reviews"
          title="Recently reviewed"
          labelledBy="repo-latest-reviews-title"
          divided
          bodyClassName="p-0 sm:p-0 pt-0 sm:pt-0"
          actions={
            <Button asChild variant="ghost" size="sm">
              <Link href={`/prs?repo=${encodeURIComponent(repoId)}`}>
                All pull requests
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          }
        >
          <RecentReviews repoId={repoId} threshold={threshold} />
        </Panel>
      </div>

      <p className="px-1">
        <Button asChild variant="ghost" size="sm" className="-ml-3">
          <Link href={`/trends?repo=${encodeURIComponent(repoId)}&range=${r}`}>
            Compare with other repos on Trends
            <ArrowRight className="size-4" />
          </Link>
        </Button>
      </p>

      <HowCounted
        rows={metricRows(['fixRate', 'avgScore', 'precision', 'costPerMergedPr', 'prsReviewed', 'stalePrs'])}
        note={`Days are UTC. The last ${span} end now (today counts as a day) and are compared with the ${span} before, cut at the same time of day. Sparklines draw the nightly snapshots: each point is the rolling ${span} ending that day.`}
      />
    </div>
  );
}

const versus = (range: InsightRange) => `vs the previous ${RANGE_LABELS[range]}`;

function SummaryTiles({ data }: { data: RepoSummaryDto }) {
  const r = data.range;
  const { avgScore, precision, costPerMergedPr, prsReviewed } = data.tiles;
  const votes = precision.useful + precision.wrong;
  const costs = costPerMergedPr.trend.points.map((p) => p.value ?? 0);
  const counts = prsReviewed.trend.points.map((p) => p.value ?? 0);
  return (
    <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
      <StatCard
        label={windowedLabel('avgScore', r)}
        definition={METRICS.avgScore.definition}
        value={<Small>{avgScore.value === null ? '—' : formatScoreValue(avgScore.value)}</Small>}
        unit={avgScore.value === null ? undefined : METRICS.avgScore.unit}
        icon={<Chart className="size-[18px]" />}
        delta={
          avgScore.trend.delta !== null ? (
            <Delta value={avgScore.trend.delta} caption={versus(r)} />
          ) : undefined
        }
        footnote={avgScore.value === null ? `No finished review in the last ${RANGE_LABELS[r]}` : undefined}
      >
        <TileTrend trend={avgScore.trend} range={r} />
      </StatCard>
      <StatCard
        label={windowedLabel('precision', r)}
        definition={METRICS.precision.definition}
        value={<Small>{precision.rate === null ? '—' : `${formatPercentValue(precision.rate)}%`}</Small>}
        icon={<Like1 className="size-[18px]" />}
        delta={
          precision.trend.delta !== null ? (
            <Delta value={precision.trend.delta} suffix=" pts" caption={versus(r)} />
          ) : undefined
        }
        footnote={
          votes === 0
            ? 'No votes yet: 👍/👎 on GitHub, or Useful/Wrong here'
            : `voted useful · ${formatInt(precision.useful)} of ${plural(votes, 'vote', 'votes')}`
        }
      >
        <TileTrend trend={precision.trend} range={r} domain={[0, 1]} />
      </StatCard>
      <StatCard
        label={windowedLabel('costPerMergedPr', r)}
        definition={METRICS.costPerMergedPr.definition}
        value={<Small>{costPerMergedPr.value === null ? '—' : formatMoney(costPerMergedPr.value)}</Small>}
        icon={<Coin1 className="size-[18px]" />}
        delta={
          costPerMergedPr.trend.delta !== null ? (
            <Delta
              // In cents, like the value: a change under half a cent reads "→ $0.00".
              value={Math.round(costPerMergedPr.trend.delta * 100) / 100}
              format={formatMoney}
              upIsGood={false}
              caption={versus(r)}
            />
          ) : undefined
        }
        footnote={
          <>
            {plural(costPerMergedPr.n, 'merged PR', 'merged PRs')}
            {costPerMergedPr.trend.previous === null
              ? ` · none merged in the previous ${RANGE_LABELS[r]}`
              : ''}
          </>
        }
      >
        <TileTrend
          trend={costPerMergedPr.trend}
          range={r}
          color="var(--chart-neutral)"
          domain={[0, Math.max(0.01, ...costs)]}
        />
      </StatCard>
      <StatCard
        label={windowedLabel('prsReviewed', r)}
        definition={METRICS.prsReviewed.definition}
        value={<Small>{formatInt(prsReviewed.value)}</Small>}
        icon={<TaskSquare className="size-[18px]" />}
        delta={
          prsReviewed.trend.delta !== null ? (
            <Delta value={prsReviewed.trend.delta} caption={versus(r)} />
          ) : undefined
        }
        footnote={plural(prsReviewed.reviewRuns, 'review run', 'review runs')}
      >
        <TileTrend trend={prsReviewed.trend} range={r} domain={[0, Math.max(1, ...counts)]} />
      </StatCard>
    </div>
  );
}

/** The tile's sparkline of nightly snapshots, or how many days are still missing. */
function TileTrend({
  trend,
  range,
  color,
  domain,
}: {
  trend: Trend;
  range: InsightRange;
  color?: string;
  domain?: [number, number];
}) {
  if (trend.collecting)
    return <p className="text-xs text-muted-foreground">{collectingText(trend.collecting)}</p>;
  return (
    <>
      <Sparkline data={trend.points.map((p) => p.value)} color={color} domain={domain} />
      <p className="mt-1.5 text-xs text-muted-foreground">Rolling {RANGE_LABELS[range]}, one point per day</p>
    </>
  );
}

/** Tiles sit two per row on small screens: a size down for their numerals. */
function Small({ children }: { children: ReactNode }) {
  return <span className="max-sm:text-[2.75rem]">{children}</span>;
}

function NeedsAttention({ data, repoId }: { data: RepoSummaryDto; repoId: string }) {
  const items = attentionItems(data.attention, repoId, data.range);
  return (
    <Panel eyebrow="Needs attention" title="To look at" labelledBy="repo-attention-title" divided>
      {items.length === 0 ? (
        <p className="flex items-start gap-2 text-sm text-ink-soft">
          <TickCircle className="mt-0.5 size-4 shrink-0 text-good-ink" aria-hidden="true" />
          {NOTHING_NEEDS_ATTENTION}
        </p>
      ) : (
        <ul className="-my-2 divide-y divide-border">
          {items.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className="group flex min-h-11 items-center justify-between gap-3 rounded-sm py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="min-w-0 break-words underline-offset-4 group-hover:underline">
                  {item.text}
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function RecentReviews({ repoId, threshold }: { repoId: string; threshold: number | null }) {
  const prs = usePullRequests({ repo: [repoId], pageSize: 5, sort: 'lastReviewed', dir: 'desc' });
  const now = new Date();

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
  threshold: number | null;
  now: Date;
}) {
  const review = pr.latestReview!;
  const done = review.status === 'done';
  return (
    <li className="group relative grid grid-cols-[3.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-5 py-3.5 transition-colors focus-within:bg-paper-sunken hover:bg-paper-sunken sm:grid-cols-[4.25rem_minmax(0,1fr)_auto_auto] sm:gap-x-5 sm:px-6">
      <ScoreBadge
        score={done ? review.score : null}
        passed={done ? review.passed : undefined}
        checkPassed={done ? review.checkPassed : undefined}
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
          <CheckMark passed={review.checkPassed ?? review.passed} />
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
