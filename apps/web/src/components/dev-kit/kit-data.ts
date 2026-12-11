/** Fictional sample data for the design kit (/dev/kit). Dates are UTC bucket keys ending Saturday 2026-11-21; weeks start on Monday. */
import type { Category, PrState, ReviewStatus, SeverityCounts } from '@revo/shared';
import type { BarPoint, ScoreBucket, TimeSeriesPoint } from '~/components/revo/charts';

const END = Date.UTC(2026, 10, 21);
const dayKey = (daysAgo: number) => new Date(END - daysAgo * 86_400_000).toISOString().slice(0, 10);

/** Average score per day over 30 days: null = no review that day, small samples on purpose. */
const SCORES: (number | null)[] = [
  84,
  86,
  null,
  81,
  88,
  90,
  87,
  null,
  null,
  85,
  79,
  83,
  88,
  91,
  89,
  null,
  92,
  86,
  84,
  88,
  90,
  93,
  null,
  91,
  89,
  87,
  90,
  92,
  94,
  92,
];
export const SCORE_DAYS: TimeSeriesPoint[] = SCORES.map((avgScore, i) => ({
  date: dayKey(29 - i),
  avgScore,
  reviews: avgScore === null ? 0 : 1 + ((i * 7) % 5),
}));

/** The hero bars: one bucket per day of the last 7, one day without a review, one under the threshold. */
export const HERO_DAYS: ScoreBucket[] = [94, 100, null, 80.7, 90, 64, 88].map((avgScore, i) => ({
  date: dayKey(6 - i),
  avgScore,
  reviews: avgScore === null ? 0 : [3, 1, 0, 3, 2, 1, 4][i]!,
}));

/** Weekly hero bars for 30 days. */
export const HERO_WEEKS: ScoreBucket[] = [86, 89.5, 83, 91, 88].map((avgScore, i) => ({
  date: dayKey(33 - i * 7),
  avgScore,
  reviews: [9, 11, 7, 12, 5][i]!,
}));

/** Average score per repo per week, with review counts (legend links to repo pages). */
export const SCORE_BY_REPO: TimeSeriesPoint[] = [
  [84, 4, 91, 3, 76, 2],
  [88, 5, null, 0, 79, 1],
  [82, 6, 93, 4, 71, 3],
  [90, 3, 89, 2, null, 0],
  [86, 5, 94, 5, 80, 2],
].map(([storefront, sReviews, api, aReviews, mobile, mReviews], i) => ({
  date: dayKey(33 - i * 7),
  storefront: storefront ?? null,
  storefrontReviews: sReviews ?? 0,
  api: api ?? null,
  apiReviews: aReviews ?? 0,
  mobile: mobile ?? null,
  mobileReviews: mReviews ?? 0,
}));

/** Precision per week as a ratio, with useful and total votes. */
export const PRECISION_WEEKS: TimeSeriesPoint[] = [
  [8, 9],
  [5, 7],
  [1, 2],
  [0, 0],
  [11, 12],
].map(([useful, votes], i) => ({
  date: dayKey(33 - i * 7),
  rate: votes ? useful! / votes : null,
  useful: useful ?? 0,
  votes: votes ?? 0,
}));

export const PRS_PER_DAY: (number | null)[] = [3, 5, 4, 6, 2, null, 4, 7, 5, 6, 3, 4, 8, 6];

/** Findings per category per week (0 = none that week). */
export const FINDINGS_BY_WEEK: BarPoint[] = (
  [
    { bug: 5, security: 2, performance: 3, 'error-handling': 2, data: 1, 'missing-test': 3 },
    { bug: 4, security: 3, performance: 2, 'error-handling': 3, data: 2, 'missing-test': 2 },
    { bug: 6, security: 1, performance: 2, 'error-handling': 1, data: 1, 'missing-test': 4 },
    { bug: 3, security: 2, performance: 1, 'error-handling': 2, data: 0, 'missing-test': 2 },
  ] satisfies Record<Category, number>[]
).map((counts, i) => ({ date: dayKey(26 - i * 7), ...counts }));

/** Spend per day in USD, with done reviews. */
export const COST_DAYS: BarPoint[] = [0.42, 0.18, 0, 0.61, 0.33, 0.07, 0.25].map((usd, i) => ({
  date: dayKey(6 - i),
  usd,
  reviews: usd === 0 ? 0 : 1 + (i % 3),
}));

export const SAMPLE_SNIPPET = [
  'export function orderTotal(cart: Cart, promo?: Promo) {',
  '  const subtotal = cart.items.reduce((sum, i) => sum + i.price * i.qty, 0);',
  '  const taxed = subtotal * (1 + TAX_RATE);',
  '  if (!promo) return round(taxed);',
  '  // The promo is subtracted after tax is applied.',
  '  return round(taxed - promo.amountOff);',
  '}',
].join('\n');

export type SampleRow = {
  id: string;
  score: number | null;
  /** The GitHub check: false on a blocker or below the threshold (70). */
  passed: boolean | null;
  title: string;
  number: number;
  repo: string;
  author: string;
  counts: SeverityCounts;
  state: PrState;
  status: ReviewStatus;
  reviewedAgoMin: number;
};

export const SAMPLE_ROWS: SampleRow[] = [
  {
    id: '1',
    score: 100,
    passed: true,
    title: 'Saved addresses on checkout',
    number: 268,
    repo: 'storefront',
    author: 'priya-raman',
    counts: { blocker: 0, major: 0, minor: 0 },
    state: 'open',
    status: 'done',
    reviewedAgoMin: 14,
  },
  {
    id: '2',
    score: 72,
    passed: true,
    title: 'Apply promo codes at checkout',
    number: 241,
    repo: 'storefront',
    author: 'maya-chen',
    counts: { blocker: 0, major: 2, minor: 1 },
    state: 'open',
    status: 'done',
    reviewedAgoMin: 95,
  },
  {
    id: '3',
    score: 58,
    passed: false,
    title: 'Sales report by region',
    number: 419,
    repo: 'api',
    author: 'tomas-lindqvist',
    counts: { blocker: 1, major: 1, minor: 0 },
    state: 'merged',
    status: 'done',
    reviewedAgoMin: 60 * 26,
  },
  {
    id: '4',
    score: 92,
    passed: true,
    title: 'Store session securely',
    number: 163,
    repo: 'mobile',
    author: 'amara-okafor',
    counts: { blocker: 0, major: 0, minor: 2 },
    state: 'merged',
    status: 'done',
    reviewedAgoMin: 60 * 50,
  },
  {
    id: '5',
    score: null,
    passed: null,
    title: 'Faster search suggestions',
    number: 279,
    repo: 'storefront',
    author: 'jonas-weber',
    counts: { blocker: 0, major: 0, minor: 0 },
    state: 'open',
    status: 'running',
    reviewedAgoMin: 1,
  },
];
