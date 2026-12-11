import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import nodemailer from 'nodemailer';
import type { SlackMessage } from '@revo/shared';
import type { DigestTransportConfig } from '../env';

/** One digest email to one address (each recipient has their own unsubscribe link). */
export type DigestEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** The Slack rendering of the same digest, kept in log files for inspection. */
  slack: SlackMessage;
};

/** Names the log file: `<week>-<owner>-<repo>-email-<timestamp>.json`. */
export type DigestEmailMeta = { week: string; repoFullName: string };

export type DigestTransport = {
  kind: DigestTransportConfig['kind'];
  send(mail: DigestEmail, meta: DigestEmailMeta): Promise<void>;
  close(): void;
};

/** `20261210T081500123Z`: sortable and safe in file names. */
function fileStamp(at: Date): string {
  return at.toISOString().replace(/[-:.]/g, '');
}

/** Writes `<base>.json`, or `<base>-2.json`, `-3`… when the name is taken (two sends in one millisecond). */
async function writeNewFile(dir: string, base: string, content: string): Promise<string> {
  for (let n = 1; ; n += 1) {
    const file = join(dir, `${base}${n === 1 ? '' : `-${n}`}.json`);
    try {
      await writeFile(file, content, { flag: 'wx' });
      return file;
    } catch (err) {
      if ((err as { code?: string }).code !== 'EEXIST') throw err;
    }
  }
}

/**
 * Where digest emails go (spec 4.9): SMTP through nodemailer (`SMTP_URL`,
 * from `DIGEST_FROM`), or `log`, which writes each email as
 * `{ from, to, subject, text, html, slack }` JSON into `DIGEST_LOG_DIR`
 * (the default without SMTP_URL: nothing leaves the machine). Slack digests
 * are posted to their webhook either way.
 */
export function createDigestTransport(
  config: DigestTransportConfig,
  { onWrite }: { onWrite?: (file: string) => void } = {},
): DigestTransport {
  if (config.kind === 'smtp') {
    const mailer = nodemailer.createTransport(config.smtpUrl);
    return {
      kind: 'smtp',
      async send(mail) {
        await mailer.sendMail({
          from: config.from,
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        });
      },
      close: () => mailer.close(),
    };
  }
  return {
    kind: 'log',
    async send(mail, meta) {
      await mkdir(config.dir, { recursive: true });
      const base = `${meta.week}-${meta.repoFullName.replace('/', '-')}-email-${fileStamp(new Date())}`;
      const file = await writeNewFile(
        config.dir,
        base,
        JSON.stringify({ from: config.from, ...mail }, null, 2),
      );
      onWrite?.(file);
    },
    close: () => undefined,
  };
}
