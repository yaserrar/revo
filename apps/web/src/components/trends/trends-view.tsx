'use client';

import { ArrowRight, Chart } from 'iconsax-react';
import Link from 'next/link';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { INSIGHT_RANGES, METRICS, RANGE_LABELS, windowedLabel, type InsightRange } from '@revo/shared';
import { InstallCta } from '~/components/dashboard/install-cta';
import { Panel } from '~/components/dashboard/panel';
import { HowCounted, metricRows } from '~/components/overview/how-counted';
import { RangeToggle } from '~/components/overview/range-toggle';
import { repoPageHref } from '~/components/repo-page/repo-href';
import { formatScoreValue } from '~/components/revo/charts';
import { EmptyState } from '~/components/shared/empty-state';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { usePullRequestFilters } from '~/hooks/prs';
import { useAppStatus } from '~/hooks/status';
import { useTrends } from '~/hooks/trends';
import { formatInt, formatMoney, formatPercentValue } from '~/lib/format';
import { cn } from '~/lib/utils';
import { TRENDS_DEFAULT_RANGE } from '~/schemas/trends';
import type { TrendsDto } from '~/types/trends';
import { TopFiles } from './top-files';
import { CostChart, FindingsByCategoryChart, PrecisionChart, ScoreByRepoChart } from './trend-charts';
import { TrendsSkeleton } from './trends-skeleton';

const ALL = 'all';

const trendParsers = {
  range: parseAsStringLiteral(INSIGHT_RANGES).withDefault(TRENDS_DEFAULT_RANGE),
  repo: parseAsString,
};

const plural = (n: number, one: string, many: string) => `${formatInt(n)} ${n === 1 ? one : many}`;

/** Definitions of the two Trends numbers that are not in the glossary. */
const FINDINGS_ROW = {
  label: 'Findings',
  unit: 'confirmed',
  definition: 'Problems Revo raised and confirmed in finished reviews in the window (pass 2 kept them).',
};
const SPENT_ROW = {
  label: 'Spent',
  unit: 'USD',
  definition: 'Money spent on reviews in the window, counted on the day it was spent.',
};

function Figure({
  label,
  definition,
  value,
  note,
}: {
  label: string;
  definition: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="min-w-0 px-5 py-5 sm:px-6">
      <h3 className="text-[13px] leading-snug font-medium text-ink-soft lg:min-h-[2lh]" title={definition}>
        {label}
      </h3>
      <p className="display tabular mt-3 truncate text-[2.6rem] leading-none">{value}</p>
      {note ? <p className="mt-2 text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

export function TrendsView({ installUrl }: { installUrl: string | null }) {
  const [{ range, repo }, setParams] = useQueryStates(trendParsers, { history: 'replace' });
  const filters = usePullRequestFilters();
  const trends = useTrends({ range, repo: repo ?? undefined });
  const data = trends.data;

  const toolbar = (
    <div className="flex flex-wrap items-center gap-3">
      <RangeToggle value={range} onChange={(r) => void setParams({ range: r })} />
      <Select value={repo ?? ALL} onValueChange={(v) => void setParams({ repo: v === ALL ? null : v })}>
        <SelectTrigger size="sm" className="hit-area h-8 min-w-44 rounded-full bg-card" aria-label="Repo">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All repos</SelectItem>
          {(filters.data?.repos ?? []).map((r) => (
            <SelectItem key={r.id} value={r.id}>
              {r.fullName}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {repo && data?.repos.length === 1 && data.repos[0]!.id === repo ? (
        <Button asChild variant="ghost" size="sm">
          <Link href={repoPageHref(repo, { range })}>
            Open the {data.repos[0]!.name} page
            <ArrowRight className="size-4" />
          </Link>
        </Button>
      ) : null}
    </div>
  );

  if (trends.isPending)
    return (
      <div className="space-y-4">
        {toolbar}
        <TrendsSkeleton />
      </div>
    );
  if (trends.isError)
    return (
      <div className="space-y-4">
        {toolbar}
        <ErrorState error={trends.error} onRetry={() => void trends.refetch()} />
      </div>
    );
  if (!data) return null;
  // No repo to show yet: the install step, without empty KPIs and a repo picker with nothing in it.
  if (data.repos.length === 0) return <InstallCta installUrl={installUrl} />;

  return (
    <div
      className={cn('space-y-4 transition-opacity', trends.isPlaceholderData && 'opacity-70')}
      aria-busy={trends.isPlaceholderData}
    >
      {toolbar}
      <TrendsBody data={data} />
    </div>
  );
}

function TrendsBody({ data }: { data: TrendsDto }) {
  const blocked = useAppStatus().data?.blocked;
  const t = data.totals;
  const r: InsightRange = data.range;
  const span = RANGE_LABELS[r];
  const votes = t.useful + t.wrong;

  return (
    <>
      <section
        aria-label={`Totals over ${span}`}
        className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-border bg-border shadow-card sm:grid-cols-3 lg:grid-cols-6 *:bg-card"
      >
        <Figure
          label={windowedLabel('avgScore', r)}
          definition={METRICS.avgScore.definition}
          value={t.avgScore === null ? '—' : formatScoreValue(t.avgScore)}
          note={METRICS.avgScore.unit}
        />
        <Figure
          label={windowedLabel('prsReviewed', r)}
          definition={METRICS.prsReviewed.definition}
          value={formatInt(t.prsReviewed)}
          note={plural(t.reviewRuns, 'review run', 'review runs')}
        />
        <Figure
          label={`${FINDINGS_ROW.label} · ${span}`}
          definition={FINDINGS_ROW.definition}
          value={formatInt(t.findings)}
          note={FINDINGS_ROW.unit}
        />
        <Figure
          label={windowedLabel('precision', r)}
          definition={METRICS.precision.definition}
          value={t.precision === null ? '—' : `${formatPercentValue(t.precision)}%`}
          note={
            votes === 0
              ? 'no votes yet'
              : `voted useful · ${formatInt(t.useful)} of ${plural(votes, 'vote', 'votes')}`
          }
        />
        <Figure
          label={`${SPENT_ROW.label} · ${span}`}
          definition={SPENT_ROW.definition}
          value={formatMoney(t.costUsd)}
          note="all review runs"
        />
        <Figure
          label={windowedLabel('costPerPr', r)}
          definition={METRICS.costPerPr.definition}
          value={t.costPerPrUsd === null ? '—' : formatMoney(t.costPerPrUsd)}
          note="spent ÷ PRs reviewed"
        />
      </section>

      {t.reviewRuns === 0 ? (
        <EmptyState
          icon={Chart}
          title="Nothing reviewed in this period"
          description="Pick a longer period, another repo, or wait for the next pull request."
        />
      ) : (
        <>
          <Panel
            eyebrow={`Average score per day · ${span}`}
            title="Score by repo"
            labelledBy="trends-score-title"
          >
            <ScoreByRepoChart data={data} blocked={blocked} />
          </Panel>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <Panel
              eyebrow={`Confirmed findings · per ${data.bucket}`}
              title="What Revo catches"
              labelledBy="trends-categories-title"
            >
              <FindingsByCategoryChart data={data} />
            </Panel>
            <Panel
              eyebrow={`Votes marked useful · per ${data.bucket}`}
              title="Precision"
              labelledBy="trends-precision-title"
            >
              <PrecisionChart data={data} />
            </Panel>
          </div>

          <Panel
            eyebrow={`Spent per day · ${span}`}
            title={t.costPerPrUsd === null ? 'Cost' : `${formatMoney(t.costPerPrUsd)} per PR`}
            labelledBy="trends-cost-title"
          >
            <CostChart data={data} blocked={blocked} />
          </Panel>
          <Panel
            eyebrow="Confirmed findings · top 10"
            title="Most flagged files"
            labelledBy="trends-files-title"
          >
            {data.topFiles.length > 0 ? (
              <TopFiles files={data.topFiles} range={r} />
            ) : (
              <p className="text-sm text-muted-foreground">No confirmed findings in this period.</p>
            )}
          </Panel>
        </>
      )}

      <HowCounted
        rows={[
          ...metricRows(['avgScore', 'prsReviewed', 'reviewRuns', 'precision', 'costPerPr']),
          FINDINGS_ROW,
          SPENT_ROW,
        ]}
        note={`Days are UTC. The last ${span} end now (today counts as a day). Charts with weekly buckets use ISO weeks starting on Monday; the first week may start before the window.`}
      />
    </>
  );
}
