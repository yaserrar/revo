'use client';

import {
  CartesianGrid,
  LabelList,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { HOTSPOT_QUADRANT_DESCRIPTIONS, HOTSPOT_QUADRANT_LABELS } from '@revo/shared';
import { ChartLegend } from '~/components/dashboard/chart-legend';
import { CHART_COLORS, chartAxis, chartGrid, chartYAxis } from '~/components/revo/chart-theme';
import { ChartFrame, niceTicks, type ChartTable } from '~/components/revo/charts';
import type { CodeScanViewDto, HotspotDto } from '~/types/code-health';
import { basename, churnText, findingsText } from './hotspot-text';

/** Files named on the chart: the top of the ranking. */
const LABELLED = 5;

/** Axis titles: what x and y measure. */
const AXIS_TITLE = { fill: 'var(--muted-foreground)', fontSize: 11, fontFamily: 'var(--font-sans)' };

type Point = HotspotDto & { rank: number; label: string | null; color: string };

/** The hovered or keyboard-selected file. */
function ScatterTooltip({ active, payload }: { active?: boolean; payload?: { payload?: Point }[] }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="max-w-72 rounded-xl border border-border bg-popover px-3 py-2.5 shadow-elevated">
      <p className="font-mono text-xs break-all text-foreground">{point.path}</p>
      <p className="mt-1.5 text-xs text-muted-foreground">{churnText(point.commits, point.complexity)}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {HOTSPOT_QUADRANT_LABELS[point.quadrant]} · {findingsText(point.findings.count)}
      </p>
    </div>
  );
}

/**
 * Commits in 90 days (x) against complexity (y), both from 0, split at the
 * medians; the top-right quadrant is named. Files with Revo findings are drawn
 * in the accent. Hidden on phones: the ranked list is the phone view and the
 * accessible fallback (spec 4.3).
 */
export function HotspotScatter({ scan }: { scan: CodeScanViewDto }) {
  const points: Point[] = scan.hotspots.map((f, i) => ({
    ...f,
    rank: i + 1,
    label: i < LABELLED ? basename(f.path) : null,
    color: f.findings.count > 0 ? CHART_COLORS.accent : CHART_COLORS.neutral,
  }));
  const xTicks = niceTicks(0, Math.max(scan.thresholds.commits, ...points.map((p) => p.commits)));
  const yTicks = niceTicks(0, Math.max(scan.thresholds.complexity, ...points.map((p) => p.complexity)));
  const xMax = xTicks.at(-1) ?? 1;
  const yMax = yTicks.at(-1) ?? 1;
  const hot = points.filter((p) => p.quadrant === 'hotspot').length;

  const table: ChartTable = {
    caption: 'Files by hotspot rank',
    columns: [
      { key: 'path', label: 'File' },
      { key: 'commits', label: 'Commits', named: true },
      { key: 'complexity', label: 'Complexity', named: true },
      { key: 'findings', label: 'Revo findings' },
      { key: 'quadrant', label: 'Quadrant' },
    ],
    rows: points.map((p) => ({
      path: p.path,
      commits: String(p.commits),
      complexity: String(p.complexity),
      findings: findingsText(p.findings.count),
      quadrant: HOTSPOT_QUADRANT_LABELS[p.quadrant],
    })),
  };

  return (
    <ChartFrame
      label="Hotspots: commits in 90 days against complexity"
      summary={`${points.length} files. ${hot} ${hot === 1 ? 'is a hotspot' : 'are hotspots'}: ${HOTSPOT_QUADRANT_DESCRIPTIONS.hotspot.toLowerCase()} (more commits than the median, ${scan.thresholds.commits}, and more complex than the median, ${scan.thresholds.complexity}).`}
      table={table}
      height={320}
      className="hidden sm:block"
      legend={
        <ChartLegend
          items={[
            { key: 'findings', label: 'With Revo findings', color: CHART_COLORS.accent },
            { key: 'none', label: 'No Revo findings', color: CHART_COLORS.neutral },
          ]}
        />
      }
    >
      {(activeIndex) => (
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 28, right: 24, bottom: 24, left: 0 }} accessibilityLayer={false}>
            <CartesianGrid {...chartGrid} />
            <ReferenceArea
              x1={scan.thresholds.commits}
              x2={xMax}
              y1={scan.thresholds.complexity}
              y2={yMax}
              fill="var(--warn-soft)"
              fillOpacity={0.6}
              stroke="none"
              ifOverflow="hidden"
              label={{
                value: HOTSPOT_QUADRANT_DESCRIPTIONS.hotspot,
                position: 'insideTopRight',
                fill: 'var(--warn-ink)',
                fontSize: 12,
                fontFamily: 'var(--font-sans)',
              }}
            />
            <ReferenceLine x={scan.thresholds.commits} stroke="var(--border)" strokeDasharray="4 4" />
            <ReferenceLine y={scan.thresholds.complexity} stroke="var(--border)" strokeDasharray="4 4" />
            <XAxis
              type="number"
              dataKey="commits"
              name="Commits"
              domain={[0, xMax]}
              ticks={xTicks}
              {...chartAxis}
              minTickGap={8}
              label={{ value: 'Commits in 90 days', position: 'bottom', offset: 4, ...AXIS_TITLE }}
            />
            <YAxis
              type="number"
              dataKey="complexity"
              name="Complexity"
              domain={[0, yMax]}
              ticks={yTicks}
              {...chartYAxis}
              width={40}
              label={{ value: 'Complexity', position: 'insideTopLeft', offset: 0, dy: -24, ...AXIS_TITLE }}
            />
            <Tooltip
              cursor={false}
              isAnimationActive={false}
              active={activeIndex === null ? undefined : true}
              defaultIndex={activeIndex ?? undefined}
              content={<ScatterTooltip />}
            />
            <Scatter
              data={points}
              isAnimationActive={false}
              shape={(props: { cx?: number; cy?: number; payload?: Point; index?: number }) => {
                const { cx, cy, payload, index } = props;
                if (cx === undefined || cy === undefined || !payload) return <g />;
                const selected = index === activeIndex;
                return (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={selected ? 6 : 4}
                    fill={payload.color}
                    fillOpacity={payload.findings.count > 0 ? 0.9 : 0.55}
                    stroke={selected ? 'var(--foreground)' : 'var(--card)'}
                    strokeWidth={selected ? 2 : 1}
                  />
                );
              }}
            >
              <LabelList
                dataKey="label"
                position="top"
                offset={8}
                style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, fill: 'var(--ink-soft)' }}
              />
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      )}
    </ChartFrame>
  );
}
