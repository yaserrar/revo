import { IdParamsSchema, RangeQuerySchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { repoInsightsService } from '~/server/modules/repo-insights/repo-insights.service';

/** Summary tab: impact hero, tiles with live deltas and snapshot sparklines, needs attention. Another user's repo answers 404. */
export const GET = route(
  { params: IdParamsSchema, query: RangeQuerySchema },
  async ({ access, params, query }) =>
    repoInsightsService.summary(params.id, await access.repoIds(), query.range),
);
