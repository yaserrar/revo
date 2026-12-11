import { canEditRepoSettings, IdParamsSchema } from '@revo/shared';
import { forbidden } from '~/server/http/errors';
import { route } from '~/server/http/route';
import { digestService } from '~/server/modules/digest/digest.service';

/** Forgets the saved Slack webhook of the digest. */
export const DELETE = route(
  { params: IdParamsSchema, rateLimit: 'mutation' },
  async ({ access, user, params }) => {
    if (!canEditRepoSettings(await access.permission(params.id)))
      throw forbidden('Changing the digest needs the Maintain or Admin role on GitHub.');
    return digestService.removeSlackWebhook(params.id, user.login);
  },
);
