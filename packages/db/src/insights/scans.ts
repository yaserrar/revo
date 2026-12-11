import {
  CodeScanDataSchema,
  DependencyScanDataSchema,
  type CodeScanData,
  type DependencyScanData,
  type HotspotFile,
} from '@revo/shared';
import type { Db } from './types';

/**
 * The stored result of the repo's last code scan (hotspots and ownership), or
 * null when there is none, it does not parse, or it was produced after `asOf`.
 */
export async function lastCodeScan(db: Db, repoId: string, asOf?: Date): Promise<CodeScanData | null> {
  const scan = await db.repoScan.findUnique({
    where: { repoId_kind: { repoId, kind: 'code' } },
    select: { data: true, dataAt: true },
  });
  if (!scan?.data || (asOf && scan.dataAt && scan.dataAt > asOf)) return null;
  const parsed = CodeScanDataSchema.safeParse(scan.data);
  return parsed.success ? parsed.data : null;
}

/** Same for the last dependency scan. */
export async function lastDependencyScan(
  db: Db,
  repoId: string,
  asOf?: Date,
): Promise<DependencyScanData | null> {
  const scan = await db.repoScan.findUnique({
    where: { repoId_kind: { repoId, kind: 'dependencies' } },
    select: { data: true, dataAt: true },
  });
  if (!scan?.data || (asOf && scan.dataAt && scan.dataAt > asOf)) return null;
  const parsed = DependencyScanDataSchema.safeParse(scan.data);
  return parsed.success ? parsed.data : null;
}

/** The top file of a code scan in the hotspot quadrant (files are stored by score). */
export function topHotspot(scan: CodeScanData | null): HotspotFile | null {
  return scan?.files.find((f) => f.quadrant === 'hotspot') ?? null;
}
