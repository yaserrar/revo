'use client';

import {
  Bar,
  BarChart,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useState } from 'react';
import { cn } from '~/lib/utils';
import { ChartTooltip } from '../chart-theme';
import { ChartFrame, type ChartTable } from './chart-frame';
import { barDate, pointDate, type ChartBucket } from './dates';
import { isLabelled, labelStep } from './ticks';
import { formatScoreValue } from './values';

export type ScoreBucket = { date: string; avgScore: number | null; reviews: number };

/** Classes per surface: `raised` is the emphasis tile (ink in light, a raised card in dark). */
const SURFACE = {
  raised: {
    bar: 'fill-background dark:fill-chart-1',
    value: 'fill-background dark:fill-foreground',
    tick: 'fill-background/75 dark:fill-muted-foreground',
    stub: 'stroke-background/45 dark:stroke-muted-foreground',
    threshold: 'text-background/80 dark:text-bad-ink',
    summary: 'text-background/80 dark:text-ink-soft',
  },
  card: {
    bar: 'fill-chart-1',
    value: 'fill-foreground',
    tick: 'fill-muted-foreground',
    stub: 'stroke-muted-foreground',
    threshold: 'text-bad-ink',
    summary: undefined,
  },
} as const;

const reviewsText = (n: number) => `${n} ${n === 1 ? 'review' : 'reviews'}`;

/** Bar margins left and right (px), so the plot width is the frame's width minus these. */
const MARGIN_X = 4;
/** Room an x label needs (`Fri 5`, `Nov 24` at 12 px) and a value above a bar (`93.2` at 13 px). */
const TICK_SLOT = { day: 40, week: 48 } as const;
const VALUE_SLOT = 34;

/**
 * "Average 84 over 30 days, lowest 61 the week of Nov 17, 41 reviews": weighted
 * by reviews, so it is the window's mean. `span` names the window ("30 days");
 * without it the summary counts the buckets ("7 days", "5 weeks").
 */
export function scoreBarsSummary(
  buckets: readonly ScoreBucket[],
  bucket: ChartBucket,
  span = `${buckets.length} ${bucket === 'day' ? 'days' : 'weeks'}`,
): string {
  const scored = buckets.filter((b): b is ScoreBucket & { avgScore: number } => b.avgScore !== null);
  const reviews = scored.reduce((n, b) => n + b.reviews, 0);
  if (scored.length === 0 || reviews === 0) return `No reviews in these ${span}.`;
  const mean = scored.reduce((sum, b) => sum + b.avgScore * b.reviews, 0) / reviews;
  const lowest = scored.reduce((low, b) => (b.avgScore < low.avgScore ? b : low));
  return `Average ${formatScoreValue(Math.round(mean * 10) / 10)} over ${span}, lowest ${formatScoreValue(
    lowest.avgScore,
  )} on ${pointDate(lowest.date, bucket).replace('Week of ', 'the week of ')}, ${reviewsText(reviews)}.`;
}

/**
 * The overview hero bars (spec F3): bars from 0 to 100 so heights compare
 * honestly, the value above each bar, a dashed "Fails below N" line, bars under
 * the threshold in `bad`, a dashed stub and "—" for buckets with no review.
 * When bars are too narrow for every label (14 weeks on a phone), every n-th
 * bar keeps its date and value, counted back from the newest; the tooltip, the
 * keyboard and the hidden table still give every value.
 */
export function ScoreBars({
  buckets,
  threshold,
  bucket,
  surface,
  height = 200,
  label = bucket === 'day' ? 'Average score per day' : 'Average score per week',
  span,
  className,
}: {
  buckets: ScoreBucket[];
  threshold: number | null;
  bucket: ChartBucket;
  surface: 'raised' | 'card';
  height?: number;
  label?: string;
  /** The window in words ("30 days") for the summary; defaults to the bucket count. */
  span?: string;
  className?: string;
}) {
  const c = SURFACE[surface];
  const [plotWidth, setPlotWidth] = useState(0);
  const count = buckets.length;
  const tickStep = labelStep(plotWidth, count, TICK_SLOT[bucket]);
  const valueStep = labelStep(plotWidth, count, VALUE_SLOT) === 1 ? 1 : tickStep;
  const rows = buckets.map((b) => ({ ...b, value: b.avgScore ?? 0 }));
  const table: ChartTable = {
    caption: label,
    columns: [
      { key: 'date', label: bucket === 'day' ? 'Day' : 'Week' },
      { key: 'score', label: 'Average score' },
      { key: 'reviews', label: 'Reviews' },
    ],
    rows: buckets.map((b) => ({
      date: pointDate(b.date, bucket),
      score: b.avgScore === null ? 'no reviews' : formatScoreValue(b.avgScore),
      reviews: b.avgScore === null ? '' : reviewsText(b.reviews),
    })),
  };

  return (
    <ChartFrame
      label={label}
      summary={scoreBarsSummary(buckets, bucket, span)}
      table={table}
      height={height}
      className={className}
      summaryClassName={c.summary}
      legend={
        threshold !== null ? (
          // The line's label sits under the bars so it never covers a value.
          <p className={cn('flex items-center gap-2 text-xs', c.threshold)}>
            <span className="w-4 border-t-2 border-dashed border-bad" aria-hidden="true" />
            Fails below {threshold}
          </p>
        ) : undefined
      }
    >
      {(activeIndex) => (
        <ResponsiveContainer
          width="100%"
          height="100%"
          onResize={(width) => setPlotWidth(Math.max(0, width - 2 * MARGIN_X))}
        >
          <BarChart
            data={rows}
            margin={{ top: 24, right: MARGIN_X, bottom: 0, left: MARGIN_X }}
            barCategoryGap="22%"
            accessibilityLayer={false}
          >
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              interval={0}
              tickMargin={8}
              tick={({
                x,
                y,
                index,
                payload,
              }: {
                x?: number | string;
                y?: number | string;
                index?: number;
                payload?: { value?: unknown };
              }) => (
                <text
                  x={Number(x)}
                  y={Number(y)}
                  dy={10}
                  textAnchor="middle"
                  fontSize={12}
                  className={c.tick}
                >
                  {isLabelled(index ?? 0, count, tickStep)
                    ? barDate(String(payload?.value ?? ''), bucket)
                    : ''}
                </text>
              )}
            />
            <YAxis hide domain={[0, 100]} />
            {threshold !== null ? (
              <ReferenceLine y={threshold} stroke="var(--bad)" strokeDasharray="4 4" strokeOpacity={0.8} />
            ) : null}
            <Tooltip
              cursor={false}
              isAnimationActive={false}
              active={activeIndex === null ? undefined : true}
              defaultIndex={activeIndex ?? undefined}
              content={
                <ChartTooltip
                  formatLabel={(l) => pointDate(String(l), bucket)}
                  formatValue={(_v, _name, _key, point) =>
                    typeof point.avgScore === 'number' ? formatScoreValue(point.avgScore) : '—'
                  }
                  formatDetail={(_key, point) =>
                    typeof point.avgScore === 'number' && typeof point.reviews === 'number'
                      ? reviewsText(point.reviews)
                      : 'No reviews'
                  }
                />
              }
            />
            <Bar
              dataKey="value"
              name="Average score"
              fill="var(--chart-1)"
              isAnimationActive={false}
              shape={(props: { x?: number; y?: number; width?: number; height?: number; index?: number }) => {
                const x = props.x ?? 0;
                const y = props.y ?? 0;
                const width = props.width ?? 0;
                const h = props.height ?? 0;
                const b = buckets[props.index ?? 0];
                if (!b || b.avgScore === null) {
                  return (
                    <line
                      x1={x}
                      x2={x + width}
                      y1={y + h}
                      y2={y + h}
                      strokeWidth={1.5}
                      strokeDasharray="3 3"
                      className={c.stub}
                    />
                  );
                }
                const below = threshold !== null && b.avgScore < threshold;
                return (
                  <rect
                    x={x}
                    y={y}
                    width={width}
                    height={Math.max(h, 1)}
                    rx={3}
                    className={cn(below ? 'fill-bad' : c.bar, activeIndex === props.index && 'opacity-85')}
                  />
                );
              }}
            >
              <LabelList
                dataKey="value"
                content={(props: {
                  x?: number | string;
                  y?: number | string;
                  width?: number | string;
                  index?: number;
                }) => {
                  const index = props.index ?? 0;
                  const b = buckets[index];
                  if (!isLabelled(index, count, valueStep)) return null;
                  return (
                    <text
                      x={Number(props.x ?? 0) + Number(props.width ?? 0) / 2}
                      y={Number(props.y ?? 0) - 7}
                      textAnchor="middle"
                      fontSize={13}
                      className={cn('tabular', c.value)}
                    >
                      {b && b.avgScore !== null ? formatScoreValue(b.avgScore) : '—'}
                    </text>
                  );
                }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </ChartFrame>
  );
}
