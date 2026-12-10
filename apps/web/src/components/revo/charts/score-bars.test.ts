import { describe, expect, it } from 'vitest';
import { scoreBarsSummary, type ScoreBucket } from './score-bars';

const weeks: ScoreBucket[] = [
  { date: '2026-11-09', avgScore: 88, reviews: 4 },
  { date: '2026-11-16', avgScore: 61, reviews: 2 },
  { date: '2026-11-23', avgScore: null, reviews: 0 },
  { date: '2026-11-30', avgScore: 90, reviews: 4 },
];

describe('scoreBarsSummary', () => {
  it('names the window it is given, not the number of weekly bars', () => {
    expect(scoreBarsSummary(weeks, 'week', '30 days')).toBe(
      'Average 83.4 over 30 days, lowest 61 on the week of Nov 16, 10 reviews.',
    );
  });

  it('counts the buckets without a window name', () => {
    expect(scoreBarsSummary(weeks, 'week')).toMatch(/ over 4 weeks, /);
    expect(scoreBarsSummary([{ date: '2026-12-09', avgScore: null, reviews: 0 }], 'day', '7 days')).toBe(
      'No reviews in these 7 days.',
    );
  });
});
