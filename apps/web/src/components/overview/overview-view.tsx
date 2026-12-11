'use client';

import { ArrowRight, Chart, Coin1, Like1, TaskSquare } from 'iconsax-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  METRICS,
  RANGE_LABELS,
  SCORE_LABEL_TEXT,
  scoreLabel,
  splitFullName,
  windowedLabel,
} from '@revo/shared';
import { InstallCta } from '~/components/dashboard/install-cta';
import { Panel } from '~/components/dashboard/panel';
import { formatScoreValue, ScoreBars } from '~/components/revo/charts';
import { Sparkline } from '~/components/revo/sparkline';
import { Delta, Meter, StatCard } from '~/components/revo/stat-card';
import { EmptyState } from '~/components/shared/empty-state';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import { useOverview } from '~/hooks/overview';
import { useAppStatus } from '~/hooks/status';
import { useWide } from '~/components/trends/use-narrow';
import { formatInt, formatMoney, formatPercentValue } from '~/lib/format';
import { delta, roundTo, scoreChangeText } from '~/lib/metrics';
import { cn } from '~/lib/utils';
import type { OverviewDto } from '~/types/overview';
import { HowCounted, metricRows } from './how-counted';
import { LatestReviews } from './latest-reviews';
import { OverviewSkeleton } from './overview-skeleton';
import { useOverviewRange } from './range-toggle';
import { ScoreChart } from './score-chart';

const monthName = (iso: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(new Date(iso));

const plural = (n: number, one: string, many: string) => `${formatInt(n)} ${n === 1 ? one : many}`;

export function OverviewView({ installUrl }: { installUrl: string | null }) {
  const [range] = useOverviewRange();
  const { data, isPending, isError, error, refetch, isPlaceholderData } = useOverview(range);

  if (isPending) return <OverviewSkeleton />;
  if (isError) return <ErrorState error={error} onRetry={() => void refetch()} className="mt-2" />;
  if (data.repoCount === 0) return <InstallCta installUrl={installUrl} />;

  return <Overview data={data} loading={isPlaceholderData} />;
}

function Overview({ data, loading }: { data: OverviewDto; loading: boolean }) {
  const status = useAppStatus();
  // From lg the hero spans two tile rows: taller bars fill it instead of leaving a gap.
  const wide = useWide();
  const now = new Date();
  const r = data.range;
  const span = RANGE_LABELS[r];
  const versus = `vs the previous ${span}`;
  const { current, previous } = data.score;
  const scoreDelta = delta(current, previous, 1);
  const { useful, wrong, rate, previousRate } = data.precision;
  const votes = useful + wrong;
  const prs = data.prsReviewed;
  const runs = data.reviewRuns.current;
  const costPerPr = data.costPerPr;

  return (
    <div className={cn('space-y-4 transition-opacity', loading && 'opacity-70')} aria-busy={loading}>
      <h2 className="sr-only">At a glance</h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          emphasis
          label={windowedLabel('avgScore', r)}
          definition={METRICS.avgScore.definition}
          value={current === null ? '—' : formatScoreValue(current)}
          unit={current === null ? undefined : METRICS.avgScore.unit}
          delta={
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] font-medium">
              <span className="text-background/80 dark:text-ink-soft">
                {current === null
                  ? `No reviews in the last ${span}`
                  : SCORE_LABEL_TEXT[scoreLabel(Math.round(current))]}
              </span>
              {scoreDelta !== null ? <HeroDelta value={scoreDelta} caption={versus} /> : null}
            </div>
          }
          className="col-span-2 lg:row-span-2"
        >
          <ScoreBars
            buckets={data.score.buckets}
            threshold={data.threshold}
            bucket={data.window.bucket}
            span={span}
            surface="raised"
            height={wide ? 320 : 190}
          />
        </StatCard>

        <StatCard
          label={windowedLabel('prsReviewed', r)}
          definition={METRICS.prsReviewed.definition}
          value={<Small>{formatInt(prs.current)}</Small>}
          icon={<TaskSquare className="size-[18px]" />}
          delta={<Delta value={prs.current - prs.previous} caption={versus} />}
          footnote={plural(runs, 'review run', 'review runs')}
        >
          <Sparkline
            data={prs.perDay.map((d) => d.value)}
            domain={[0, Math.max(1, ...prs.perDay.map((d) => d.value))]}
          />
          <Caption>PRs reviewed per day</Caption>
        </StatCard>

        <StatCard
          label={windowedLabel('precision', r)}
          definition={METRICS.precision.definition}
          value={<Small>{rate === null ? '—' : `${formatPercentValue(rate)}%`}</Small>}
          icon={<Like1 className="size-[18px]" />}
          delta={
            rate !== null && previousRate !== null ? (
              <Delta value={Math.round((rate - previousRate) * 100)} suffix=" pts" caption={versus} />
            ) : undefined
          }
          footnote={
            votes === 0
              ? 'No votes yet: 👍/👎 on GitHub, or Useful/Wrong here'
              : `voted useful · ${formatInt(useful)} of ${plural(votes, 'vote', 'votes')}`
          }
        >
          <Meter value={rate === null ? 0 : rate * 100} max={100} label="Share of votes marked useful" />
        </StatCard>

        <StatCard
          label={`Spent · ${monthName(data.month.monthStart)}`}
          definition={METRICS.spentMonth.definition}
          value={<Small>{formatMoney(data.month.spentUsd)}</Small>}
          icon={<Coin1 className="size-[18px]" />}
          footnote={
            <>
              of {formatMoney(data.month.budgetUsd)} monthly budget
              {data.budgetReached.length > 0
                ? ` · ${data.budgetReached.map((b) => splitFullName(b.repoFullName).name).join(', ')} at the limit`
                : null}
            </>
          }
        >
          <Meter
            value={data.month.spentUsd}
            max={data.month.budgetUsd}
            kind="budget"
            label="Spent this month against the budget"
          />
        </StatCard>

        <StatCard
          label={windowedLabel('costPerPr', r)}
          definition={METRICS.costPerPr.definition}
          value={<Small>{costPerPr.current === null ? '—' : formatMoney(costPerPr.current)}</Small>}
          icon={<Chart className="size-[18px]" />}
          footnote={
            costPerPr.previous === null
              ? `No PR reviewed in the previous ${span}`
              : `${formatMoney(costPerPr.previous)} in the previous ${span}`
          }
        >
          <Sparkline
            data={costPerPr.perDay.map((d) => d.value)}
            color="var(--chart-neutral)"
            domain={[0, Math.max(0.01, ...costPerPr.perDay.map((d) => d.value ?? 0))]}
          />
          <Caption>Cost per PR per day</Caption>
        </StatCard>
      </div>

      <Panel
        title={`Average score per day · ${span}`}
        labelledBy="score-per-day-title"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/trends?range=${r}`}>
              Trends
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        }
      >
        <p className="mb-4 text-sm text-ink-soft">{scoreChangeText(current, previous, span)}</p>
        <ScoreChart days={data.score.days} threshold={data.threshold} blocked={status.data?.blocked} />
      </Panel>

      <Panel
        eyebrow="Latest reviews"
        title="Fresh off the queue"
        labelledBy="latest-reviews-title"
        divided
        bodyClassName="p-0 sm:p-0 pt-0 sm:pt-0"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/prs">
              All pull requests
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        }
      >
        {data.latestReviews.length === 0 ? (
          <EmptyState
            icon={TaskSquare}
            title="Waiting for the first PR"
            description="Open a pull request on a repo where Revo is installed. Its score appears here within two minutes."
            className="m-5 sm:m-6"
          />
        ) : (
          <LatestReviews items={data.latestReviews} now={now} range={r} />
        )}
      </Panel>

      <HowCounted
        rows={metricRows(['avgScore', 'prsReviewed', 'reviewRuns', 'precision', 'costPerPr', 'spentMonth'])}
        note={`Days are UTC. The last ${span} end now (today counts as a day) and are compared with the ${span} before, cut at the same time of day.`}
      />
    </div>
  );
}

/**
 * The hero's change against the previous window: ink tones on the light ink
 * tile (colour alone would fail contrast there), good/bad ink in dark.
 */
function HeroDelta({ value, caption }: { value: number; caption: string }) {
  const tone =
    value > 0 ? 'dark:text-good-ink' : value < 0 ? 'dark:text-bad-ink' : 'dark:text-muted-foreground';
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5 font-mono text-xs">
      <span className={cn('whitespace-nowrap text-background dark:font-medium', tone)}>
        {value > 0 ? '↑ +' : value < 0 ? '↓ −' : '→ '}
        {formatScoreValue(roundTo(Math.abs(value), 1) ?? 0)}
      </span>
      <span className="text-background/80 dark:text-muted-foreground">{caption}</span>
    </span>
  );
}

/** Names what a sparkline draws (the line itself is decorative). */
function Caption({ children }: { children: ReactNode }) {
  return <p className="mt-1.5 text-xs text-muted-foreground">{children}</p>;
}

/** Small tiles sit two per row on phones: a size down for their numerals. */
function Small({ children }: { children: ReactNode }) {
  return <span className="max-sm:text-[2.75rem]">{children}</span>;
}
