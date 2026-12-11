import { IdParamsSchema } from '@revo/shared';
import { route } from '~/server/http/route';
import { digestService } from '~/server/modules/digest/digest.service';

/** This week's digest as it would be sent (read access is enough). */
export const GET = route({ params: IdParamsSchema }, async ({ access, params }) => {
  await access.assertRepo(params.id);
  return digestService.preview(params.id);
});
