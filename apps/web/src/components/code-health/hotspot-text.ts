/** Words of the Hotspots section. Pure (hotspot-text.test.ts). */

/** `src/lib/cart.ts` → `cart.ts` */
export function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** `src/lib/cart.ts` → `src/lib/` (empty at the root): the part that may be cut in the middle. */
export function dirname(path: string): string {
  return path.slice(0, path.lastIndexOf('/') + 1);
}

/** "No Revo findings", "1 Revo finding", "5 Revo findings" */
export function findingsText(count: number): string {
  if (count === 0) return 'No Revo findings';
  return `${count} Revo ${count === 1 ? 'finding' : 'findings'}`;
}

/** "24 commits · complexity 38.5" */
export function churnText(commits: number, complexity: number): string {
  return `${commits} ${commits === 1 ? 'commit' : 'commits'} · complexity ${complexity}`;
}
