/**
 * Time windows (spec D1): every windowed number in the app (overview, trends,
 * repo page, snapshots, digest) is computed over a `resolveWindow` result and
 * compared with its previous window. Browser-safe, UTC only.
 */
import { MIN_SNAPSHOT_POINTS } from './constants';

export const INSIGHT_RANGES = ['7d', '30d', '90d'] as const;
export type InsightRange = (typeof INSIGHT_RANGES)[number];
export const RANGE_DAYS: Record<InsightRange, number> = { '7d': 7, '30d': 30, '90d': 90 };
export const RANGE_LABELS: Record<InsightRange, string> = {
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
};

export type ResolvedWindow = {
  range: InsightRange;
  days: number;
  /** Midnight UTC, (days - 1) days before today: today counts as day `days`. */
  from: Date;
  /** `now` (today is partial). */
  to: Date;
  /**
   * The window just before, cut at the same elapsed time: [from - days, to - days).
   * At 00:30 UTC the current 7d window holds 6 full days + 30 min, and so does the previous one,
   * so count and sum deltas do not read as a drop every morning.
   */
  previousFrom: Date;
  previousTo: Date;
  /** 'day' for 7d, 'week' (ISO, Monday, like date_trunc('week')) for 30d and 90d. */
  bucket: 'day' | 'week';
};

const DAY_MS = 86_400_000;

export function resolveWindow(range: InsightRange, now: Date = new Date()): ResolvedWindow {
  const days = RANGE_DAYS[range];
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const from = new Date(today - (days - 1) * DAY_MS);
  const to = new Date(now.getTime());
  const span = days * DAY_MS;
  return {
    range,
    days,
    from,
    to,
    previousFrom: new Date(from.getTime() - span),
    previousTo: new Date(to.getTime() - span),
    bucket: range === '7d' ? 'day' : 'week',
  };
}

/**
 * Daily snapshot points a sparkline needs before it is drawn (spec 4.5):
 * 7 at 7d, 14 at 30d and 90d. Fewer: "Collecting data, have of need days".
 */
export function snapshotPointsNeeded(range: InsightRange): number {
  return Math.min(MIN_SNAPSHOT_POINTS, RANGE_DAYS[range]);
}

/** 23:59:59.999 UTC of the day of `d`: the end of a snapshot's (or a digest's) window. */
export function endOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

/** `YYYY-MM-DD` of the UTC day of `d`. */
export function utcDayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** ISO 8601 week of the UTC day of `d`: `2026-W50` (weeks start on Monday; week 1 holds the first Thursday). */
export function isoWeek(d: Date): string {
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const weekday = day.getUTCDay() || 7;
  // The Thursday of this week decides the year.
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
