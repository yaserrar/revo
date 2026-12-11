import { bucketKeys } from '@revo/db/insights';
import {
  snapshotPointsNeeded,
  utcDayKey,
  type InsightRange,
  type RepoSnapshotData,
  type ResolvedWindow,
  type WindowValues,
} from '@revo/shared';
import type { InsightWindowDto, PrecisionPointDto, Trend } from '~/types/repo-insights';

const DAY_MS = 86_400_000;

/** A parsed snapshot row of the window. */
export type SnapshotRow = { day: string; data: RepoSnapshotData; updatedAt: Date };

/** The window as the DTOs carry it. */
export function windowDto(w: ResolvedWindow): InsightWindowDto {
  return {
    from: w.from.toISOString(),
    to: w.to.toISOString(),
    days: w.days,
    bucket: w.bucket,
    previousFrom: w.previousFrom.toISOString(),
    previousTo: w.previousTo.toISOString(),
  };
}

/** The window just before `w`, cut at the same elapsed time (D1), for the metrics core. */
export function previousWindow(w: ResolvedWindow): ResolvedWindow {
  return { ...w, from: w.previousFrom, to: w.previousTo };
}

/**
 * The days a sparkline spans: `w.days` days ending yesterday (the last
 * complete day), or today when today already has a snapshot (a `Refresh now`).
 * Each point is the rolling window ending that day, so at 7 days the line has
 * 7 points like the window has 7 days. Days without a snapshot stay as gaps.
 */
export function snapshotDays(w: ResolvedWindow, rows: readonly SnapshotRow[]): string[] {
  const today = utcDayKey(w.to);
  const midnight = new Date(`${today}T00:00:00Z`).getTime();
  const end = rows.some((r) => r.day === today) ? midnight : midnight - DAY_MS;
  return bucketKeys(new Date(end - (w.days - 1) * DAY_MS), new Date(end), 'day');
}

/** The first snapshot day any sparkline of the window can use (the day before the window starts). */
export function snapshotStart(w: ResolvedWindow): Date {
  return new Date(new Date(`${utcDayKey(w.from)}T00:00:00Z`).getTime() - DAY_MS);
}

/** Snapshot points among the sparkline days and the number the range needs before a sparkline is drawn (4.5). */
export function snapshotCoverage(
  range: InsightRange,
  days: readonly string[],
  rows: readonly SnapshotRow[],
): { have: number; need: number } {
  const inWindow = new Set(days);
  return { have: rows.filter((r) => inWindow.has(r.day)).length, need: snapshotPointsNeeded(range) };
}

/**
 * A Summary tile's trend: the `byRange[range]` value of each snapshot day
 * (sparkline), the live previous value and the live change (D1). With fewer
 * snapshot points than the range needs, `collecting` says how many there are.
 */
export function buildTrend({
  range,
  days,
  rows,
  pick,
  previous,
  delta,
}: {
  range: InsightRange;
  days: readonly string[];
  rows: readonly SnapshotRow[];
  pick: (values: WindowValues) => number | null;
  previous: number | null;
  delta: number | null;
}): Trend {
  const byDay = new Map(rows.map((r) => [r.day, r.data]));
  const coverage = snapshotCoverage(range, days, rows);
  return {
    points: days.map((day) => {
      const data = byDay.get(day);
      return { day, value: data ? pick(data.byRange[range]) : null };
    }),
    previous,
    delta,
    collecting: coverage.have < coverage.need ? coverage : null,
  };
}

/** The precision chart's points: each snapshot day's rolling rate and votes (null rate without a snapshot). */
export function precisionSeries(
  range: InsightRange,
  days: readonly string[],
  rows: readonly SnapshotRow[],
): PrecisionPointDto[] {
  const byDay = new Map(rows.map((r) => [r.day, r.data]));
  return days.map((day) => {
    const p = byDay.get(day)?.byRange[range].precision;
    return { day, rate: p ? p.rate : null, votes: p ? p.useful + p.wrong : 0 };
  });
}

/** Rules created per UTC day, oldest first. */
export function ruleEventsByDay(createdAt: readonly Date[]): { day: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const d of createdAt) counts.set(utcDayKey(d), (counts.get(utcDayKey(d)) ?? 0) + 1);
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count }));
}
