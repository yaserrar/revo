/**
 * Pure shaping of the overview aggregates (SQL rows → buckets with every day or
 * week present). No database access: tested in overview.shape.test.ts.
 */
import { roundTo } from '~/lib/metrics';
import { bucketStart, dayKey, fillBuckets, type BucketUnit } from '~/lib/time-buckets';
import type { ScoreBucketDto } from '~/types/overview';

/** Finished reviews of one UTC day: the sum and count of their scores, and the PRs they reviewed. */
export type ReviewDayRow = { day: Date; score_sum: number; scored: number; prs: number };
export type CostDayRow = { day: Date; cost: number };

/**
 * Average score per bucket (days, or ISO weeks summed from the days), null
 * without a scored review. Kept to 4 decimals so a mean over buckets weighted
 * by `reviews` matches the window's mean at one decimal.
 */
export function shapeScoreBuckets(
  keys: readonly string[],
  rows: readonly ReviewDayRow[],
  unit: BucketUnit,
): ScoreBucketDto[] {
  const sums = new Map<string, { sum: number; n: number }>();
  for (const r of rows) {
    const key = dayKey(bucketStart(r.day, unit));
    const acc = sums.get(key) ?? { sum: 0, n: 0 };
    acc.sum += r.score_sum;
    acc.n += r.scored;
    sums.set(key, acc);
  }
  return keys.map((date) => {
    const acc = sums.get(date);
    return acc && acc.n > 0
      ? { date, avgScore: roundTo(acc.sum / acc.n, 4), reviews: acc.n }
      : { date, avgScore: null, reviews: 0 };
  });
}

/** PRs reviewed per day (0 on days without a finished review). */
export function shapePrsPerDay(
  keys: readonly string[],
  rows: readonly ReviewDayRow[],
): { date: string; value: number }[] {
  return fillBuckets(
    keys,
    rows,
    (r) => dayKey(r.day),
    (r, date) => ({ date, value: r.prs }),
    (date) => ({ date, value: 0 }),
  );
}

/**
 * Cost per PR per day: money spent that day ÷ PRs reviewed that day; null on
 * days without a reviewed PR (a gap, never a made-up zero).
 */
export function shapeCostPerPr(
  keys: readonly string[],
  reviews: readonly ReviewDayRow[],
  costs: readonly CostDayRow[],
): { date: string; value: number | null }[] {
  const prs = new Map(reviews.map((r) => [dayKey(r.day), r.prs]));
  const spent = new Map(costs.map((c) => [dayKey(c.day), c.cost]));
  return keys.map((date) => {
    const n = prs.get(date) ?? 0;
    return { date, value: n > 0 ? roundTo((spent.get(date) ?? 0) / n, 6) : null };
  });
}
