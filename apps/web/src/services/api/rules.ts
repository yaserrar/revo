import type { RepoRuleBody, RepoRuleDto, RepoRulePatch } from '@revo/shared';
import type { RulesListDto } from '~/types/rules-checks';
import { api } from './client';

export const rulesApi = {
  list: (repoId: string) => api.get<RulesListDto>(`/repos/${repoId}/rules`),
  create: (repoId: string, body: RepoRuleBody) => api.post<RepoRuleDto>(`/repos/${repoId}/rules`, body),
  update: (repoId: string, ruleId: string, patch: RepoRulePatch) =>
    api.patch<RepoRuleDto>(`/repos/${repoId}/rules/${ruleId}`, patch),
  remove: (repoId: string, ruleId: string) => api.delete<void>(`/repos/${repoId}/rules/${ruleId}`),
};
