import { githubErrorStatus, isGithubRateLimit } from '@revo/github';

/** A failure worth another attempt (a service answered 429 or 5xx, or could not be reached). */
export class RetryableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'RetryableError';
  }
}

/** Socket and DNS failures of fetch, git and nodemailer: the other side may answer later. */
const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
  // nodemailer
  'ECONNECTION',
  'ESOCKET',
  'EDNS',
]);

/** Prisma: the database could not be reached or timed out. */
const DATABASE_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

function errorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Whether an insights job should be tried again (spec §9 W2-B: network →
 * retry, anything else → BullMQ `UnrecoverableError`). GitHub: rate limits
 * and server errors; fetch: timeouts and socket errors (also as the `cause`
 * of "fetch failed"); SMTP: connection errors and 4xx (temporary) replies;
 * Prisma: connection errors.
 */
export function isRetryable(err: unknown): boolean {
  if (err instanceof RetryableError) return true;
  const status = githubErrorStatus(err);
  if (status !== null) return status >= 500 || isGithubRateLimit(err);
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) return true;
  const code = errorCode(err);
  if (code && (NETWORK_CODES.has(code) || DATABASE_CODES.has(code))) return true;
  const smtpReply = (err as { responseCode?: unknown } | null)?.responseCode;
  if (typeof smtpReply === 'number') return smtpReply >= 400 && smtpReply < 500;
  if (err instanceof Error && err.cause !== undefined && err.cause !== err) return isRetryable(err.cause);
  return false;
}

/** The error's message, for logs and stored errors (never a URL with a secret: callers word their own). */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
