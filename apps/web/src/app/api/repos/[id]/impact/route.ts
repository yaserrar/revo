import { IdParamsSchema, RangeQuerySchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { repoInsightsService } from '~/server/modules/repo-insights/repo-insights.service';

/** Review quality tab: the impact equation, live votes, precision per snapshot day and rule days. Another user's repo answers 404. */
export const GET = route(
  { params: IdParamsSchema, query: RangeQuerySchema },
  async ({ access, params, query }) =>
    repoInsightsService.impact(params.id, await access.repoIds(), query.range),
);
