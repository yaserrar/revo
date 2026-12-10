import { OverviewQuerySchema } from '~/schemas/overview';
import { route } from '~/server/http/route';
import { overviewService } from '~/server/modules/overview/overview.service';

export const GET = route({ query: OverviewQuerySchema }, async ({ access, query }) =>
  overviewService.get(await access.repoIds(), query.range),
);
