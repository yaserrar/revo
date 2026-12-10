import type { InsightRange } from '@revo/shared';
import type { RepoTab } from './tabs';

/**
 * Link to a repo page that keeps the tab and the window (`?tab=settings&range=7d`).
 * The defaults stay out of the URL; tab-specific parameters are never carried.
 */
export function repoPageHref(
  repoId: string,
  { tab, range }: { tab?: RepoTab; range?: InsightRange | null } = {},
): string {
  const params = new URLSearchParams();
  if (tab && tab !== 'summary') params.set('tab', tab);
  if (range) params.set('range', range);
  const query = params.toString();
  return `/repos/${encodeURIComponent(repoId)}${query ? `?${query}` : ''}`;
}
