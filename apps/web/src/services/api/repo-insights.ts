import type { ImpactKind, InsightRange } from '@revo/shared';
import type {
  ImpactFindingsPageDto,
  RepoFlowDto,
  RepoImpactDto,
  RepoSummaryDto,
} from '~/types/repo-insights';
import { api } from './client';

const base = (id: string) => `/repos/${encodeURIComponent(id)}`;

export const repoInsightsApi = {
  summary: (id: string, range: InsightRange) => api.get<RepoSummaryDto>(`${base(id)}/summary`, { range }),
  impact: (id: string, range: InsightRange) => api.get<RepoImpactDto>(`${base(id)}/impact`, { range }),
  findings: (id: string, q: { range: InsightRange; kind: ImpactKind; cursor?: string; take?: number }) =>
    api.get<ImpactFindingsPageDto>(`${base(id)}/findings`, q),
  flow: (id: string, range: InsightRange) => api.get<RepoFlowDto>(`${base(id)}/flow`, { range }),
};
