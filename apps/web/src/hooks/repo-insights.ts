import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ImpactKind, InsightRange } from '@revo/shared';
import { qk } from '~/lib/query-keys';
import { repoInsightsApi } from '~/services/api/repo-insights';

/** Problems per page of the lists behind the equation ("Show more" loads the next). */
export const IMPACT_PAGE_SIZE = 10;

/** The Summary tab; the previous window's data stays on screen while another range loads. */
export const useRepoSummary = (id: string, range: InsightRange) =>
  useQuery({
    queryKey: qk.repoInsights.summary(id, range),
    queryFn: () => repoInsightsApi.summary(id, range),
    placeholderData: keepPreviousData,
  });

/** The Review quality tab's equation and precision chart. */
export const useRepoImpact = (id: string, range: InsightRange) =>
  useQuery({
    queryKey: qk.repoInsights.impact(id, range),
    queryFn: () => repoInsightsApi.impact(id, range),
    placeholderData: keepPreviousData,
  });

/** One list behind the equation, 10 at a time. `enabled` false keeps a closed list from fetching. */
export const useImpactFindings = (id: string, range: InsightRange, kind: ImpactKind, enabled = true) =>
  useInfiniteQuery({
    queryKey: qk.repoInsights.findings(id, range, kind),
    queryFn: ({ pageParam }) =>
      repoInsightsApi.findings(id, { range, kind, cursor: pageParam, take: IMPACT_PAGE_SIZE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });

/** The Flow tab. */
export const useRepoFlow = (id: string, range: InsightRange) =>
  useQuery({
    queryKey: qk.repoInsights.flow(id, range),
    queryFn: () => repoInsightsApi.flow(id, range),
    placeholderData: keepPreviousData,
  });
