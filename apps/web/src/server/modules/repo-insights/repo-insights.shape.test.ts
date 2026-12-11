import { describe, expect, it } from 'vitest';
import { resolveWindow, type RepoSnapshotData, type WindowValues } from '@revo/shared';
import {
  buildTrend,
  precisionSeries,
  previousWindow,
  ruleEventsByDay,
  snapshotCoverage,
  snapshotDays,
  type SnapshotRow,
} from './repo-insights.shape';

const values = (avgScore: number | null, useful = 0, wrong = 0): WindowValues => ({
  avgScore,
  reviewRuns: 1,
  prsReviewed: 1,
  precision: { useful, wrong, rate: useful + wrong === 0 ? null : useful / (useful + wrong) },
  impact: { found: 0, fixed: 0, dismissed: 0, open: 0, fixRate: null },
  costUsd: 0,
  costPerMergedPrUsd: null,
  mergedPrs: 0,
  flow: { firstReviewMedianH: null, mergeMedianH: null, opened: 0 },
  checks: { failed: 0, warned: 0 },
});

function row(day: string, v7: WindowValues, v30 = v7): SnapshotRow {
  const data: RepoSnapshotData = {
    version: 1,
    day,
    byRange: { '7d': v7, '30d': v30, '90d': v30 },
    stale: 0,
    rules: { enabled: 0, suppressed: 0 },
    deps: null,
    hotspots: null,
  };
  return { day, data, updatedAt: new Date(`${day}T03:00:00Z`) };
}

const now = new Date('2026-12-10T12:00:00Z');

describe('snapshotDays', () => {
  it('spans as many days as the window, ending yesterday', () => {
    const days = snapshotDays(resolveWindow('7d', now), []);
    expect(days).toEqual([
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
    ]);
    expect(snapshotDays(resolveWindow('30d', now), [])).toHaveLength(30);
  });

  it('ends today once today has a snapshot (Refresh now)', () => {
    const days = snapshotDays(resolveWindow('7d', now), [row('2026-12-10', values(80))]);
    expect(days.at(-1)).toBe('2026-12-10');
    expect(days).toHaveLength(7);
  });
});

describe('buildTrend', () => {
  const w = resolveWindow('7d', now);
  const rows = [row('2026-12-05', values(70)), row('2026-12-08', values(80)), row('2026-12-01', values(1))];
  const days = snapshotDays(w, rows);

  it('takes the range value of each snapshot day and leaves gaps', () => {
    const t = buildTrend({ range: '7d', days, rows, pick: (v) => v.avgScore, previous: 75, delta: 3 });
    expect(t.points).toEqual([
      { day: '2026-12-03', value: null },
      { day: '2026-12-04', value: null },
      { day: '2026-12-05', value: 70 },
      { day: '2026-12-06', value: null },
      { day: '2026-12-07', value: null },
      { day: '2026-12-08', value: 80 },
      { day: '2026-12-09', value: null },
    ]);
    expect(t).toMatchObject({ previous: 75, delta: 3 });
  });

  it('collects until the range has enough points, counting only days in the window', () => {
    const t = buildTrend({ range: '7d', days, rows, pick: (v) => v.avgScore, previous: null, delta: null });
    expect(t.collecting).toEqual({ have: 2, need: 7 });
    const full = Array.from({ length: 7 }, (_, i) => row(`2026-12-0${i + 3}`, values(80)));
    const all = snapshotDays(w, full);
    expect(snapshotCoverage('7d', all, full)).toEqual({ have: 7, need: 7 });
    const six = full.slice(1);
    expect(snapshotCoverage('7d', snapshotDays(w, six), six)).toEqual({ have: 6, need: 7 });
    const withToday = [...six, row('2026-12-10', values(81))];
    const t2 = buildTrend({
      range: '7d',
      days: snapshotDays(w, withToday),
      rows: withToday,
      pick: (v) => v.avgScore,
      previous: null,
      delta: null,
    });
    expect(t2.collecting).toBeNull();
    expect(t2.points.at(-1)).toEqual({ day: '2026-12-10', value: 81 });
  });

  it('reads the window of the range asked for', () => {
    const r = [row('2026-12-08', values(70), values(90))];
    const d = snapshotDays(resolveWindow('30d', now), r);
    const t = buildTrend({
      range: '30d',
      days: d,
      rows: r,
      pick: (v) => v.avgScore,
      previous: null,
      delta: null,
    });
    expect(t.points.find((p) => p.day === '2026-12-08')?.value).toBe(90);
    expect(t.collecting).toEqual({ have: 1, need: 14 });
  });
});

describe('precisionSeries', () => {
  it('gives the rolling rate and vote count per day', () => {
    const w = resolveWindow('7d', now);
    const rows = [row('2026-12-08', values(80, 3, 1))];
    const series = precisionSeries('7d', snapshotDays(w, rows), rows);
    expect(series.find((p) => p.day === '2026-12-08')).toEqual({ day: '2026-12-08', rate: 0.75, votes: 4 });
    expect(series.find((p) => p.day === '2026-12-07')).toEqual({ day: '2026-12-07', rate: null, votes: 0 });
  });
});

describe('previousWindow and ruleEventsByDay', () => {
  it('moves the window back by its length', () => {
    const w = resolveWindow('30d', now);
    const p = previousWindow(w);
    expect(p.from).toEqual(w.previousFrom);
    expect(p.to).toEqual(w.previousTo);
    expect(p.range).toBe('30d');
  });

  it('counts rules per UTC day', () => {
    expect(
      ruleEventsByDay([
        new Date('2026-12-03T23:30:00Z'),
        new Date('2026-11-20T08:00:00Z'),
        new Date('2026-12-03T01:00:00Z'),
      ]),
    ).toEqual([
      { day: '2026-11-20', count: 1 },
      { day: '2026-12-03', count: 2 },
    ]);
  });
});
