import { route } from '~/server/http/route';
import {
  CheckParamsSchema,
  CheckPatchBodySchema,
  checksService,
} from '~/server/modules/checks/checks.service';

/** Edit a check, or move it up or down (Maintain or Admin). */
export const PATCH = route(
  { params: CheckParamsSchema, body: CheckPatchBodySchema, rateLimit: 'mutation' },
  async ({ access, params, body }) =>
    checksService.update(params.id, params.checkId, await access.permission(params.id), body),
);

/** Delete a check (Maintain or Admin). */
export const DELETE = route(
  { params: CheckParamsSchema, rateLimit: 'mutation' },
  async ({ access, params }) => {
    await checksService.remove(params.id, params.checkId, await access.permission(params.id));
  },
);
