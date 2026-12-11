import { describe, expect, it } from 'vitest';
import { median, percentileRanks, quadrantOf, rankHotspots, type ScannedFile } from '../../src/scan/hotspots';

const file = (path: string, commits: number, complexity: number, lines = commits * 10): ScannedFile => ({
  path,
  commits,
  lines,
  authors: 1,
  lastChanged: new Date('2026-12-01T00:00:00Z'),
  complexity,
});

describe('hotspot ranking', () => {
  it('computes medians and shared percentile ranks', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
    expect(percentileRanks([5, 1, 5, 9], (a, b) => a - b)).toEqual([1 / 3, 0, 1 / 3, 1]);
    expect(percentileRanks([7], (a, b) => a - b)).toEqual([0]);
  });

  it('splits the quadrants at the medians', () => {
    const t = { commits: 3, complexity: 10 };
    expect(quadrantOf({ commits: 9, complexity: 40 }, t)).toBe('hotspot');
    expect(quadrantOf({ commits: 9, complexity: 2 }, t)).toBe('busy');
    expect(quadrantOf({ commits: 1, complexity: 40 }, t)).toBe('complex');
    expect(quadrantOf({ commits: 3, complexity: 10 }, t)).toBe('calm');
  });

  it('scores churn × complexity and sorts by score', () => {
    const { files, thresholds } = rankHotspots([
      file('calm.ts', 1, 1),
      file('hot.ts', 20, 40),
      file('busy.ts', 15, 2),
      file('complex.ts', 2, 30),
      file('mid.ts', 5, 10),
    ]);
    expect(thresholds).toEqual({ commits: 5, complexity: 10 });
    // Churn ranks calm 0, complex .25, mid .5, busy .75, hot 1; complexity calm 0, busy .25, mid .5,
    // complex .75, hot 1. busy and complex tie at .188: more commits first.
    expect(files.map((f) => [f.path, f.score])).toEqual([
      ['hot.ts', 1],
      ['mid.ts', 0.25],
      ['busy.ts', 0.188],
      ['complex.ts', 0.188],
      ['calm.ts', 0],
    ]);
    expect(files[0]).toMatchObject({ path: 'hot.ts', score: 1, quadrant: 'hotspot' });
    expect(files.find((f) => f.path === 'busy.ts')!.quadrant).toBe('busy');
    expect(files.find((f) => f.path === 'complex.ts')!.quadrant).toBe('complex');
    expect(files.find((f) => f.path === 'calm.ts')).toMatchObject({ score: 0, quadrant: 'calm' });
  });

  it('breaks churn ties by lines', () => {
    const { files } = rankHotspots([file('a.ts', 3, 9, 10), file('b.ts', 3, 9, 99), file('c.ts', 1, 1)]);
    const a = files.find((f) => f.path === 'a.ts')!;
    const b = files.find((f) => f.path === 'b.ts')!;
    expect(b.score).toBeGreaterThan(a.score);
  });

  it('keeps the top 200 files', () => {
    const many = Array.from({ length: 250 }, (_, i) => file(`f${i}.ts`, i, i));
    const { files } = rankHotspots(many);
    expect(files).toHaveLength(200);
    expect(files[0]!.path).toBe('f249.ts');
  });

  it('handles an empty history', () => {
    expect(rankHotspots([])).toEqual({ files: [], thresholds: { commits: 0, complexity: 0 } });
  });
});
