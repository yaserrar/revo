import { IdParamsSchema, ImpactFindingsQuerySchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { repoInsightsService } from '~/server/modules/repo-insights/repo-insights.service';

/** One page of the fixed, dismissed or open problems behind the equation. Another user's repo answers 404. */
export const GET = route(
  { params: IdParamsSchema, query: ImpactFindingsQuerySchema },
  async ({ access, params, query }) => repoInsightsService.findings(params.id, await access.repoIds(), query),
);
