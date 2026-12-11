import { canEditRepoSettings, DigestSettingsBodySchema, IdParamsSchema } from '@revo/shared';
import { forbidden } from '~/server/http/errors';
import { route } from '~/server/http/route';
import { digestService } from '~/server/modules/digest/digest.service';

/** Weekly digest settings (spec 4.9). Read access sees them; the Slack URL never comes back. */
export const GET = route({ params: IdParamsSchema }, async ({ access, params }) => {
  const permission = await access.permission(params.id);
  return digestService.get(params.id, canEditRepoSettings(permission));
});

export const PUT = route(
  { params: IdParamsSchema, body: DigestSettingsBodySchema, rateLimit: 'mutation' },
  async ({ access, user, params, body }) => {
    if (!canEditRepoSettings(await access.permission(params.id)))
      throw forbidden('Changing the digest needs the Maintain or Admin role on GitHub.');
    return digestService.update(params.id, body, user.login);
  },
);
