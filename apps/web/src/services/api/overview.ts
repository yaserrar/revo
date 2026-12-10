import type { InsightRange } from '@revo/shared';
import type { OverviewDto } from '~/types/overview';
import { api } from './client';

export const overviewApi = {
  get: (range: InsightRange) => api.get<OverviewDto>('/overview', { range }),
};
