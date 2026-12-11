import { describe, expect, it } from 'vitest';
import type { OwnershipFolder } from '@revo/shared';
import { findingsByFile, foldersAtDepth, parseCodeScan, scanState, type ScanRow } from './code-health.shape';

const folder = (path: string, depth: number, knownBy: number, lines: number): OwnershipFolder => ({
  path,
  depth,
  files: 1,
  commits: 1,
  lines,
  knownBy,
  owners: [],
  lastTouched: '2026-12-01T00:00:00.000Z',
});

describe('foldersAtDepth', () => {
  it('keeps one depth, drops untouched folders, puts single-owner folders first then churn', () => {
    const folders = [
      folder('src', 1, 3, 900),
      folder('src/lib', 2, 2, 50),
      folder('src/api', 2, 1, 10),
      folder('src/ui', 2, 1, 400),
      folder('src/old', 2, 0, 0),
    ];
    expect(foldersAtDepth(folders, 2).map((f) => f.path)).toEqual(['src/ui', 'src/api', 'src/lib']);
  });
});

describe('findingsByFile', () => {
  it('counts distinct problems and lists up to 3 PRs, newest first', () => {
    const at = (day: number) => new Date(Date.UTC(2026, 11, day));
    const row = (prId: string, number: number, problem: string, day: number) => ({
      file: 'src/cart.ts',
      prId,
      number,
      prTitle: `PR ${number}`,
      problem,
      lastAt: at(day),
    });
    const result = findingsByFile([
      row('a', 1, 'sql', 1),
      row('a', 1, 'loop', 5),
      row('b', 2, 'sql', 2),
      row('c', 3, 'sql', 3),
      row('d', 4, 'sql', 4),
    ]);
    expect(result.get('src/cart.ts')).toEqual({
      count: 5,
      prs: [
        { id: 'a', number: 1, title: 'PR 1' },
        { id: 'd', number: 4, title: 'PR 4' },
        { id: 'c', number: 3, title: 'PR 3' },
      ],
    });
    expect(result.get('src/other.ts')).toBeUndefined();
  });
});

describe('scanState', () => {
  const row: ScanRow = {
    status: 'running',
    trigger: 'manual',
    headSha: 'abc',
    defaultBranch: 'main',
    data: { not: 'a scan' },
    dataAt: new Date('2026-12-09T03:00:00Z'),
    error: null,
    startedAt: new Date('2026-12-10T03:00:00Z'),
    finishedAt: null,
  };

  it('is "never" without a row', () => {
    expect(scanState(null, parseCodeScan, (d) => d)).toMatchObject({ status: 'never', data: null });
  });

  it('keeps the status and drops data that does not parse', () => {
    expect(scanState(row, parseCodeScan, (d) => d)).toMatchObject({
      status: 'running',
      startedAt: '2026-12-10T03:00:00.000Z',
      dataAt: '2026-12-09T03:00:00.000Z',
      data: null,
    });
  });
});
