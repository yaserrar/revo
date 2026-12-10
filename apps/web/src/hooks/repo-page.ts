import { useQuery } from '@tanstack/react-query';
import { qk } from '~/lib/query-keys';
import { repoPageApi } from '~/services/api/repo-page';

/** The repo page shell; settings saves invalidate it through the `['repos']` prefix. */
export const useRepoPage = (id: string) =>
  useQuery({ queryKey: qk.repos.detail(id), queryFn: () => repoPageApi.get(id) });
