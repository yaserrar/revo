import { canEditRepoSettings, DigestTestBodySchema, IdParamsSchema } from '@revo/shared';
import { forbidden } from '~/server/http/errors';
import { assertRateLimit, RATE_LIMITS } from '~/server/http/rate-limit';
import { route } from '~/server/http/route';
import { digestService } from '~/server/modules/digest/digest.service';

/** "Send a test" (202): one test digest on the saved channel. Limited per user AND repo. */
export const POST = route(
  { params: IdParamsSchema, body: DigestTestBodySchema, status: 202 },
  async ({ access, user, params, body }) => {
    if (!canEditRepoSettings(await access.permission(params.id)))
      throw forbidden('Sending a test digest needs the Maintain or Admin role on GitHub.');
    const limit = RATE_LIMITS.digestTest;
    assertRateLimit(`digestTest:${user.id}:${params.id}`, limit.max, limit.windowMs);
    return digestService.sendTest(params.id, body.email, user.id);
  },
);
