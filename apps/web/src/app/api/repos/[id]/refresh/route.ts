import { canEditRepoSettings, IdParamsSchema } from '@revo/shared';
import { forbidden } from '~/server/http/errors';
import { assertRateLimit, RATE_LIMITS } from '~/server/http/rate-limit';
import { route } from '~/server/http/route';
import { codeHealthService } from '~/server/modules/code-health/code-health.service';

/**
 * "Refresh now" (spec 4.5): queues a snapshot of today and a scan (202). Needs
 * Maintain or Admin; limited per user AND repo, so one busy repo never blocks another.
 */
export const POST = route({ params: IdParamsSchema, status: 202 }, async ({ access, user, params }) => {
  if (!canEditRepoSettings(await access.permission(params.id)))
    throw forbidden('Refreshing needs the Maintain or Admin role on GitHub.');
  const limit = RATE_LIMITS.repoRefresh;
  assertRateLimit(`repoRefresh:${user.id}:${params.id}`, limit.max, limit.windowMs);
  return codeHealthService.refresh(params.id);
});
