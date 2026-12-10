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
 */
export function RepoTabs({
  tab,
  onTabChange,
  children,
}: {
  tab: RepoTab;
  onTabChange: (next: RepoTab) => void;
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
      <div className="border-b border-border">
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
      {children}
    </Tabs>
  );
}
