import type { RepoCheckBody, RepoCheckDto, RepoCheckMove, RepoCheckPatch } from '@revo/shared';
import type { ChecksListDto } from '~/types/rules-checks';
import { api } from './client';

export const checksApi = {
  list: (repoId: string) => api.get<ChecksListDto>(`/repos/${repoId}/checks`),
  create: (repoId: string, body: RepoCheckBody) => api.post<RepoCheckDto>(`/repos/${repoId}/checks`, body),
  update: (repoId: string, checkId: string, patch: RepoCheckPatch | RepoCheckMove) =>
    api.patch<RepoCheckDto>(`/repos/${repoId}/checks/${checkId}`, patch),
  remove: (repoId: string, checkId: string) => api.delete<void>(`/repos/${repoId}/checks/${checkId}`),
};
