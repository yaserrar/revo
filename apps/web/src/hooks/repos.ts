import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qk } from '~/lib/query-keys';
import type { RepoSettingsBody } from '~/schemas/repo-settings';
import { reposApi } from '~/services/api/repos';
import type { ReposDto, RepoSettingsPageDto } from '~/types/repo';

export const useRepos = () => useQuery({ queryKey: qk.repos.list(), queryFn: reposApi.list });

export const useRepoSettings = (id: string) =>
  useQuery({ queryKey: qk.repos.settings(id), queryFn: () => reposApi.settings(id) });

/**
 * Saves settings; the Repos table's switch updates optimistically. The settings
 * page takes the saved values from the response instead of refetching, so a
 * refetch never lands on a form the user is editing again. Silent: each caller
 * toasts its own error, so the settings page can keep it clear of its save bar.
 */
export const useUpdateRepoSettings = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RepoSettingsBody) => reposApi.updateSettings(id, body),
    meta: { silent: true },
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: qk.repos.list() });
      const previous = qc.getQueryData<ReposDto>(qk.repos.list());
      if (previous && body.enabled !== undefined) {
        qc.setQueryData<ReposDto>(qk.repos.list(), {
          ...previous,
          items: previous.items.map((r) => (r.id === id ? { ...r, enabled: body.enabled! } : r)),
        });
      }
      return { previous };
    },
    onError: (_err, _body, ctx) => {
      if (ctx?.previous) qc.setQueryData(qk.repos.list(), ctx.previous);
    },
    onSuccess: (settings) => {
      qc.setQueryData<RepoSettingsPageDto>(qk.repos.settings(id), (page) =>
        page
          ? {
              ...page,
              repo: { ...page.repo, enabled: settings.enabled },
              settings,
              budget: {
                ...page.budget,
                budgetUsd: settings.monthlyBudgetUsd,
                reached: page.budget.spentUsd >= settings.monthlyBudgetUsd,
              },
            }
          : page,
      );
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk.repos.list() });
      void qc.invalidateQueries({ queryKey: qk.repos.detail(id) });
      void qc.invalidateQueries({ queryKey: qk.overview() });
      void qc.invalidateQueries({ queryKey: qk.prs.all() });
      void qc.invalidateQueries({ queryKey: qk.status() });
    },
  });
};
