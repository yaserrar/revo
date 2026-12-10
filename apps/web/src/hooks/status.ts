import { useQuery } from '@tanstack/react-query';
import { qk } from '~/lib/query-keys';
import { statusApi } from '~/services/api/status';

/**
 * Why reviews are blocked anywhere the user can see (the banner on every app
 * page). Fresh for a minute; looked at again when the tab regains focus, so a
 * raised budget or a saved key clears the banner without a reload.
 */
export const useAppStatus = () =>
  useQuery({
    queryKey: qk.status(),
    queryFn: statusApi.get,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
