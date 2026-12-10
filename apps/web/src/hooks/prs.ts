import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PullRequestListQueryInput } from '@revo/shared';
import { qk } from '~/lib/query-keys';
import { prsApi } from '~/services/api/prs';
import type { PullRequestDetailDto } from '~/types/pull-request';

export const usePullRequests = (q: PullRequestListQueryInput, enabled = true) =>
  useQuery({
    queryKey: qk.prs.list(q),
    queryFn: () => prsApi.list(q),
    placeholderData: keepPreviousData,
    enabled,
  });

export const usePullRequestFilters = () =>
  useQuery({ queryKey: qk.prs.filters(), queryFn: prsApi.filters, staleTime: 5 * 60_000 });

/** How often the PR page asks again while its latest review is queued or running. */
const IN_FLIGHT_POLL_MS = 5_000;
/** A stalled review (spec F9) can still finish late (busy worker, retries): check now and then. */
const STALLED_POLL_MS = 60_000;

type InFlight = 'moving' | 'stalled' | null;

function inFlight(data: PullRequestDetailDto | undefined): InFlight {
  const latest = data?.reviews[0];
  if (!latest || (latest.status !== 'queued' && latest.status !== 'running')) return null;
  return latest.stale ? 'stalled' : 'moving';
}

/**
 * PR detail. Polls every 5 s while the latest review is queued or running;
 * once it has stalled, every 60 s and when the window regains focus, so a late
 * result still replaces the stalled panel.
 */
export const usePullRequest = (id: string) =>
  useQuery({
    queryKey: qk.prs.detail(id),
    queryFn: () => prsApi.detail(id),
    refetchInterval: (query) => {
      const state = inFlight(query.state.data);
      return state === 'moving' ? IN_FLIGHT_POLL_MS : state === 'stalled' ? STALLED_POLL_MS : false;
    },
    refetchOnWindowFocus: (query) => inFlight(query.state.data) === 'stalled',
  });

export const useReviewAgain = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => prsApi.reviewAgain(id),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.prs.detail(id) }),
  });
};
