/** Repo page tabs, in order (`?tab=`). Wave 2 adds Review quality, Code health and Flow. */
export const REPO_TABS = ['summary', 'settings'] as const;

export type RepoTab = (typeof REPO_TABS)[number];

export const REPO_TAB_LABELS: Record<RepoTab, string> = {
  summary: 'Summary',
  settings: 'Settings',
};
