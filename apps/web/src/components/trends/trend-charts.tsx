'use client';

import { useState } from 'react';
import { CATEGORIES, CATEGORY_LABELS, formatPercentValue, RANGE_LABELS } from '@revo/shared';
import { repoPageHref } from '~/components/repo-page/repo-href';
import { CATEGORY_COLORS, SERIES_COLORS } from '~/components/revo/chart-theme';
import {
  BarSeriesChart,
  formatScoreValue,
  pointDate,
  TimeSeriesChart,
  type TimeSeries,
  type TimeSeriesPoint,
} from '~/components/revo/charts';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { formatInt, formatMoney } from '~/lib/format';
import type { BlockedReasonDto } from '~/types/status';
import type { TrendsDto } from '~/types/trends';
import { blockedDaysNote } from '~/components/overview/blocked-note';
import { useNarrow } from './use-narrow';

const plural = (n: number, one: string, many: string) => `${formatInt(n)} ${n === 1 ? one : many}`;
const countKey = (repoId: string) => `${repoId}:reviews`;

/** " No reviews on Dec 9–10. Reviews are blocked now: …" when a block concerns the repos shown, else "". */
const blockedSuffix = (blocked: BlockedReasonDto[] | undefined, data: TrendsDto) => {
  const note = blockedDaysNote(blocked, data.costByDay, data.repos);
  return note === null ? '' : ` ${note}`;
};

/** Each repo's mean over the window, weighted by its reviews per day (the window mean). */
export function repoMeans(data: TrendsDto): { id: string; name: string; mean: number | null }[] {
  return data.repos.map((r) => {
    let sum = 0;
    let n = 0;
    data.scoreByRepo.forEach((p, i) => {
      const avg = p[r.id];
      const count = data.scoreByRepoReviews[i]?.[r.id];
      if (typeof avg === 'number' && typeof count === 'number') {
        sum += avg * count;
        n += count;
      }
    });
    return { id: r.id, name: r.name, mean: n > 0 ? Math.round((sum / n) * 10) / 10 : null };
  });
}

/**
 * Average score per day, one line per repo (fixed colour slots in repo order),
 * the sample behind each point in the tooltip, legend items linking to the
 * repo page with the same window. Below 640 px one repo at a time, picked
 * with a select, instead of overlapping lines. While reviews are blocked, the
 * summary names the days at the end of the window that got none, and why.
 */
export function ScoreByRepoChart({ data, blocked }: { data: TrendsDto; blocked?: BlockedReasonDto[] }) {
  const narrow = useNarrow();
  const [picked, setPicked] = useState<string | null>(null);
  const span = RANGE_LABELS[data.range];
  const series: TimeSeries[] = data.repos.map((r, i) => ({
    key: r.id,
    label: r.name,
    color: SERIES_COLORS[i % SERIES_COLORS.length],
    countKey: countKey(r.id),
    href: repoPageHref(r.id, { range: data.range }),
  }));
  const points: TimeSeriesPoint[] = data.scoreByRepo.map((p, i) => {
    const counts = data.scoreByRepoReviews[i];
    const point: TimeSeriesPoint = { ...p };
    for (const r of data.repos) {
      const n = counts?.[r.id];
      point[countKey(r.id)] = typeof n === 'number' ? n : 0;
    }
    return point;
  });
  const means = repoMeans(data);
  const shownId = picked !== null && data.repos.some((r) => r.id === picked) ? picked : data.repos[0]?.id;
  const shown = narrow && series.length > 1 ? series.filter((s) => s.key === shownId) : series;
  const summary = `Average over ${span}: ${means
    .filter((m) => shown.some((s) => s.key === m.id))
    .map((m) => `${m.name} ${m.mean === null ? 'no reviews' : formatScoreValue(m.mean)}`)
    .join(', ')}. Faded dots: fewer than 3 reviews that day.${blockedSuffix(blocked, data)}`;

  return (
    <div className="space-y-4">
      {narrow && series.length > 1 ? (
        <Select value={shownId} onValueChange={setPicked}>
          <SelectTrigger
            size="sm"
            className="hit-area h-9 w-full rounded-full bg-card"
            aria-label="Repo shown"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {data.repos.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <TimeSeriesChart
        label={`Average score per day by repo · ${span}`}
        summary={summary}
        data={points}
        series={shown}
        yAxis="score"
        threshold={data.threshold}
        height={260}
        emptyText="no reviews"
      />
    </div>
  );
}

/**
 * Confirmed findings per category per bucket, stacked from 0; categories keep
 * their colour, and a category with no finding in the window is left out.
 */
export function FindingsByCategoryChart({ data }: { data: TrendsDto }) {
  const span = RANGE_LABELS[data.range];
  const totals = CATEGORIES.map((c) => ({
    c,
    n: data.findingsByCategory.reduce((sum, b) => sum + b[c], 0),
  })).filter((t) => t.n > 0);
  if (totals.length === 0) {
    return <p className="text-sm text-muted-foreground">No confirmed findings in these {span}.</p>;
  }
  const total = totals.reduce((s, t) => s + t.n, 0);
  return (
    <BarSeriesChart
      label={`Confirmed findings per ${data.bucket} by category · ${span}`}
      summary={`${plural(total, 'confirmed finding', 'confirmed findings')} over ${span}: ${[...totals]
        .sort((a, b) => b.n - a.n)
        .map((t) => `${formatInt(t.n)} ${CATEGORY_LABELS[t.c].toLowerCase()}`)
        .join(', ')}.`}
      data={data.findingsByCategory}
      bucket={data.bucket}
      bars={totals.map(({ c }) => ({
        key: c,
        label: CATEGORY_LABELS[c],
        color: CATEGORY_COLORS[c],
        stackId: 'findings',
      }))}
      labels
      integer
      height={240}
    />
  );
}

/** Share of votes marked useful per bucket, "3 useful of 4 votes" per point, small samples faded. */
export function PrecisionChart({ data }: { data: TrendsDto }) {
  const span = RANGE_LABELS[data.range];
  const { useful, wrong, precision } = data.totals;
  const points: TimeSeriesPoint[] = data.precision.map((p) => ({
    date: p.date,
    rate: p.rate,
    useful: p.useful,
    votes: p.useful + p.wrong,
  }));
  const votes = useful + wrong;
  const summary =
    votes === 0 || precision === null
      ? `No votes in these ${span}.`
      : `${formatInt(useful)} of ${plural(votes, 'vote', 'votes')} useful over ${span} (${formatPercentValue(precision)}%). Faded dots: fewer than 3 votes.`;
  return (
    <TimeSeriesChart
      label={`Precision per ${data.bucket} · ${span}`}
      summary={summary}
      data={points}
      bucket={data.bucket}
      series={[{ key: 'rate', label: 'Precision', countKey: 'votes' }]}
      countLabel={(n, point) => `${String(point.useful)} useful of ${plural(n, 'vote', 'votes')}`}
      yAxis="percent"
      height={240}
      emptyText="no votes"
    />
  );
}

/** Money spent per day from 0, the review runs of that day in the tooltip; blocked days named. */
export function CostChart({ data, blocked }: { data: TrendsDto; blocked?: BlockedReasonDto[] }) {
  const span = RANGE_LABELS[data.range];
  const { costUsd, costPerPrUsd } = data.totals;
  const top = data.costByDay.reduce<TrendsDto['costByDay'][number] | null>(
    (max, d) => (d.costUsd > 0 && (max === null || d.costUsd > max.costUsd) ? d : max),
    null,
  );
  const summary =
    top === null
      ? `Nothing spent in these ${span}.`
      : `${formatMoney(costUsd)} over ${span}${
          costPerPrUsd === null ? '' : `, ${formatMoney(costPerPrUsd)} per PR`
        }, most on ${pointDate(top.date, 'day')} (${formatMoney(top.costUsd)}).`;
  return (
    <BarSeriesChart
      label={`Money spent per day · ${span}`}
      summary={`${summary}${blockedSuffix(blocked, data)}`}
      data={data.costByDay}
      bars={[{ key: 'costUsd', label: 'Spent' }]}
      valueFormat={(v) => formatMoney(v)}
      countKey="reviews"
      countLabel={(n) => plural(n, 'review run', 'review runs')}
      height={240}
    />
  );
}
