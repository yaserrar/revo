import { describe, expect, it } from 'vitest';
import { INSIGHT_RANGES, RANGE_DAYS, RANGE_LABELS, resolveWindow } from '../src';

describe('resolveWindow', () => {
  it('7d at 00:30 UTC: today counts as day 7 and the previous window is cut at the same time', () => {
    const now = new Date('2026-12-10T00:30:00Z');
    const w = resolveWindow('7d', now);
    expect(w.days).toBe(7);
    expect(w.bucket).toBe('day');
    expect(w.from.toISOString()).toBe('2026-12-04T00:00:00.000Z');
    expect(w.to.toISOString()).toBe('2026-12-10T00:30:00.000Z');
    expect(w.previousFrom.toISOString()).toBe('2026-11-27T00:00:00.000Z');
    expect(w.previousTo.toISOString()).toBe('2026-12-03T00:30:00.000Z');
  });

  it('7d at 23:59 UTC keeps the same start', () => {
    const now = new Date('2026-12-10T23:59:00Z');
    const w = resolveWindow('7d', now);
    expect(w.from.toISOString()).toBe('2026-12-04T00:00:00.000Z');
    expect(w.previousTo.toISOString()).toBe('2026-12-03T23:59:00.000Z');
  });

  it('30d and 90d use ISO week buckets', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    expect(resolveWindow('30d', now).bucket).toBe('week');
    expect(resolveWindow('30d', now).from.toISOString()).toBe('2026-11-11T00:00:00.000Z');
    expect(resolveWindow('90d', now).bucket).toBe('week');
    expect(resolveWindow('90d', now).from.toISOString()).toBe('2026-09-12T00:00:00.000Z');
  });

  it('previous window has the same length as the current one, to the millisecond', () => {
    const now = new Date('2026-12-10T08:17:23.456Z');
    for (const range of INSIGHT_RANGES) {
      const w = resolveWindow(range, now);
      const length = w.to.getTime() - w.from.getTime();
      expect(w.previousTo.getTime() - w.previousFrom.getTime()).toBe(length);
      expect(w.previousTo.getTime()).toBe(w.to.getTime() - RANGE_DAYS[range] * 86_400_000);
      expect(w.previousFrom.getTime()).toBe(w.from.getTime() - RANGE_DAYS[range] * 86_400_000);
    }
  });

  it('does not share the Date it was given', () => {
    const now = new Date('2026-12-10T08:00:00Z');
    const w = resolveWindow('7d', now);
    now.setUTCFullYear(2000);
    expect(w.to.toISOString()).toBe('2026-12-10T08:00:00.000Z');
  });

  it('labels every range', () => {
    expect(INSIGHT_RANGES.map((r) => RANGE_LABELS[r])).toEqual(['7 days', '30 days', '90 days']);
  });
});
