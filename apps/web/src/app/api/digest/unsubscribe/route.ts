import { UnsubscribeBodySchema } from '@revo/shared';
import { badRequest } from '~/server/http/errors';
import { route } from '~/server/http/route';
import { digestService } from '~/server/modules/digest/digest.service';
import { verifiedUnsubscribeEmail } from '~/server/modules/digest/unsubscribe';

/**
 * Public unsubscribe (spec 4.9): the signed link's `r`, `e`, `t` in a POST
 * (never on GET: mail scanners open links). Limited per IP.
 */
export const POST = route(
  { auth: 'public', body: UnsubscribeBodySchema, rateLimit: 'digestUnsubscribe' },
  async ({ body }) => {
    const email = verifiedUnsubscribeEmail(body.r, body.e, body.t);
    if (!email) throw badRequest('This unsubscribe link is not valid.');
    await digestService.unsubscribe(body.r, email);
  },
);
