import { describe, expect, it } from 'vitest';
import {
  addRecipients,
  digestFormSchema,
  restorableDigestDraft,
  toBody,
  type DigestFormValues,
} from './digest-form';

const values = (over: Partial<DigestFormValues> = {}): DigestFormValues => ({
  enabled: true,
  channel: 'email',
  recipients: ['maya@example.com'],
  weekday: 1,
  slackWebhookUrl: '',
  ...over,
});

const messages = (slackSaved: boolean, v: DigestFormValues) => {
  const result = digestFormSchema(slackSaved).safeParse(v);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('digestFormSchema', () => {
  it('needs an address for an enabled email digest, nothing when off', () => {
    expect(messages(false, values({ recipients: [] }))).toEqual([
      'recipients: Add at least one email address.',
    ]);
    expect(messages(false, values({ recipients: [], enabled: false }))).toEqual([]);
  });

  it('needs a typed or saved webhook for Slack, and a URL when one is typed', () => {
    expect(messages(false, values({ channel: 'slack' }))).toEqual([
      'slackWebhookUrl: Add a Slack webhook URL.',
    ]);
    expect(messages(true, values({ channel: 'slack' }))).toEqual([]);
    expect(messages(false, values({ channel: 'slack', slackWebhookUrl: 'hooks.slack.com' }))).toEqual([
      'slackWebhookUrl: Enter the full webhook URL.',
    ]);
  });
});

describe('toBody', () => {
  it('sends the webhook only when one is typed', () => {
    expect(toBody(values())).not.toHaveProperty('slackWebhookUrl');
    expect(toBody(values({ slackWebhookUrl: ' https://hooks.slack.com/services/a ' })).slackWebhookUrl).toBe(
      'https://hooks.slack.com/services/a',
    );
  });
});

describe('restorableDigestDraft', () => {
  it('lays the edited fields over the values saved now', () => {
    const base = values();
    const draft = { base, values: values({ weekday: 4 }) };
    // Saved elsewhere meanwhile: recipients changed, the weekday edit stays.
    const saved = values({ recipients: ['a@example.com'] });
    expect(restorableDigestDraft(draft, saved)).toEqual({ ...saved, weekday: 4 });
  });

  it('drops an invalid draft and one that changes nothing', () => {
    expect(restorableDigestDraft({ nope: true }, values())).toBeNull();
    expect(restorableDigestDraft({ base: values(), values: values() }, values())).toBeNull();
  });
});

describe('addRecipients', () => {
  it('adds lowercased addresses typed with commas or spaces', () => {
    expect(addRecipients(['a@example.com'], 'B@example.com, c@example.com')).toEqual({
      recipients: ['a@example.com', 'b@example.com', 'c@example.com'],
      error: null,
      rest: '',
    });
  });

  it('stops at an invalid address or a repeat and keeps the rest', () => {
    expect(addRecipients([], 'a@example.com nope d@example.com')).toEqual({
      recipients: ['a@example.com'],
      error: 'Enter a valid email address.',
      rest: 'nope, d@example.com',
    });
    expect(addRecipients(['a@example.com'], 'A@example.com')).toMatchObject({
      error: 'a@example.com is already in the list.',
    });
  });

  it('stops at 10 addresses', () => {
    const ten = Array.from({ length: 10 }, (_, i) => `p${i}@example.com`);
    expect(addRecipients(ten, 'x@example.com')).toMatchObject({
      recipients: ten,
      error: 'At most 10 addresses.',
      rest: 'x@example.com',
    });
  });
});
