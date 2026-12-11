import type { OwnershipDepth } from '@revo/shared';
import type { CodeHealthDto, RefreshQueuedDto } from '~/types/code-health';
import { api } from './client';

export const codeHealthApi = {
  get: (repoId: string, depth: OwnershipDepth) =>
    api.get<CodeHealthDto>(`/repos/${repoId}/health`, { depth }),
  refresh: (repoId: string) => api.post<RefreshQueuedDto>(`/repos/${repoId}/refresh`),
};
