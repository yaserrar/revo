import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OwnershipDepth } from '@revo/shared';
import { qk } from '~/lib/query-keys';
import { codeHealthApi } from '~/services/api/code-health';

/** Every 5 s while a refresh waits for its scan (spec 4.5). */
export const REFRESH_POLL_MS = 5_000;

/** The Code health tab. Changing the depth keeps the previous folders on screen until the new ones arrive. */
export const useCodeHealth = (repoId: string, depth: OwnershipDepth, poll = false) =>
  useQuery({
    queryKey: qk.repoInsights.health(repoId, depth),
    queryFn: () => codeHealthApi.get(repoId, depth),
    placeholderData: keepPreviousData,
    refetchInterval: poll ? REFRESH_POLL_MS : false,
  });

/** "Refresh now". Silent: the button says what happened (queued, or when it can run again). */
export const useRefreshRepo = (repoId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => codeHealthApi.refresh(repoId),
    meta: { silent: true },
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.repoInsights.all(repoId) }),
  });
};
