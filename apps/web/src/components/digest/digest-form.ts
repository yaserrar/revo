/**
 * The digest settings form (spec 4.9): values, validation, the request body,
 * kept drafts and the recipients editor's parsing. Pure (digest-form.test.ts).
 */
import { z } from 'zod';
import {
  DIGEST_CHANNELS,
  DIGEST_MAX_RECIPIENTS,
  DIGEST_RECIPIENTS_MISSING,
  DIGEST_SLACK_MISSING,
  type DigestSettingsBody,
} from '@revo/shared';
import type { DigestSettingsDto } from '~/types/digest';

const EmailSchema = z.email();

export const DigestFormValuesSchema = z.object({
  enabled: z.boolean(),
  channel: z.enum(DIGEST_CHANNELS),
  recipients: z.array(z.string()).max(DIGEST_MAX_RECIPIENTS, `At most ${DIGEST_MAX_RECIPIENTS} addresses`),
  weekday: z.number().int().min(1).max(7),
  /** A new Slack webhook URL; empty keeps the saved one (the field is write-only). */
  slackWebhookUrl: z.string().max(500),
});
export type DigestFormValues = z.infer<typeof DigestFormValuesSchema>;

/** The form's rules: an enabled email digest needs an address, an enabled Slack digest a webhook (typed or saved). */
export function digestFormSchema(slackSaved: boolean) {
  return DigestFormValuesSchema.superRefine((v, ctx) => {
    const url = v.slackWebhookUrl.trim();
    if (url && !z.url().safeParse(url).success)
      ctx.addIssue({ code: 'custom', path: ['slackWebhookUrl'], message: 'Enter the full webhook URL.' });
    if (!v.enabled) return;
    if (v.channel === 'email' && v.recipients.length === 0)
      ctx.addIssue({ code: 'custom', path: ['recipients'], message: DIGEST_RECIPIENTS_MISSING });
    if (v.channel === 'slack' && !url && !slackSaved)
      ctx.addIssue({ code: 'custom', path: ['slackWebhookUrl'], message: DIGEST_SLACK_MISSING });
  });
}

export function toFormValues(s: DigestSettingsDto): DigestFormValues {
  return {
    enabled: s.enabled,
    channel: s.channel,
    recipients: s.recipients,
    weekday: s.weekday,
    slackWebhookUrl: '',
  };
}

/** PUT body: the typed webhook URL only when there is one (absent keeps the saved URL). */
export function toBody(v: DigestFormValues): DigestSettingsBody {
  const url = v.slackWebhookUrl.trim();
  return {
    enabled: v.enabled,
    channel: v.channel,
    recipients: v.recipients,
    weekday: v.weekday,
    ...(url ? { slackWebhookUrl: url } : {}),
  };
}

/** UI store key of a repo's digest form (dirty flag and draft, spec F17). */
export function digestFormKey(repoId: string): string {
  return `digest:${repoId}`;
}

const DigestDraftSchema = z.object({ base: DigestFormValuesSchema, values: DigestFormValuesSchema });
export type DigestDraft = z.infer<typeof DigestDraftSchema>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * A kept draft worth restoring: only the fields the user edited, laid over the
 * values saved now. Null when it is invalid or no longer changes anything.
 */
export function restorableDigestDraft(draft: unknown, saved: DigestFormValues): DigestFormValues | null {
  const parsed = DigestDraftSchema.safeParse(draft);
  if (!parsed.success) return null;
  const { base, values } = parsed.data;
  const restored = { ...saved };
  for (const key of Object.keys(values) as (keyof DigestFormValues)[]) {
    if (!same(values[key], base[key])) Object.assign(restored, { [key]: values[key] });
  }
  return same(restored, saved) ? null : restored;
}

export type RecipientsResult = { recipients: string[]; error: string | null; rest: string };

/**
 * Adds the typed addresses (separated by commas, semicolons or spaces) to the
 * list, lowercased. Stops at the first invalid address, a repeat or the limit:
 * what could not be added stays in `rest` with the reason in `error`.
 */
export function addRecipients(list: readonly string[], typed: string): RecipientsResult {
  const parts = typed
    .split(/[\s,;]+/)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const recipients = [...list];
  for (const [i, email] of parts.entries()) {
    const rest = parts.slice(i).join(', ');
    if (!EmailSchema.safeParse(email).success)
      return { recipients, error: 'Enter a valid email address.', rest };
    if (recipients.includes(email)) return { recipients, error: `${email} is already in the list.`, rest };
    if (recipients.length >= DIGEST_MAX_RECIPIENTS)
      return { recipients, error: `At most ${DIGEST_MAX_RECIPIENTS} addresses.`, rest };
    recipients.push(email);
  }
  return { recipients, error: null, rest: '' };
}
