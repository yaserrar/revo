import type { RepoPageDto } from '~/types/repo-page';
import { api } from './client';

export const repoPageApi = {
  get: (id: string) => api.get<RepoPageDto>(`/repos/${id}`),
};
