/**
 * Time windows (spec D1): every windowed number in the app (overview, trends,
 * repo page, snapshots, digest) is computed over a `resolveWindow` result and
 * compared with its previous window. Browser-safe, UTC only.
 */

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
