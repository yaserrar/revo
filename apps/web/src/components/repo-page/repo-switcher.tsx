'use client';

import { ArrowDown2, Category2, TickCircle } from 'iconsax-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { InsightRange } from '@revo/shared';
import { commandMatch } from '~/components/command/match';
import { Button } from '~/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '~/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';
import { useRepos } from '~/hooks/repos';
import { useUiStore } from '~/store/ui.store';
import type { RepoRowDto } from '~/types/repo';
import type { RepoHead } from '~/types/repo-page';
import { repoPageHref } from './repo-href';
import type { RepoTab } from './tabs';

/** Repos grouped by owner, owners and repos in name order. */
function byOwner(repos: RepoRowDto[]): [string, RepoRowDto[]][] {
  const groups = new Map<string, RepoRowDto[]>();
  for (const r of [...repos].sort((a, b) => a.fullName.localeCompare(b.fullName))) {
    groups.set(r.owner, [...(groups.get(r.owner) ?? []), r]);
  }
  return [...groups.entries()];
}

/**
 * The last breadcrumb on a repo page: the repo name, opening a searchable list
 * of the user's repos. Switching keeps the tab and the window, and waits for
 * the unsaved-changes dialog when a form is dirty. Plain text with one repo.
 */
export function RepoSwitcher({
  repo,
  tab,
  range,
}: {
  repo: RepoHead;
  tab: RepoTab;
  range: InsightRange | null;
}) {
  const router = useRouter();
  const repos = useRepos();
  const [open, setOpen] = useState(false);
  const items = repos.data?.items ?? [];

  if (items.length <= 1) return <span>{repo.name}</span>;

  const select = (id: string) => {
    setOpen(false);
    if (id === repo.id) return;
    const navigate = () => router.push(repoPageHref(id, { tab, range }));
    const ui = useUiStore.getState();
    if (ui.hasUnsavedChanges()) ui.setPendingNavigation(navigate);
    else navigate();
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-haspopup="dialog"
          aria-label={`Switch repo, current: ${repo.fullName}`}
          className="-my-1 -ml-2 h-7 gap-1 px-2 text-[13px] text-foreground"
        >
          {repo.name}
          <ArrowDown2 className="size-3.5 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Switch repo"
        className="w-[min(22rem,calc(100vw-2rem))] gap-0 overflow-hidden rounded-2xl p-0"
      >
        <Command filter={commandMatch} defaultValue={repo.fullName}>
          <CommandInput placeholder="Find a repo" aria-label="Find a repo" />
          <CommandList className="max-h-[min(60vh,24rem)]">
            <CommandEmpty>No repo matches.</CommandEmpty>
            {byOwner(items).map(([owner, list]) => (
              <CommandGroup key={owner} heading={owner}>
                {list.map((r) => {
                  const current = r.id === repo.id;
                  return (
                    <CommandItem key={r.id} value={r.fullName} onSelect={() => select(r.id)}>
                      {current ? (
                        <TickCircle className="size-4 text-accent-brand-ink" />
                      ) : (
                        <Category2 className="size-4 text-muted-foreground" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{r.name}</span>
                      {current ? <span className="sr-only">(current repo)</span> : null}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
