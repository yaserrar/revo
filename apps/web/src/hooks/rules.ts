import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { RepoRuleBody, RepoRulePatch } from '@revo/shared';
import { qk } from '~/lib/query-keys';
import { rulesApi } from '~/services/api/rules';
import type { RulesListDto } from '~/types/rules-checks';

export const useRules = (repoId: string) =>
  useQuery({ queryKey: qk.rules(repoId), queryFn: () => rulesApi.list(repoId) });

/** A rule change moves the list, the repo page numbers and the rule names on review pages. */
function invalidateRules(qc: QueryClient, repoId: string) {
  void qc.invalidateQueries({ queryKey: qk.rules(repoId) });
  void qc.invalidateQueries({ queryKey: qk.repoInsights.all(repoId) });
  void qc.invalidateQueries({ queryKey: ['reviews'] });
}

export type RuleSave = { ruleId: string | null; body: RepoRuleBody };

/** Add (`ruleId: null`) or edit a rule from the dialog. Silent: the dialog shows the error. */
export const useSaveRule = (repoId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ruleId, body }: RuleSave) =>
      ruleId ? rulesApi.update(repoId, ruleId, body) : rulesApi.create(repoId, body),
    meta: { silent: true },
    onSettled: () => invalidateRules(qc, repoId),
  });
};

/**
 * Switches a rule on or off (also "Turn on" for a suggestion), optimistic. A
 * person's switch is an edit, so the rule leaves the suggestions group.
 */
export const useToggleRule = (repoId: string) => {
  const qc = useQueryClient();
  const key = qk.rules(repoId);
  return useMutation({
    mutationFn: ({ ruleId, enabled }: { ruleId: string; enabled: boolean }) =>
      rulesApi.update(repoId, ruleId, { enabled } satisfies RepoRulePatch),
    onMutate: async ({ ruleId, enabled }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<RulesListDto>(key);
      qc.setQueryData<RulesListDto>(key, (d) =>
        d
          ? { ...d, items: d.items.map((r) => (r.id === ruleId ? { ...r, enabled, suggested: false } : r)) }
          : d,
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
    },
    onSettled: () => invalidateRules(qc, repoId),
  });
};

/** Deletes a rule (also "Dismiss" for a suggestion and "Undo" after a Wrong vote). */
export const useDeleteRule = (repoId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ruleId: string) => rulesApi.remove(repoId, ruleId),
    onSettled: () => invalidateRules(qc, repoId),
  });
};
