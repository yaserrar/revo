'use client';

import { useState } from 'react';
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatPercentValue, RANGE_LABELS, type InsightRange } from '@revo/shared';
import {
  chartAxis,
  chartCursor,
  chartGrid,
  ChartTooltip,
  chartYAxis,
  CHART_COLORS,
} from '~/components/revo/chart-theme';
import { ChartFrame, pointDate, tickDate, type ChartTable } from '~/components/revo/charts';
import type { PrecisionPointDto } from '~/types/repo-insights';
import { plural } from './insight-text';

const percent = (v: number) => `${formatPercentValue(v)}%`;
/** Points under this many votes are drawn faded (a small sample). */
const LOW_VOTES = 3;
/** Left (y axis) and right margins of the plot, in px. */
const Y_AXIS_WIDTH = 44;
const RIGHT_MARGIN = 20;
/** Closest two marker labels ("2 rules") may sit, centre to centre, in px. */
const LABEL_GAP = 48;

/**
 * The marker days that get a "2 rules" label at this plot width: from the
 * oldest, a label only when it clears the last labelled one (on a phone, rules
 * a few days apart would print over each other). Unlabelled markers keep their
 * line; the tooltip and the table still give the count.
 */
export function labelledMarkers(days: readonly string[], markers: readonly string[], plotWidth: number) {
  const step = days.length > 0 ? plotWidth / days.length : 0;
  const labelled = new Set<string>();
  let last = -Infinity;
  for (const day of [...markers].sort()) {
    const x = days.indexOf(day) * step;
    if (x - last >= LABEL_GAP) {
      labelled.add(day);
      last = x;
    }
  }
  return labelled;
}

/**
 * Precision over time (spec 4.6): the rolling precision of each snapshot day
 * (gaps on days without one, never joined), a dashed marker on each day rules
 * were created ("2 rules"). Built on `ChartFrame` like the shared charts: one
 * tab stop, arrow keys read the points, a hidden table holds the data.
 */
export function PrecisionChart({
  series,
  ruleEvents,
  range,
  summary,
}: {
  series: PrecisionPointDto[];
  ruleEvents: { day: string; count: number }[];
  range: InsightRange;
  summary: string;
}) {
  const [width, setWidth] = useState(0);
  const rules = new Map(ruleEvents.map((e) => [e.day, e.count]));
  const data = series.map((p) => ({ date: p.day, rate: p.rate, votes: p.votes }));
  const days = data.map((p) => p.date);
  const markers = ruleEvents.filter((e) => days.includes(e.day));
  const labelled = labelledMarkers(
    days,
    markers.map((e) => e.day),
    Math.max(0, width - Y_AXIS_WIDTH - RIGHT_MARGIN),
  );
  const label = `Precision, rolling ${RANGE_LABELS[range]}`;
  const table: ChartTable = {
    caption: label,
    columns: [
      { key: 'date', label: 'Day' },
      { key: 'rate', label: 'Precision', named: true },
      { key: 'rules', label: 'Rules created', named: true },
    ],
    rows: data.map((p) => ({
      date: pointDate(p.date, 'day'),
      rate: p.rate === null ? 'No snapshot' : `${percent(p.rate)} · ${plural(p.votes, 'vote', 'votes')}`,
      rules: rules.has(p.date) ? String(rules.get(p.date)) : '',
    })),
  };

  return (
    <ChartFrame label={label} summary={summary} table={table} height={240}>
      {(activeIndex) => (
        <ResponsiveContainer width="100%" height="100%" onResize={(w) => setWidth(w)}>
          <ComposedChart
            data={data}
            margin={{ top: 22, right: RIGHT_MARGIN, bottom: 0, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid {...chartGrid} />
            <XAxis dataKey="date" {...chartAxis} tickFormatter={tickDate} interval="preserveStartEnd" />
            <YAxis
              {...chartYAxis}
              width={Y_AXIS_WIDTH}
              domain={[0, 1]}
              ticks={[0, 0.25, 0.5, 0.75, 1]}
              tickFormatter={percent}
            />
            {markers.map((e) => (
              <ReferenceLine
                key={e.day}
                x={e.day}
                stroke="var(--muted-foreground)"
                strokeDasharray="3 4"
                label={
                  labelled.has(e.day)
                    ? {
                        value: plural(e.count, 'rule', 'rules'),
                        position: 'top',
                        fill: 'var(--ink-soft)',
                        fontSize: 11,
                        fontFamily: 'var(--font-sans)',
                      }
                    : undefined
                }
              />
            ))}
            <Tooltip
              cursor={chartCursor}
              isAnimationActive={false}
              active={activeIndex === null ? undefined : true}
              defaultIndex={activeIndex ?? undefined}
              content={
                <ChartTooltip
                  formatLabel={(l) => pointDate(String(l), 'day')}
                  formatValue={(v) => percent(v)}
                  formatDetail={(_key, point) => {
                    const votes = Number(point.votes ?? 0);
                    const created = rules.get(String(point.date));
                    return [
                      plural(votes, 'vote', 'votes'),
                      created ? `${plural(created, 'rule', 'rules')} created` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ');
                  }}
                />
              }
            />
            <Line
              dataKey="rate"
              name="Precision"
              type="linear"
              stroke={CHART_COLORS.accent}
              strokeWidth={2}
              connectNulls={false}
              isAnimationActive={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)', fill: CHART_COLORS.accent }}
              dot={(props: {
                cx?: number;
                cy?: number;
                index?: number;
                payload?: { rate: number | null; votes: number };
              }) => {
                const { cx, cy, index, payload } = props;
                if (cx === undefined || cy === undefined || !payload || payload.rate === null)
                  return <g key={`p-${index ?? 0}`} />;
                const low = payload.votes < LOW_VOTES;
                return (
                  <circle
                    key={`p-${index ?? 0}`}
                    cx={cx}
                    cy={cy}
                    r={low ? 2 : 3}
                    fill={CHART_COLORS.accent}
                    fillOpacity={low ? 0.45 : 1}
                  />
                );
              }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      )}
    </ChartFrame>
  );
}
