'use client';

import type { ReactNode } from 'react';
import { Tabs, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { useOverflowFade } from '~/components/ui/table';
import { useUiStore } from '~/store/ui.store';
import { REPO_TAB_LABELS, REPO_TABS, type RepoTab } from './tabs';

/**
 * The repo page tab bar. Manual activation: arrow keys move focus, Enter or
 * Space opens a tab, so arrowing never pushes history or fetches. A dirty form
 * holds the switch for the unsaved-changes dialog. Scrolls sideways on phones.
 * `aside` (the window toggle) sits at the right of the bar, on its own full-width
 * row under the tabs below 640 px.
 */
export function RepoTabs({
  tab,
  onTabChange,
  aside,
  children,
}: {
  tab: RepoTab;
  onTabChange: (next: RepoTab) => void;
  aside?: ReactNode;
  /** The `TabsContent` panels; only the active one mounts. */
  children: ReactNode;
}) {
  const { ref } = useOverflowFade<HTMLDivElement>();

  const select = (value: string) => {
    const next = REPO_TABS.find((t) => t === value);
    if (!next || next === tab) return;
    const ui = useUiStore.getState();
    if (ui.hasUnsavedChanges()) ui.setPendingNavigation(() => onTabChange(next));
    else onTabChange(next);
  };

  return (
    <Tabs value={tab} onValueChange={select} activationMode="manual" className="gap-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-4 sm:border-b sm:border-border">
        <div className="max-sm:border-b max-sm:border-border min-w-0 flex-1">
          <div ref={ref} className="overflow-fade no-scrollbar -mb-px overflow-x-auto pb-1.5">
            <TabsList variant="line" aria-label="Repo sections" className="group-data-horizontal/tabs:h-auto">
              {REPO_TABS.map((t) => (
                <TabsTrigger key={t} value={t} className="h-9 flex-none px-3 pointer-coarse:min-h-11">
                  {REPO_TAB_LABELS[t]}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </div>
        {aside ? <div className="shrink-0 sm:pb-2">{aside}</div> : null}
      </div>
      {children}
    </Tabs>
  );
}
