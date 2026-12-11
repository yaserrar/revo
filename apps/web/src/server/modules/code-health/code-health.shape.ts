/**
 * Pure shaping of the Code health tab (spec 4.3, 4.4, 4.8): stored scan rows
 * to `ScanStateDto`, the ownership folders of one depth, findings per hotspot.
 * Unit tested in code-health.shape.test.ts.
 */
import {
  CodeScanDataSchema,
  DependencyScanDataSchema,
  type CodeScanData,
  type DependencyScanData,
  type OwnershipDepth,
  type OwnershipFolder,
  type ScanStatus,
} from '@revo/shared';
import type { HotspotFindingsDto, ScanStateDto } from '~/types/code-health';

/** The RepoScan columns the tab reads. */
export type ScanRow = {
  status: ScanStatus;
  trigger: string;
  headSha: string | null;
  defaultBranch: string | null;
  data: unknown;
  dataAt: Date | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** A scan row with its parsed data (data that does not parse reads as none). */
export function scanState<T, U>(
  row: ScanRow | null,
  parse: (data: unknown) => T | null,
  view: (data: T) => U,
): ScanStateDto<U> {
  if (!row)
    return {
      status: 'never',
      trigger: null,
      headSha: null,
      defaultBranch: null,
      startedAt: null,
      finishedAt: null,
      dataAt: null,
      error: null,
      data: null,
    };
  const parsed = row.data === null || row.data === undefined ? null : parse(row.data);
  return {
    status: row.status,
    trigger: row.trigger,
    headSha: row.headSha,
    defaultBranch: row.defaultBranch,
    startedAt: iso(row.startedAt),
    finishedAt: iso(row.finishedAt),
    dataAt: iso(row.dataAt),
    error: row.error,
    data: parsed === null ? null : view(parsed),
  };
}

export function parseCodeScan(data: unknown): CodeScanData | null {
  const parsed = CodeScanDataSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export function parseDependencyScan(data: unknown): DependencyScanData | null {
  const parsed = DependencyScanDataSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/** Folders of one depth that someone touched (knownBy 0 = untouched), in risk order: knownBy ascending, then churn descending. */
export function foldersAtDepth(folders: OwnershipFolder[], depth: OwnershipDepth): OwnershipFolder[] {
  return folders
    .filter((f) => f.depth === depth && f.knownBy > 0)
    .sort((a, b) => a.knownBy - b.knownBy || b.lines - a.lines || a.path.localeCompare(b.path));
}

/** One confirmed problem on a file: a PR and a lowercased finding title, with its newest row. */
export type FileProblemRow = {
  file: string;
  prId: string;
  number: number;
  prTitle: string;
  problem: string;
  lastAt: Date;
};

/** Distinct problems per file and up to 3 PRs with them (most recent first). */
export function findingsByFile(rows: FileProblemRow[]): Map<string, HotspotFindingsDto> {
  const byFile = new Map<string, FileProblemRow[]>();
  for (const row of rows) byFile.set(row.file, [...(byFile.get(row.file) ?? []), row]);
  const result = new Map<string, HotspotFindingsDto>();
  for (const [file, list] of byFile) {
    const latest = new Map<string, FileProblemRow>();
    for (const row of list) {
      const seen = latest.get(row.prId);
      if (!seen || seen.lastAt < row.lastAt) latest.set(row.prId, row);
    }
    const prs = [...latest.values()]
      .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime() || b.number - a.number)
      .slice(0, 3)
      .map((r) => ({ id: r.prId, number: r.number, title: r.prTitle }));
    result.set(file, { count: list.length, prs });
  }
  return result;
}

export const NO_FINDINGS: HotspotFindingsDto = { count: 0, prs: [] };
