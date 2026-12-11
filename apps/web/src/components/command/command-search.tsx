'use client';

import { useCommandState } from 'cmdk';
import { Category2, Code1, Hierarchy, Like1, Setting2, Timer1, type Icon } from 'iconsax-react';
import { useEffect, useState } from 'react';
import { repoPageHref } from '~/components/repo-page/repo-href';
import { REPO_TAB_LABELS, type RepoTab } from '~/components/repo-page/tabs';
import { ScoreBadge } from '~/components/revo/score-badge';
import { CommandGroup, CommandItem } from '~/components/ui/command';
import { usePullRequests } from '~/hooks/prs';
import { useRepos } from '~/hooks/repos';
import type { RepoRowDto } from '~/types/repo';
import { usePaletteNavigate } from './palette-navigation';

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

/**
 * ⌘K groups for the dashboard: pull requests (searched on the server by
 * title or number; the latest ones when the box is empty) and repos (each
 * once, opening its page; with a search, also its pull requests and its tabs).
 * Rendered inside the command list, so it mounts only while the menu is open.
 */
export function CommandSearch() {
  const navigate = usePaletteNavigate();
  const search = useCommandState((s) => s.search).trim();
  const q = useDebounced(search, 200);
  const prs = usePullRequests({ q: q || undefined, pageSize: q ? 8 : 5, sort: 'lastReviewed', dir: 'desc' });
  const repos = useRepos();

  return (
    <>
      {prs.data && prs.data.items.length > 0 ? (
        <CommandGroup heading={q ? 'Pull requests' : 'Recent pull requests'}>
          {prs.data.items.map((p) => {
            const done = p.latestReview?.status === 'done';
            return (
              <CommandItem
                key={p.id}
                value={`pr #${p.number} ${p.title} ${p.repo.fullName} ${p.author}`}
                onSelect={() => navigate(`/prs/${p.id}`)}
              >
                <Hierarchy className="size-4" />
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                <span className="hidden shrink-0 font-mono text-xs text-muted-foreground sm:inline">
                  {p.repo.fullName.split('/')[1]} #{p.number}
                </span>
                <ScoreBadge
                  score={done ? p.latestReview!.score : null}
                  passed={done ? p.latestReview!.passed : undefined}
                  checkPassed={done ? p.latestReview!.checkPassed : undefined}
                  blockers={p.severityCounts.blocker}
                  className="shrink-0 scale-75"
                />
              </CommandItem>
            );
          })}
        </CommandGroup>
      ) : null}
      {repos.data && repos.data.items.length > 0 ? (
        <CommandGroup heading="Repos">
          {repos.data.items.map((r) => (
            <RepoItems key={r.id} repo={r} withActions={search !== ''} onNavigate={navigate} />
          ))}
        </CommandGroup>
      ) : null}
    </>
  );
}

/** The repo page tabs offered under a matching repo while searching (N4), in tab order. */
const TAB_ACTIONS: { tab: Exclude<RepoTab, 'summary'>; icon: Icon }[] = [
  { tab: 'quality', icon: Like1 },
  { tab: 'health', icon: Code1 },
  { tab: 'flow', icon: Timer1 },
  { tab: 'settings', icon: Setting2 },
];

/** One repo (its 30-day average on the right) and, while searching, its pull requests and tabs. */
function RepoItems({
  repo,
  withActions,
  onNavigate,
}: {
  repo: Pick<RepoRowDto, 'id' | 'fullName' | 'name' | 'avgScore'>;
  withActions: boolean;
  onNavigate: (href: string) => void;
}) {
  return (
    <>
      <CommandItem value={`repo ${repo.fullName}`} onSelect={() => onNavigate(repoPageHref(repo.id))}>
        <Category2 className="size-4" />
        <span className="min-w-0 flex-1 truncate">{repo.fullName}</span>
        {repo.avgScore !== null ? (
          <>
            <span aria-hidden="true" className="shrink-0">
              <ScoreBadge score={repo.avgScore} className="scale-75" />
            </span>
            <span className="sr-only">Average score over 30 days: {repo.avgScore}</span>
          </>
        ) : null}
      </CommandItem>
      {withActions ? (
        <>
          <CommandItem
            value={`repo ${repo.fullName} pull requests`}
            onSelect={() => onNavigate(`/prs?repo=${encodeURIComponent(repo.id)}`)}
            className="pl-8"
          >
            <Hierarchy className="size-4" />
            <span className="min-w-0 flex-1 truncate">Pull requests</span>
            <span className="shrink-0 font-mono text-xs text-muted-foreground">{repo.name}</span>
          </CommandItem>
          {TAB_ACTIONS.map(({ tab, icon: TabIcon }) => (
            <CommandItem
              key={tab}
              value={`repo ${repo.fullName} ${REPO_TAB_LABELS[tab].toLowerCase()}`}
              onSelect={() => onNavigate(repoPageHref(repo.id, { tab }))}
              className="pl-8"
            >
              <TabIcon className="size-4" />
              <span className="min-w-0 flex-1 truncate">{REPO_TAB_LABELS[tab]}</span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">{repo.name}</span>
            </CommandItem>
          ))}
        </>
      ) : null}
    </>
  );
}
