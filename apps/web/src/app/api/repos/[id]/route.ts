import { IdParamsSchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { repoPageService } from '~/server/modules/repos/repo-page.service';

/** The repo page shell; another user's repo answers 404. */
export const GET = route({ params: IdParamsSchema }, async ({ access, params }) => {
  const permission = await access.permission(params.id);
  return repoPageService.get(params.id, await access.repoIds(), permission);
});
