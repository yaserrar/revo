'use client';

import type { ReactNode } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatPercentValue } from '@revo/shared';
import { ChartLegend } from '~/components/dashboard/chart-legend';
import {
  CHART_COLORS,
  chartAxis,
  chartCursor,
  chartGrid,
  ChartTooltip,
  chartYAxis,
  failLine,
  SERIES_COLORS,
} from '../chart-theme';
import { ChartFrame, type ChartTable } from './chart-frame';
import { pointDate, tickDate, type ChartBucket } from './dates';
import { niceTicks, scoreAxis } from './ticks';
import { formatScoreValue, pointValue } from './values';

/** One bucket: its "YYYY-MM-DD" key plus a value (or null = no data) per series and count key. */
export type TimeSeriesPoint = { date: string; [key: string]: string | number | null };

export type TimeSeries = {
  key: string;
  label: string;
  /** Defaults to the accent for one series, the categorical slots for several. */
  color?: string;
  /** Key of the sample size of each point (reviews, votes): shown in the tooltip, fades small samples. */
  countKey?: string;
  /** Makes the legend item a link (e.g. the repo page). */
  href?: string;
};

/** 'score': floor..100 with the threshold line; 'percent': ratios 0..1; 'zero': 0..nice max. */
export type TimeSeriesAxis = 'score' | 'percent' | 'zero';

const reviewCount = (n: number) => `${n} ${n === 1 ? 'review' : 'reviews'}`;
const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

const DEFAULT_FORMAT: Record<TimeSeriesAxis, (v: number) => string> = {
  score: formatScoreValue,
  percent: (v) => `${formatPercentValue(v)}%`,
  zero: (v) => plain.format(v),
};

/**
 * Line chart over time buckets (spec F1): straight segments, never joined
 * across a bucket without data (`null`), a dot on every point (faded when its
 * sample is under `lowCount`; a point with no neighbour stays full size, hollow
 * when its sample is low), no animation. One tab stop with keyboard
 * reading through `ChartFrame`; a legend (links when `href` is set) from two
 * series. `area` (one series) fills under the line.
 */
export function TimeSeriesChart({
  label,
  summary,
  data,
  series,
  yAxis,
  bucket = 'day',
  valueFormat,
  countLabel = reviewCount,
  lowCount = 3,
  threshold = null,
  area = false,
  height = 240,
  emptyText = 'No data',
  className,
}: {
  /** Names the chart for assistive tech ("Average score per day"). */
  label: string;
  /** One visible sentence under the chart ("Average 84 over 30 days, lowest 61 on Nov 17, 41 reviews"). */
  summary: ReactNode;
  data: TimeSeriesPoint[];
  series: TimeSeries[];
  yAxis: TimeSeriesAxis;
  bucket?: ChartBucket;
  valueFormat?: (value: number, seriesKey: string) => string;
  /** Text for a sample size: "3 reviews", "3 useful of 4 votes" (the point is given for extra fields). */
  countLabel?: (count: number, point: TimeSeriesPoint, seriesKey: string) => string;
  lowCount?: number;
  /** Score charts: the dashed "Fails below N" line. */
  threshold?: number | null;
  area?: boolean;
  height?: number;
  /** Table and live text for a bucket with no value. */
  emptyText?: string;
  className?: string;
}) {
  const format = valueFormat ?? ((v: number) => DEFAULT_FORMAT[yAxis](v));
  const colored = series.map((s, i) => ({
    ...s,
    color: s.color ?? (series.length === 1 ? CHART_COLORS.accent : SERIES_COLORS[i % SERIES_COLORS.length]!),
  }));
  const values = data.flatMap((p) => series.map((s) => pointValue(p, s.key)));
  // The domain always covers the data (a floor under the lowest score, ratios 0–1, a nice
  // maximum), so the plot needs no clip path and dots on its edges stay whole.
  const axis =
    yAxis === 'score'
      ? scoreAxis(values, threshold)
      : yAxis === 'percent'
        ? { domain: [0, 1] as [number, number], ticks: [0, 0.25, 0.5, 0.75, 1] }
        : (() => {
            const ticks = niceTicks(0, Math.max(0, ...values.filter((v): v is number => v !== null)));
            return { domain: [0, ticks.at(-1) ?? 1] as [number, number], ticks };
          })();
  const tickFormat = yAxis === 'percent' ? DEFAULT_FORMAT.percent : (v: number) => plain.format(v);

  const cell = (point: TimeSeriesPoint, s: TimeSeries) => {
    const v = pointValue(point, s.key);
    if (v === null) return emptyText;
    const n = s.countKey ? pointValue(point, s.countKey) : null;
    return n === null ? format(v, s.key) : `${format(v, s.key)} · ${countLabel(n, point, s.key)}`;
  };
  const table: ChartTable = {
    caption: label,
    columns: [
      { key: 'date', label: bucket === 'day' ? 'Day' : 'Week' },
      ...series.map((s) => ({ key: s.key, label: s.label, named: series.length > 1 })),
    ],
    rows: data.map((p) => ({
      date: pointDate(p.date, bucket),
      ...Object.fromEntries(series.map((s) => [s.key, cell(p, s)])),
    })),
  };

  const legend =
    series.length > 1 ? (
      <ChartLegend
        items={colored.map((s) => ({ key: s.key, label: s.label, color: s.color, href: s.href }))}
      />
    ) : undefined;

  return (
    <ChartFrame
      label={label}
      summary={summary}
      table={table}
      height={height}
      legend={legend}
      className={className}
    >
      {(activeIndex) => (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 20, bottom: 0, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid {...chartGrid} />
            <XAxis dataKey="date" {...chartAxis} tickFormatter={tickDate} interval="preserveStartEnd" />
            <YAxis
              {...chartYAxis}
              width={yAxis === 'score' ? 36 : 44}
              domain={axis.domain}
              ticks={axis.ticks}
              tickFormatter={tickFormat}
            />
            {yAxis === 'score' && threshold !== null ? <ReferenceLine {...failLine(threshold)} /> : null}
            <Tooltip
              cursor={chartCursor}
              isAnimationActive={false}
              active={activeIndex === null ? undefined : true}
              defaultIndex={activeIndex ?? undefined}
              content={
                <ChartTooltip
                  formatLabel={(l) => pointDate(String(l), bucket)}
                  formatValue={(v, _name, key) => format(v, key)}
                  formatDetail={(key, point) => {
                    const s = series.find((x) => x.key === key);
                    const n = s?.countKey ? pointValue(point, s.countKey) : null;
                    return n === null ? null : countLabel(n, point as TimeSeriesPoint, key);
                  }}
                />
              }
            />
            {area && colored.length === 1 ? (
              <Area
                dataKey={colored[0]!.key}
                type="linear"
                stroke="none"
                fill={colored[0]!.color}
                fillOpacity={0.08}
                connectNulls={false}
                isAnimationActive={false}
                activeDot={false}
                tooltipType="none"
                legendType="none"
              />
            ) : null}
            {colored.map((s) => (
              <Line
                key={s.key}
                dataKey={s.key}
                name={s.label}
                type="linear"
                stroke={s.color}
                strokeWidth={2}
                connectNulls={false}
                isAnimationActive={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)', fill: s.color }}
                dot={(props: { cx?: number; cy?: number; index?: number; payload?: TimeSeriesPoint }) => {
                  const { cx, cy, index, payload } = props;
                  const key = `${s.key}-${index ?? 0}`;
                  if (
                    cx === undefined ||
                    cy === undefined ||
                    !payload ||
                    pointValue(payload, s.key) === null
                  ) {
                    return <g key={key} />;
                  }
                  const n = s.countKey ? pointValue(payload, s.countKey) : null;
                  const low = n !== null && n < lowCount;
                  const i = index ?? 0;
                  const lone =
                    (data[i - 1] === undefined || pointValue(data[i - 1]!, s.key) === null) &&
                    (data[i + 1] === undefined || pointValue(data[i + 1]!, s.key) === null);
                  // A point with no line on either side must stay visible: a low sample is a hollow ring.
                  if (lone) {
                    return (
                      <circle
                        key={key}
                        cx={cx}
                        cy={cy}
                        r={3.5}
                        fill={low ? 'var(--card)' : s.color}
                        stroke={s.color}
                        strokeWidth={low ? 1.75 : 0}
                      />
                    );
                  }
                  return (
                    <circle
                      key={key}
                      cx={cx}
                      cy={cy}
                      r={low ? 2 : 3}
                      fill={s.color}
                      fillOpacity={low ? 0.45 : 1}
                    />
                  );
                }}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      )}
    </ChartFrame>
  );
}
