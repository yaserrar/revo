import type { DigestSettingsBody, DigestTestBody, UnsubscribeBody } from '@revo/shared';
import type { DigestPreviewDto, DigestSettingsDto, DigestTestQueuedDto } from '~/types/digest';
import { api } from './client';

export const digestApi = {
  get: (repoId: string) => api.get<DigestSettingsDto>(`/repos/${repoId}/digest`),
  update: (repoId: string, body: DigestSettingsBody) =>
    api.put<DigestSettingsDto>(`/repos/${repoId}/digest`, body),
  removeSlackWebhook: (repoId: string) =>
    api.delete<DigestSettingsDto>(`/repos/${repoId}/digest/slack-webhook`),
  preview: (repoId: string) => api.get<DigestPreviewDto>(`/repos/${repoId}/digest/preview`),
  sendTest: (repoId: string, body: DigestTestBody) =>
    api.post<DigestTestQueuedDto>(`/repos/${repoId}/digest/test`, body),
  unsubscribe: (body: UnsubscribeBody) => api.post<void>('/digest/unsubscribe', body),
};
