import { describe, expect, it } from 'vitest';
import { isLabelled, labelStep, niceTicks, scoreAxis } from './ticks';

const evenlySpaced = (ticks: number[]) => {
  const steps = ticks.slice(1).map((t, i) => Number((t - ticks[i]!).toFixed(6)));
  return new Set(steps).size === 1;
};

describe('niceTicks', () => {
  it('covers the range with a nice step and both ends', () => {
    expect(niceTicks(0, 94)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(0, 8)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(0, 1.2)).toEqual([0, 0.5, 1, 1.5]);
    expect(niceTicks(0, 0.37)).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
  });

  it('never returns more ticks than asked and keeps them evenly spaced', () => {
    for (const max of [1, 3, 7, 13, 42, 99, 101, 640, 12_345]) {
      const ticks = niceTicks(0, max, 5);
      expect(ticks.length).toBeLessThanOrEqual(5);
      expect(ticks[0]).toBe(0);
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(max);
      expect(evenlySpaced(ticks)).toBe(true);
    }
  });

  it('handles an empty range and a negative minimum', () => {
    expect(niceTicks(0, 0)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(niceTicks(5, 5)).toEqual([0, 2, 4, 6]);
    expect(niceTicks(-10, 10)).toEqual([-10, -5, 0, 5, 10]);
  });

  it('keeps whole-number steps for counts', () => {
    expect(niceTicks(0, 2)).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(niceTicks(0, 2, 5, { integer: true })).toEqual([0, 1, 2]);
    expect(niceTicks(0, 3, 5, { integer: true })).toEqual([0, 1, 2, 3]);
    expect(niceTicks(0, 0, 5, { integer: true })).toEqual([0, 1]);
    expect(niceTicks(0, 9, 5, { integer: true })).toEqual([0, 5, 10]);
    expect(niceTicks(0, 94, 5, { integer: true })).toEqual([0, 25, 50, 75, 100]);
    for (const max of [1, 2, 3, 4, 7, 13, 42]) {
      const ticks = niceTicks(0, max, 5, { integer: true });
      expect(ticks.every(Number.isInteger)).toBe(true);
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(max);
      expect(evenlySpaced(ticks)).toBe(true);
    }
  });
});

describe('scoreAxis', () => {
  it('ends on 100 with even ticks every 10 for a narrow span', () => {
    expect(scoreAxis([94, 100, 80, 90, 80.7], 70)).toEqual({
      domain: [60, 100],
      ticks: [60, 70, 80, 90, 100],
    });
  });

  it('uses steps of 20 for a wide span and moves the floor to fit', () => {
    expect(scoreAxis([45, 90], 70)).toEqual({ domain: [20, 100], ticks: [20, 40, 60, 80, 100] });
    expect(scoreAxis([null, 30], 70)).toEqual({ domain: [20, 100], ticks: [20, 40, 60, 80, 100] });
  });

  it('includes the threshold when no value is that low', () => {
    expect(scoreAxis([95, 98], 70).domain[0]).toBeLessThan(70);
  });
});

describe('labelStep', () => {
  it('labels every bar when they are wide enough or the width is unknown', () => {
    expect(labelStep(700, 7, 44)).toBe(1);
    expect(labelStep(0, 14, 48)).toBe(1);
    expect(labelStep(300, 1, 48)).toBe(1);
  });

  it('thins 14 weekly labels on a phone and on a narrow desktop tile', () => {
    // 301 px for 14 bars is 21.5 px a bar: every 3rd label.
    expect(labelStep(301, 14, 48)).toBe(3);
    // 486 px is 34.7 px a bar: every 2nd label.
    expect(labelStep(486, 14, 48)).toBe(2);
  });

  it('always labels the last bar and keeps the step between labels', () => {
    const shown = Array.from({ length: 14 }, (_, i) => i).filter((i) => isLabelled(i, 14, 3));
    expect(shown).toEqual([1, 4, 7, 10, 13]);
    expect(isLabelled(6, 7, 1)).toBe(true);
  });
});
