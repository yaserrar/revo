'use client';

import type { ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartLegend } from '~/components/dashboard/chart-legend';
import { CHART_COLORS, chartAxis, chartGrid, ChartTooltip, chartYAxis, SERIES_COLORS } from '../chart-theme';
import { ChartFrame, type ChartTable } from './chart-frame';
import { pointDate, tickDate, type ChartBucket } from './dates';
import { niceTicks } from './ticks';
import { pointValue } from './values';

export type BarPoint = { [key: string]: string | number | null };

export type BarSeries = {
  key: string;
  label: string;
  /** Defaults to the accent for one series, the categorical slots for several. */
  color?: string;
  /** Bars with the same stack id pile up. */
  stackId?: string;
  href?: string;
};

const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const totalKey = (stack: string) => `__total:${stack}`;
const capKey = (stack: string) => `__cap:${stack}`;

/**
 * Bars that always start at 0 (spec F1): the axis runs from 0 to a nice
 * maximum, optional value labels on top (stack totals for stacked bars), a 1 px
 * stub for a zero value, no animation, one tab stop with keyboard reading.
 * Each stack ends in a zero-value cap bar drawn 1 px high: it carries the
 * stack total label whichever series are empty (no label for an empty stack),
 * and is the visible stub when the whole stack is 0.
 */
export function BarSeriesChart({
  label,
  summary,
  data,
  bars,
  xKey = 'date',
  bucket = 'day',
  xFormat,
  valueFormat = (v) => plain.format(v),
  countKey,
  countLabel = (n) => `${n} ${n === 1 ? 'review' : 'reviews'}`,
  labels = false,
  threshold = null,
  integer = false,
  height = 240,
  className,
}: {
  label: string;
  summary: ReactNode;
  data: BarPoint[];
  bars: BarSeries[];
  /** Category key of each point; dates ("YYYY-MM-DD") by default. */
  xKey?: string;
  bucket?: ChartBucket;
  /** Category text: `tick` under the bar, `long` in the tooltip and table. Defaults to dates. */
  xFormat?: (value: string, style: 'tick' | 'long') => string;
  valueFormat?: (value: number, barKey: string) => string;
  /** Sample size of each point, shown under the tooltip. */
  countKey?: string;
  countLabel?: (count: number) => string;
  /** Value labels on top of the bars. */
  labels?: boolean;
  /** A dashed reference line, e.g. a budget. */
  threshold?: { value: number; label: string } | null;
  /** Whole-number axis ticks (counts). */
  integer?: boolean;
  height?: number;
  className?: string;
}) {
  const xText =
    xFormat ??
    ((v: string, style: 'tick' | 'long') => (style === 'tick' ? tickDate(v) : pointDate(v, bucket)));
  const colored = bars.map((b, i) => ({
    ...b,
    color: b.color ?? (bars.length === 1 ? CHART_COLORS.accent : SERIES_COLORS[i % SERIES_COLORS.length]!),
  }));
  const stacks = [...new Set(bars.flatMap((b) => (b.stackId ? [b.stackId] : [])))];
  const rows = data.map((p) => ({
    ...p,
    ...Object.fromEntries(
      stacks.flatMap((s) => [
        [
          totalKey(s),
          bars.filter((b) => b.stackId === s).reduce((sum, b) => sum + (pointValue(p, b.key) ?? 0), 0),
        ],
        [capKey(s), 0],
      ]),
    ),
  }));
  const heights = rows.flatMap((r) => [
    ...stacks.map((s) => pointValue(r, totalKey(s)) ?? 0),
    ...bars.filter((b) => !b.stackId).map((b) => pointValue(r, b.key) ?? 0),
  ]);
  const ticks = niceTicks(0, Math.max(0, threshold?.value ?? 0, ...heights), 5, { integer });
  const top = ticks.at(-1) ?? 1;
  const lastOfStack = new Set(stacks.map((s) => bars.filter((b) => b.stackId === s).at(-1)!.key));

  const table: ChartTable = {
    caption: label,
    columns: [
      { key: '__x', label: xKey === 'date' ? (bucket === 'day' ? 'Day' : 'Week') : 'Category' },
      ...bars.map((b) => ({ key: b.key, label: b.label, named: bars.length > 1 })),
      ...(countKey ? [{ key: '__count', label: 'Sample' }] : []),
    ],
    rows: rows.map((r) => {
      const n = countKey ? pointValue(r, countKey) : null;
      return {
        __x: xText(String(r[xKey] ?? ''), 'long'),
        ...Object.fromEntries(bars.map((b) => [b.key, valueFormat(pointValue(r, b.key) ?? 0, b.key)])),
        ...(countKey ? { __count: n === null ? '' : countLabel(n) } : {}),
      };
    }),
  };

  const legend =
    bars.length > 1 ? (
      <ChartLegend
        items={colored.map((b) => ({ key: b.key, label: b.label, color: b.color, href: b.href }))}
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
          <BarChart
            data={rows}
            margin={{ top: labels ? 22 : 8, right: 20, bottom: 0, left: 0 }}
            barCategoryGap="28%"
            accessibilityLayer={false}
          >
            <CartesianGrid {...chartGrid} />
            <XAxis
              dataKey={xKey}
              {...chartAxis}
              interval="preserveStartEnd"
              tickFormatter={(v: string) => xText(String(v), 'tick')}
            />
            <YAxis
              {...chartYAxis}
              width={44}
              domain={[0, top]}
              ticks={ticks}
              tickFormatter={(v: number) => valueFormat(v, bars[0]?.key ?? '')}
            />
            {threshold ? (
              <ReferenceLine
                y={threshold.value}
                stroke="var(--bad)"
                strokeDasharray="4 4"
                strokeOpacity={0.7}
                label={{
                  value: threshold.label,
                  position: 'insideTopLeft',
                  offset: 6,
                  fill: 'var(--bad-ink)',
                  fontSize: 12,
                  fontFamily: 'var(--font-sans)',
                }}
              />
            ) : null}
            <Tooltip
              cursor={{ fill: 'var(--muted)', opacity: 0.6 }}
              isAnimationActive={false}
              active={activeIndex === null ? undefined : true}
              defaultIndex={activeIndex ?? undefined}
              content={
                <ChartTooltip
                  formatLabel={(l) => xText(String(l), 'long')}
                  formatValue={(v, _name, key) => valueFormat(v, key)}
                  footer={
                    countKey
                      ? (point) => {
                          const n = pointValue(point, countKey);
                          return n === null ? null : countLabel(n);
                        }
                      : undefined
                  }
                />
              }
            />
            {colored.map((b) => {
              const topOfStack = !b.stackId || lastOfStack.has(b.key);
              const valueLabels = labels && !b.stackId;
              return (
                <Bar
                  key={b.key}
                  dataKey={b.key}
                  name={b.label}
                  stackId={b.stackId}
                  fill={b.color}
                  stroke={b.stackId ? 'var(--card)' : undefined}
                  strokeWidth={b.stackId ? 2 : 0}
                  radius={topOfStack ? [4, 4, 0, 0] : 0}
                  minPointSize={b.stackId ? 0 : (value) => (value === 0 ? 1 : 0)}
                  isAnimationActive={false}
                >
                  {valueLabels ? (
                    <LabelList
                      dataKey={b.key}
                      position="top"
                      offset={6}
                      formatter={(v: unknown) => (typeof v === 'number' ? valueFormat(v, b.key) : '')}
                      className="tabular"
                      fill="var(--ink-soft)"
                      fontSize={12}
                      fontFamily="var(--font-mono)"
                    />
                  ) : null}
                </Bar>
              );
            })}
            {stacks.map((s) => {
              const firstKey = bars.find((b) => b.stackId === s)!.key;
              return (
                <Bar
                  key={capKey(s)}
                  dataKey={capKey(s)}
                  stackId={s}
                  minPointSize={1}
                  tooltipType="none"
                  legendType="none"
                  isAnimationActive={false}
                >
                  {rows.map((r, i) => (
                    <Cell
                      key={i}
                      fill={pointValue(r, totalKey(s)) === 0 ? 'var(--chart-neutral)' : 'transparent'}
                    />
                  ))}
                  {labels ? (
                    <LabelList
                      dataKey={totalKey(s)}
                      position="top"
                      offset={6}
                      formatter={(v: unknown) =>
                        typeof v === 'number' && v !== 0 ? valueFormat(v, firstKey) : ''
                      }
                      className="tabular"
                      fill="var(--ink-soft)"
                      fontSize={12}
                      fontFamily="var(--font-mono)"
                    />
                  ) : null}
                </Bar>
              );
            })}
          </BarChart>
        </ResponsiveContainer>
      )}
    </ChartFrame>
  );
}
