import { IdParamsSchema, RangeQuerySchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { repoInsightsService } from '~/server/modules/repo-insights/repo-insights.service';

/** Daily snapshot points of the window (that range's values and the point-in-time ones). Another user's repo answers 404. */
export const GET = route(
  { params: IdParamsSchema, query: RangeQuerySchema },
  async ({ access, params, query }) =>
    repoInsightsService.snapshots(params.id, await access.repoIds(), query.range),
);
