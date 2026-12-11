import { digestData } from '@revo/db/insights';
import {
  digestUnsubscribeMessage,
  digestUnsubscribeUrl,
  maskEmail,
  renderDigest,
  slackWebhookAllowed,
  type DigestData,
  type InsightsJobPayload,
} from '@revo/shared';
import type { SecretBox, Signer } from '@revo/shared/secret-box';
import type { InsightsDeps } from '../insights/deps';
import { errorMessage, RetryableError } from '../insights/errors';
import { postSlackDigest, SlackRefusedError } from './slack';
import type { DigestTransport } from './transport';

export type DigestJobPayload = Extract<InsightsJobPayload, { kind: 'digest' }>;

export type DigestDeps = {
  transport: DigestTransport;
  /** Reads the saved Slack webhook; null when the worker has neither TOKEN_ENCRYPTION_KEY nor AUTH_SECRET. */
  secrets: SecretBox | null;
  /** Signs unsubscribe links; null without AUTH_SECRET. */
  signer: Signer | null;
  /** Webhooks on localhost (the mock Slack) are accepted outside production or with REVO_TEST_MODE. */
  allowLocalSlack: boolean;
};

export type DigestJobResult =
  | { status: 'sent'; channel: 'email' | 'slack'; delivered: number; error: string | null }
  | { status: 'skipped'; reason: string };

/** A failure another attempt cannot fix; its message is stored on the delivery and shown in the settings. */
export class DigestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DigestError';
  }
}

const ERROR_MAX = 300;
const KEY_HELP = 'the same TOKEN_ENCRYPTION_KEY or AUTH_SECRET as the web app';
const SIGNER_HELP = 'the same AUTH_SECRET as the web app';

/** The stored, user-facing text of a failed send (never the Slack URL, never code). */
export function deliveryError(err: unknown): string {
  let text: string;
  if (err instanceof DigestError || err instanceof SlackRefusedError || err instanceof RetryableError)
    text = err.message;
  else if (typeof (err as { responseCode?: unknown } | null)?.responseCode === 'number')
    text = `The mail server refused the message: ${(err as { response?: string }).response ?? errorMessage(err)}`;
  else text = `Could not send the digest: ${errorMessage(err)}`;
  return text.length > ERROR_MAX ? `${text.slice(0, ERROR_MAX - 1)}…` : text;
}

type Settings = {
  repoId: string;
  channel: 'email' | 'slack';
  recipients: string[];
  slackWebhookEnc: string | null;
  repo: { fullName: string };
};

function slackUrl(settings: Settings, digest: DigestDeps): string {
  if (!settings.slackWebhookEnc) throw new DigestError('No Slack webhook is saved for this digest.');
  if (!digest.secrets)
    throw new DigestError(`The worker cannot read the saved Slack webhook: give it ${KEY_HELP}.`);
  let url: string;
  try {
    url = digest.secrets.decrypt(settings.slackWebhookEnc);
  } catch {
    throw new DigestError(
      `The saved Slack webhook cannot be read with the worker's key: give it ${KEY_HELP}, or save the webhook again.`,
    );
  }
  if (!slackWebhookAllowed(url, digest.allowLocalSlack))
    throw new DigestError('The saved Slack webhook is not a Slack incoming-webhook URL: save it again.');
  return url;
}

/**
 * Sends one email per address, each with its own unsubscribe link (addresses
 * on the list only: a test sent elsewhere has none). Returns how many went
 * out and why the others did not; throws only when none went out, so a
 * retry never repeats an email someone already got.
 */
async function sendEmails(
  data: DigestData,
  to: string[],
  settings: Settings,
  deps: Pick<InsightsDeps, 'appUrl' | 'digest' | 'log'>,
  week: string,
): Promise<{ delivered: number; error: string | null }> {
  const failures: { to: string; err: unknown }[] = [];
  for (const address of to) {
    const subscribed = settings.recipients.includes(address.toLowerCase());
    if (subscribed && !deps.digest.signer)
      throw new DigestError(
        `Digest emails need ${SIGNER_HELP} on the worker to sign their unsubscribe links.`,
      );
    const unsubscribeUrl =
      subscribed && deps.digest.signer
        ? digestUnsubscribeUrl(
            deps.appUrl,
            settings.repoId,
            address,
            deps.digest.signer.sign(digestUnsubscribeMessage(settings.repoId, address)),
          )
        : null;
    const rendered = renderDigest(data, { unsubscribeUrl });
    try {
      await deps.digest.transport.send(
        {
          to: address,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          slack: rendered.slack,
        },
        { week, repoFullName: settings.repo.fullName },
      );
    } catch (err) {
      deps.log.warn({ repoId: settings.repoId, err: errorMessage(err) }, 'digest email failed');
      failures.push({ to: address, err });
    }
  }
  const first = failures[0];
  if (!first) return { delivered: to.length, error: null };
  if (failures.length === to.length) throw first.err;
  const missed = failures.map((f) => maskEmail(f.to)).join(', ');
  return {
    delivered: to.length - failures.length,
    error: `Not delivered to ${missed}: ${deliveryError(first.err)}`,
  };
}

/**
 * One digest send (spec 4.9): the weekly digest of a repo, or a test.
 * Weekly: skipped when the digest was turned off or this week's digest was
 * already sent (retries and a second worker never send twice). Content from
 * `digestData` (7 complete UTC days ending yesterday) and `renderDigest`,
 * the same as the settings preview. Every attempt writes a DigestDelivery;
 * a weekly attempt also updates `RepoDigest.lastSentAt`/`lastError` (tests
 * leave them alone: the settings read the last test from its delivery).
 * A failed attempt rethrows, and the processor decides on a retry.
 */
export async function runDigestJob(
  payload: DigestJobPayload,
  deps: Pick<InsightsDeps, 'prisma' | 'http' | 'log' | 'appUrl' | 'digest'>,
  now: Date,
): Promise<DigestJobResult> {
  const { prisma, log } = deps;
  const settings = await prisma.repoDigest.findUnique({
    where: { repoId: payload.repoId },
    select: {
      repoId: true,
      enabled: true,
      channel: true,
      recipients: true,
      slackWebhookEnc: true,
      repo: { select: { fullName: true } },
    },
  });
  if (!settings) return skip('the repo or its digest settings are gone');
  const kind = payload.test ? 'test' : 'weekly';
  if (kind === 'weekly') {
    if (!settings.enabled) return skip('the digest is turned off');
    const sent = await prisma.digestDelivery.findFirst({
      where: { repoId: settings.repoId, kind: 'weekly', week: payload.week, status: 'sent' },
      select: { id: true },
    });
    if (sent) return skip('this week was already sent');
  }
  const to =
    settings.channel === 'email'
      ? payload.test
        ? [payload.test.email ?? settings.recipients[0]].filter((a): a is string => Boolean(a))
        : settings.recipients
      : [];
  if (settings.channel === 'email' && to.length === 0 && !payload.test) return skip('no recipients');

  const record = async (status: 'sent' | 'failed', error: string | null) => {
    await prisma.$transaction([
      prisma.digestDelivery.create({
        data: { repoId: settings.repoId, kind, week: payload.week, channel: settings.channel, status, error },
      }),
      ...(kind === 'weekly'
        ? [
            prisma.repoDigest.update({
              where: { repoId: settings.repoId },
              data: status === 'sent' ? { lastSentAt: now, lastError: error } : { lastError: error },
            }),
          ]
        : []),
    ]);
  };

  let outcome: { delivered: number; error: string | null };
  try {
    if (settings.channel === 'email' && to.length === 0)
      throw new DigestError('Add an email address to send the test to.');
    const url = settings.channel === 'slack' ? slackUrl(settings, deps.digest) : null;
    const data = await digestData(prisma, settings.repoId, now, deps.appUrl);
    if (url) {
      await postSlackDigest(deps.http, url, renderDigest(data).slack);
      outcome = { delivered: 1, error: null };
    } else {
      outcome = await sendEmails(data, to, settings, deps, payload.week);
    }
  } catch (err) {
    await record('failed', deliveryError(err));
    throw err;
  }
  await record('sent', outcome.error);
  log.info(
    {
      repoId: settings.repoId,
      kind,
      week: payload.week,
      channel: settings.channel,
      delivered: outcome.delivered,
    },
    'digest sent',
  );
  return { status: 'sent', channel: settings.channel, ...outcome };

  function skip(reason: string): DigestJobResult {
    log.info({ repoId: payload.repoId, week: payload.week, reason }, 'digest skipped');
    return { status: 'skipped', reason };
  }
}
