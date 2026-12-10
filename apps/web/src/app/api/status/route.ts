import { route } from '~/server/http/route';
import { statusService } from '~/server/modules/status/status.service';

export const GET = route({}, async ({ user, access }) => statusService.get(user.id, await access.repoIds()));
