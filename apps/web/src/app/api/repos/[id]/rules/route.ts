import { IdParamsSchema, RepoRuleBodySchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { rulesService } from '~/server/modules/rules/rules.service';

/** What Revo learned on this repo (spec 4.6). Read access is enough. */
export const GET = route({ params: IdParamsSchema }, async ({ access, params }) =>
  rulesService.list(params.id, await access.permission(params.id)),
);

/** A rule written by hand (Maintain or Admin). */
export const POST = route(
  { params: IdParamsSchema, body: RepoRuleBodySchema, status: 201, rateLimit: 'mutation' },
  async ({ access, params, user, body }) =>
    rulesService.create(params.id, await access.permission(params.id), user, body),
);
