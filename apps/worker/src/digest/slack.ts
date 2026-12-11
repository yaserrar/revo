import type { SlackMessage } from '@revo/shared';
import { RetryableError } from '../insights/errors';

export const SLACK_TIMEOUT_MS = 10_000;

/** Slack refused the message for good (bad or revoked webhook, archived channel): no retry. */
export class SlackRefusedError extends Error {
  constructor(readonly status: number) {
    super(`Slack refused the digest (HTTP ${status}). Check the webhook in the digest settings.`);
    this.name = 'SlackRefusedError';
  }
}

/**
 * Posts a digest to a Slack incoming webhook (spec 4.9), 10 s timeout. 429
 * and 5xx are retryable; other non-2xx answers are a SlackRefusedError.
 * Error texts never contain the URL (it is a secret).
 */
export async function postSlackDigest(http: typeof fetch, url: string, message: SlackMessage): Promise<void> {
  let res: Response;
  try {
    res = await http(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
    });
  } catch (err) {
    const reason =
      err instanceof Error && err.name === 'TimeoutError'
        ? `no answer in ${SLACK_TIMEOUT_MS / 1000} s`
        : 'the connection failed';
    throw new RetryableError(`Could not reach Slack: ${reason}.`);
  }
  // Drain the body so the connection is released.
  await res.text().catch(() => '');
  if (res.ok) return;
  if (res.status === 429 || res.status >= 500)
    throw new RetryableError(`Slack is unavailable (HTTP ${res.status}); trying again later.`);
  throw new SlackRefusedError(res.status);
}
