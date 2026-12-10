'use client';

import { useEffect, useRef } from 'react';
import { ErrorState } from '~/components/shared/error-state';
import { Skeleton } from '~/components/ui/skeleton';
import { useRepoSettings } from '~/hooks/repos';
import { formatDateTime } from '~/lib/format';
import { ApiError } from '~/services/api/client';
import { RepoSettingsForm } from './repo-settings-form';

/**
 * `#budget` links (budget banners, `/repos/<id>/settings#budget`) land before the
 * settings have loaded; once they are there, scroll to section 07, once per visit.
 */
function useScrollToBudgetOnce(ready: boolean) {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    if (window.location.hash !== '#budget') return;
    requestAnimationFrame(() => document.getElementById('budget')?.scrollIntoView({ block: 'start' }));
  }, [ready]);
}

/**
 * The Settings tab of the repo page (spec N1): every repo setting, with the
 * unsaved-changes guard and kept drafts (F17). No page header and no back link:
 * the repo page around it has both.
 */
export function RepoSettingsTab({ repoId }: { repoId: string }) {
  const { data, isPending, isError, error, refetch } = useRepoSettings(repoId);
  useScrollToBudgetOnce(data !== undefined);

  if (isPending)
    return (
      <div aria-busy="true" aria-label="Loading settings" className="space-y-8">
        <Skeleton className="h-4 w-80 max-w-full" />
        <Skeleton className="h-64 rounded-3xl" />
        <Skeleton className="h-48 rounded-3xl" />
      </div>
    );
  if (isError) {
    const missing = error instanceof ApiError && error.status === 404;
    return (
      <ErrorState
        title={missing ? 'Repo not found' : 'The settings did not load'}
        message={missing ? 'It does not exist, or you cannot access it on GitHub.' : undefined}
        error={missing ? undefined : error}
        onRetry={missing ? undefined : () => void refetch()}
      />
    );
  }

  return (
    <>
      <p className="mb-2 text-sm text-pretty text-muted-foreground">
        Changes apply to the next review. Reviews already posted keep the settings they ran with.{' '}
        <span className="font-mono text-xs whitespace-nowrap">
          Saved {formatDateTime(data.settings.updatedAt)}
        </span>
      </p>
      <RepoSettingsForm page={data} />
    </>
  );
}
