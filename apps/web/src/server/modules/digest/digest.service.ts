import 'server-only';
import { randomUUID } from 'node:crypto';
import { bigintToNumber, type DigestDelivery, type RepoDigest } from '@revo/db';
import { digestData } from '@revo/db/insights';
import {
  DIGEST_HOUR_UTC,
  DIGEST_SLACK_MISSING,
  digestSlackMissing,
  isoWeek,
  renderDigest,
  slackWebhookAllowed,
  type DigestSettingsBody,
} from '@revo/shared';
import { secretHint } from '@revo/shared/secret-box';
import type { DigestPreviewDto, DigestSettingsDto, DigestTestQueuedDto } from '~/types/digest';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { prisma } from '../../config/prisma';
import { conflict, HttpError, notFound, unprocessable } from '../../http/errors';
import { enqueueInsights } from '../../queue/insights-queue';
import { encryptSecret } from '../../security/crypto';

/** Slack webhooks on localhost (the mock) are accepted outside production and in a production build under test. */
const allowLocalhostWebhook = () => env.NODE_ENV !== 'production' || env.REVO_TEST_MODE;

export const SLACK_URL_REFUSED = 'Use a Slack incoming webhook URL (https://hooks.slack.com/services/…).';

function present(
  row: RepoDigest | null,
  lastTest: DigestDelivery | null,
  canEdit: boolean,
): DigestSettingsDto {
  return {
    enabled: row?.enabled ?? false,
    channel: row?.channel ?? 'email',
    recipients: row?.recipients ?? [],
    weekday: row?.weekday ?? 1,
    hourUtc: DIGEST_HOUR_UTC,
    slack: { saved: Boolean(row?.slackWebhookEnc), hint: row?.slackWebhookHint ?? null },
    lastSentAt: row?.lastSentAt?.toISOString() ?? null,
    lastError: row?.lastError ?? null,
    lastTest: lastTest
      ? { status: lastTest.status, at: lastTest.createdAt.toISOString(), error: lastTest.error }
      : null,
    canEdit,
    saved: row !== null,
  };
}

async function load(repoId: string, canEdit: boolean): Promise<DigestSettingsDto> {
  const [row, lastTest] = await Promise.all([
    prisma.repoDigest.findUnique({ where: { repoId } }),
    prisma.digestDelivery.findFirst({ where: { repoId, kind: 'test' }, orderBy: { createdAt: 'desc' } }),
  ]);
  return present(row, lastTest, canEdit);
}

export const digestService = {
  /** The repo's digest settings (defaults until saved). Access is checked by the caller. */
  get: (repoId: string, canEdit: boolean) => load(repoId, canEdit),

  /**
   * Saves the settings. `slackWebhookUrl`: a new URL is encrypted (only its last
   * 4 characters stay readable), null removes the saved one, absent keeps it.
   */
  async update(repoId: string, body: DigestSettingsBody, login: string): Promise<DigestSettingsDto> {
    const saved = await prisma.repoDigest.findUnique({
      where: { repoId },
      select: { slackWebhookEnc: true },
    });
    if (digestSlackMissing(body, Boolean(saved?.slackWebhookEnc))) throw unprocessable(DIGEST_SLACK_MISSING);
    const url = body.slackWebhookUrl;
    if (url && !slackWebhookAllowed(url, allowLocalhostWebhook())) throw unprocessable(SLACK_URL_REFUSED);
    const slack =
      url === undefined
        ? {}
        : url === null
          ? { slackWebhookEnc: null, slackWebhookHint: null }
          : { slackWebhookEnc: encryptSecret(url), slackWebhookHint: secretHint(url) };
    const fields = {
      enabled: body.enabled,
      channel: body.channel,
      recipients: body.recipients,
      weekday: body.weekday,
      updatedBy: login,
      ...slack,
    };
    await prisma.repoDigest.upsert({
      where: { repoId },
      create: { repoId, ...fields },
      update: fields,
    });
    return load(repoId, true);
  },

  /** Forgets the saved Slack webhook. Refused while the digest is on and goes to Slack. */
  async removeSlackWebhook(repoId: string, login: string): Promise<DigestSettingsDto> {
    const row = await prisma.repoDigest.findUnique({ where: { repoId } });
    if (row?.enabled && row.channel === 'slack')
      throw conflict('Turn the digest off or switch it to email before removing the Slack webhook.');
    if (row?.slackWebhookEnc)
      await prisma.repoDigest.update({
        where: { repoId },
        data: { slackWebhookEnc: null, slackWebhookHint: null, updatedBy: login },
      });
    return load(repoId, true);
  },

  /** This week's digest as the email reads (same window and text as the worker's). */
  async preview(repoId: string, now = new Date()): Promise<DigestPreviewDto> {
    const data = await digestData(prisma, repoId, now, env.APP_URL);
    const { subject, html, text } = renderDigest(data);
    return { subject, html, text };
  },

  /**
   * Queues a test digest on the saved channel: email to `email` (or the first
   * recipient), Slack to the saved webhook. The job records a DigestDelivery
   * of kind `test`, which GET shows as "Last test".
   */
  async sendTest(
    repoId: string,
    email: string | undefined,
    userId: string,
    now = new Date(),
  ): Promise<DigestTestQueuedDto> {
    const repo = await prisma.repo.findUnique({
      where: { id: repoId },
      select: { githubId: true, digest: true },
    });
    if (!repo) throw notFound('Repo');
    const digest = repo.digest;
    if (!digest) throw conflict('Save the digest settings before sending a test.');
    let to: string | undefined;
    if (digest.channel === 'email') {
      to = email?.toLowerCase() ?? digest.recipients[0];
      if (!to) throw unprocessable('Enter the email address to send the test to.');
    } else if (!digest.slackWebhookEnc) {
      throw unprocessable(DIGEST_SLACK_MISSING);
    }
    try {
      return await enqueueInsights(
        {
          kind: 'digest',
          repoId,
          repoGithubId: bigintToNumber(repo.githubId),
          week: isoWeek(now),
          test: { email: to, requestedByUserId: userId },
        },
        randomUUID(),
      );
    } catch (err) {
      logger.error({ err, repoId }, 'test digest could not be queued');
      throw new HttpError(503, 'INTERNAL', 'Revo could not queue the test. Try again in a minute.');
    }
  },

  /** Removes one address from the recipients (public unsubscribe link, already verified). */
  async unsubscribe(repoId: string, email: string): Promise<void> {
    const row = await prisma.repoDigest.findUnique({ where: { repoId }, select: { recipients: true } });
    if (!row) return;
    const recipients = row.recipients.filter((r) => r.toLowerCase() !== email);
    if (recipients.length === row.recipients.length) return;
    await prisma.repoDigest.update({ where: { repoId }, data: { recipients } });
  },

  /** What the public unsubscribe page names: the repo, or null when it is gone. */
  async repoName(repoId: string): Promise<string | null> {
    const repo = await prisma.repo.findUnique({ where: { id: repoId }, select: { fullName: true } });
    return repo?.fullName ?? null;
  },
};
