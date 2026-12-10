import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { InsightRange } from '@revo/shared';
import { qk } from '~/lib/query-keys';
import { overviewApi } from '~/services/api/overview';

export const useOverview = (range: InsightRange) =>
  useQuery({
    queryKey: qk.overview(range),
    queryFn: () => overviewApi.get(range),
    placeholderData: keepPreviousData,
  });
