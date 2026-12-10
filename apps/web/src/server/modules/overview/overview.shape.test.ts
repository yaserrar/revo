import { describe, expect, it } from 'vitest';
import { shapeCostPerPr, shapePrsPerDay, shapeScoreBuckets } from './overview.shape';

const d = (key: string) => new Date(`${key}T00:00:00Z`);
// Sun Nov 30, Mon Dec 1, Tue Dec 2
const keys = ['2025-11-30', '2025-12-01', '2025-12-02'];
const rows = [
  { day: d('2025-11-30'), score_sum: 160, scored: 2, prs: 2 },
  { day: d('2025-12-02'), score_sum: 242, scored: 3, prs: 1 },
];

describe('shapeScoreBuckets', () => {
  it('averages per day, null and 0 reviews on days without one', () => {
    expect(shapeScoreBuckets(keys, rows, 'day')).toEqual([
      { date: '2025-11-30', avgScore: 80, reviews: 2 },
      { date: '2025-12-01', avgScore: null, reviews: 0 },
      { date: '2025-12-02', avgScore: 80.6667, reviews: 3 },
    ]);
  });

  it('sums days into ISO weeks (Monday) before averaging', () => {
    const weeks = shapeScoreBuckets(['2025-11-24', '2025-12-01'], rows, 'week');
    expect(weeks).toEqual([
      { date: '2025-11-24', avgScore: 80, reviews: 2 },
      { date: '2025-12-01', avgScore: 80.6667, reviews: 3 },
    ]);
  });

  it('weights buckets so their mean is the window mean', () => {
    const buckets = shapeScoreBuckets(keys, rows, 'day');
    const n = buckets.reduce((s, b) => s + b.reviews, 0);
    const mean = buckets.reduce((s, b) => s + (b.avgScore ?? 0) * b.reviews, 0) / n;
    expect(Math.round(mean * 10) / 10).toBe(Math.round(((160 + 242) / 5) * 10) / 10);
  });
});

describe('shapePrsPerDay', () => {
  it('fills days without reviews with 0', () => {
    expect(shapePrsPerDay(keys, rows).map((p) => p.value)).toEqual([2, 0, 1]);
  });
});

describe('shapeCostPerPr', () => {
  it('divides the day spend by the PRs reviewed that day, null without a PR', () => {
    const costs = [
      { day: d('2025-11-30'), cost: 0.3 },
      { day: d('2025-12-01'), cost: 0.05 },
      { day: d('2025-12-02'), cost: 0.12 },
    ];
    expect(shapeCostPerPr(keys, rows, costs)).toEqual([
      { date: '2025-11-30', value: 0.15 },
      { date: '2025-12-01', value: null },
      { date: '2025-12-02', value: 0.12 },
    ]);
  });
});
