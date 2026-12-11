import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { RepoCheckBody, RepoCheckMove } from '@revo/shared';
import { qk } from '~/lib/query-keys';
import { checksApi } from '~/services/api/checks';
import type { ChecksListDto } from '~/types/rules-checks';

export const useChecks = (repoId: string) =>
  useQuery({ queryKey: qk.checks(repoId), queryFn: () => checksApi.list(repoId) });

function invalidateChecks(qc: QueryClient, repoId: string) {
  void qc.invalidateQueries({ queryKey: qk.checks(repoId) });
  void qc.invalidateQueries({ queryKey: qk.repoInsights.all(repoId) });
}

export type CheckSave = { checkId: string | null; body: RepoCheckBody };

/** Add (`checkId: null`) or edit a check from the dialog. Silent: the dialog shows the error. */
export const useSaveCheck = (repoId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ checkId, body }: CheckSave) =>
      checkId ? checksApi.update(repoId, checkId, body) : checksApi.create(repoId, body),
    meta: { silent: true },
    onSettled: () => invalidateChecks(qc, repoId),
  });
};

/** Moves a check up or down, optimistic. */
export const useMoveCheck = (repoId: string) => {
  const qc = useQueryClient();
  const key = qk.checks(repoId);
  return useMutation({
    mutationFn: ({ checkId, direction }: { checkId: string } & RepoCheckMove) =>
      checksApi.update(repoId, checkId, { direction }),
    onMutate: async ({ checkId, direction }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<ChecksListDto>(key);
      qc.setQueryData<ChecksListDto>(key, (d) => {
        if (!d) return d;
        const items = [...d.items];
        const from = items.findIndex((c) => c.id === checkId);
        const to = direction === 'up' ? from - 1 : from + 1;
        if (from === -1 || to < 0 || to >= items.length) return d;
        [items[from], items[to]] = [items[to]!, items[from]!];
        return { ...d, items: items.map((c, position) => ({ ...c, position })) };
      });
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
    },
    onSettled: () => invalidateChecks(qc, repoId),
  });
};

export const useDeleteCheck = (repoId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (checkId: string) => checksApi.remove(repoId, checkId),
    onSettled: () => invalidateChecks(qc, repoId),
  });
};
