import type { AppStatusDto } from '~/types/status';
import { api } from './client';

export const statusApi = {
  get: () => api.get<AppStatusDto>('/status'),
};
