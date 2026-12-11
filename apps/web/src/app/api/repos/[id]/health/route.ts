import { HealthQuerySchema, IdParamsSchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { codeHealthService } from '~/server/modules/code-health/code-health.service';

/** The Code health tab (spec 4.3, 4.4, 4.8); another user's repo answers 404. */
export const GET = route(
  { params: IdParamsSchema, query: HealthQuerySchema },
  async ({ access, params, query }) => {
    const permission = await access.permission(params.id);
    return codeHealthService.get(params.id, await access.repoIds(), permission, query.depth);
  },
);
