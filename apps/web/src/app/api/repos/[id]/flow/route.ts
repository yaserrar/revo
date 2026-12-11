import { IdParamsSchema, RangeQuerySchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { repoInsightsService } from '~/server/modules/repo-insights/repo-insights.service';

/** Flow tab: first human review, merge, PR sizes, opened and merged per bucket, stale PRs. Another user's repo answers 404. */
export const GET = route(
  { params: IdParamsSchema, query: RangeQuerySchema },
  async ({ access, params, query }) =>
    repoInsightsService.flow(params.id, await access.repoIds(), query.range),
);
