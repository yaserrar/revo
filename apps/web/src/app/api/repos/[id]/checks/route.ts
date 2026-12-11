import { IdParamsSchema, RepoCheckBodySchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { checksService } from '~/server/modules/checks/checks.service';

/** The repo's custom checks in order (spec 4.7). Read access is enough. */
export const GET = route({ params: IdParamsSchema }, async ({ access, params }) =>
  checksService.list(params.id, await access.permission(params.id)),
);

/** A new check (Maintain or Admin); 422 past 10. */
export const POST = route(
  { params: IdParamsSchema, body: RepoCheckBodySchema, status: 201, rateLimit: 'mutation' },
  async ({ access, params, user, body }) =>
    checksService.create(params.id, await access.permission(params.id), user.login, body),
);
