/**
 * Hotspots (spec 4.3): files that change often and are hard to read. Pure.
 * Score = percentile rank of churn (commits, ties by lines) × percentile rank
 * of complexity; quadrants split at the medians of the considered files.
 */
import { MAX_HOTSPOT_FILES, type HotspotFile, type HotspotQuadrant } from '@revo/shared';

export type ScannedFile = {
  path: string;
  commits: number;
  lines: number;
  authors: number;
  lastChanged: Date;
  complexity: number;
};

export type HotspotResult = {
  files: HotspotFile[];
  thresholds: { commits: number; complexity: number };
};

/** Median of the values (mean of the middle two for an even count), 0 when empty. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Percentile rank of each item, 0–1 (0 = lowest, 1 = highest; equal items share
 * the lower rank). A single item ranks 0.
 */
export function percentileRanks<T>(items: readonly T[], compare: (a: T, b: T) => number): number[] {
  const order = items.map((item, index) => ({ item, index })).sort((a, b) => compare(a.item, b.item));
  const ranks = new Array<number>(items.length).fill(0);
  const span = Math.max(1, items.length - 1);
  let tieStart = 0;
  order.forEach((entry, position) => {
    if (position > 0 && compare(order[position - 1]!.item, entry.item) !== 0) tieStart = position;
    ranks[entry.index] = tieStart / span;
  });
  return ranks;
}

export function quadrantOf(
  file: Pick<ScannedFile, 'commits' | 'complexity'>,
  thresholds: HotspotResult['thresholds'],
): HotspotQuadrant {
  const busy = file.commits > thresholds.commits;
  const complex = file.complexity > thresholds.complexity;
  return busy && complex ? 'hotspot' : busy ? 'busy' : complex ? 'complex' : 'calm';
}

/** Ranks the files and keeps the top `MAX_HOTSPOT_FILES` by score. */
export function rankHotspots(files: readonly ScannedFile[]): HotspotResult {
  const thresholds = {
    commits: median(files.map((f) => f.commits)),
    complexity: median(files.map((f) => f.complexity)),
  };
  const churn = percentileRanks(files, (a, b) => a.commits - b.commits || a.lines - b.lines);
  const complexity = percentileRanks(files, (a, b) => a.complexity - b.complexity);
  const ranked: HotspotFile[] = files.map((f, i) => ({
    path: f.path,
    commits: f.commits,
    lines: f.lines,
    authors: f.authors,
    lastChanged: f.lastChanged.toISOString(),
    complexity: f.complexity,
    score: Math.round(churn[i]! * complexity[i]! * 1000) / 1000,
    quadrant: quadrantOf(f, thresholds),
  }));
  ranked.sort((a, b) => b.score - a.score || b.commits - a.commits || a.path.localeCompare(b.path));
  return { files: ranked.slice(0, MAX_HOTSPOT_FILES), thresholds };
}
