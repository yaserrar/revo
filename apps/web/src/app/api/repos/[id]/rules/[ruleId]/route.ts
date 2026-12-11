import { RepoRulePatchSchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { RuleParamsSchema, rulesService } from '~/server/modules/rules/rules.service';

/** Edit, switch on or off (Maintain or Admin); sets `editedAt`. */
export const PATCH = route(
  { params: RuleParamsSchema, body: RepoRulePatchSchema, rateLimit: 'mutation' },
  async ({ access, params, user, body }) =>
    rulesService.update(params.id, params.ruleId, await access.permission(params.id), user, body),
);

/** Delete: Maintain or Admin, or its creator within 24 hours (Undo after a Wrong vote). */
export const DELETE = route(
  { params: RuleParamsSchema, rateLimit: 'mutation' },
  async ({ access, params, user }) => {
    await rulesService.remove(params.id, params.ruleId, await access.permission(params.id), user);
  },
);
