import type { RepoCheckDto, ReviewCheckResultDto } from '@revo/shared';

/** "Failed in 2 of the last 20 reviews" (one result per review), or why there is nothing to count. */
export function checkRecentText(check: Pick<RepoCheckDto, 'mode' | 'failedRecent'>): string {
  const { failed, of } = check.failedRecent;
  if (of === 0) return check.mode === 'off' ? 'Off: not evaluated' : 'Not run in a review yet';
  return `Failed in ${failed} of the last ${of} ${of === 1 ? 'review' : 'reviews'}`;
}

/** The PR page's row: `3 passed · 1 failed (error) · 1 warning`; not applicable last. */
export function checkTallyText(results: readonly Pick<ReviewCheckResultDto, 'status' | 'mode'>[]): string {
  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.filter((r) => r.status === 'fail' && r.mode === 'error').length;
  const warned = results.filter((r) => r.status === 'fail' && r.mode !== 'error').length;
  const skipped = results.filter((r) => r.status === 'not_applicable').length;
  return [
    passed > 0 ? `${passed} passed` : null,
    failed > 0 ? `${failed} failed (error)` : null,
    warned > 0 ? `${warned} ${warned === 1 ? 'warning' : 'warnings'}` : null,
    skipped > 0 ? `${skipped} not applicable` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Failed first (error before warning), then passed, then not applicable; the repo's order inside each. */
export function sortCheckResults<T extends Pick<ReviewCheckResultDto, 'status' | 'mode'>>(
  results: readonly T[],
): T[] {
  const rank = (r: T) => (r.status === 'fail' ? (r.mode === 'error' ? 0 : 1) : r.status === 'pass' ? 2 : 3);
  return results
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map(({ r }) => r);
}

/** `https://github.com/o/r/blob/<sha>/src/a.ts#L34` for a result's location at the reviewed commit. */
export function checkLocationUrl(
  repoUrl: string,
  headSha: string,
  file: string,
  line: number | null,
): string {
  const path = file.split('/').map(encodeURIComponent).join('/');
  return `${repoUrl}/blob/${headSha}/${path}${line !== null ? `#L${line}` : ''}`;
}
