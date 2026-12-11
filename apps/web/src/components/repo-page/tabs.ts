import type { InsightRange } from '@revo/shared';

/** Repo page tabs, in order (`?tab=`), spec 4.0. */
export const REPO_TABS = ['summary', 'quality', 'health', 'flow', 'settings'] as const;

export type RepoTab = (typeof REPO_TABS)[number];

export const REPO_TAB_LABELS: Record<RepoTab, string> = {
  summary: 'Summary',
  quality: 'Review quality',
  health: 'Code health',
  flow: 'Flow',
  settings: 'Settings',
};

/** Tabs whose numbers follow `?range=` (the toggle shows only on these). */
export const WINDOWED_TABS: ReadonlySet<RepoTab> = new Set<RepoTab>(['summary', 'quality', 'flow']);

/** The repo page's window when the URL has none. */
export const REPO_DEFAULT_RANGE: InsightRange = '30d';
