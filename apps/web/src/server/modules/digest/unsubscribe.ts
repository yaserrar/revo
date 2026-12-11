import 'server-only';
import { decodeUnsubscribeEmail, digestUnsubscribeMessage } from '@revo/shared';
import { createSigner, type Signer } from '@revo/shared/secret-box';
import { env } from '../../config/env';

let signer: Signer | null = null;

/** Created on first use (AUTH_SECRET, the same key the worker signs the links with). */
function digestSigner(): Signer {
  signer ??= createSigner({ authSecret: env.AUTH_SECRET });
  return signer;
}

/**
 * The email address of an unsubscribe link (`r`, `e`, `t`), or null when the
 * address does not decode or the signature does not match (constant time).
 */
export function verifiedUnsubscribeEmail(repoId: string, encodedEmail: string, token: string): string | null {
  const email = decodeUnsubscribeEmail(encodedEmail)?.toLowerCase() ?? null;
  if (!email) return null;
  return digestSigner().verify(digestUnsubscribeMessage(repoId, email), token) ? email : null;
}
