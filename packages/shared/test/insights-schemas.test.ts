import { describe, expect, it } from 'vitest';
import {
  CodeScanDataSchema,
  DigestSettingsBodySchema,
  digestSlackMissing,
  ImpactFindingsQuerySchema,
  RangeQuerySchema,
  RepoCheckBodySchema,
  RepoCheckMoveSchema,
  RepoRuleBodySchema,
  RepoSnapshotDataSchema,
  slackWebhookAllowed,
  snapshotPointsNeeded,
  type WindowValues,
} from '../src';

const values: WindowValues = {
  avgScore: 81.5,
  reviewRuns: 12,
  prsReviewed: 8,
  precision: { useful: 9, wrong: 1, rate: 0.9 },
  impact: { found: 10, fixed: 6, dismissed: 1, open: 3, fixRate: 0.6 },
  costUsd: 1.25,
  costPerMergedPrUsd: 0.4,
  mergedPrs: 5,
  flow: { firstReviewMedianH: 3.5, mergeMedianH: null, opened: 9 },
  checks: { failed: 1, warned: 0 },
};

describe('snapshot data', () => {
  it('needs all three ranges and a YYYY-MM-DD day', () => {
    const data = {
      version: 1,
      day: '2026-12-09',
      byRange: { '7d': values, '30d': values, '90d': values },
      stale: 2,
      rules: { enabled: 3, suppressed: 7 },
      deps: null,
      hotspots: { count: 4 },
    };
    expect(RepoSnapshotDataSchema.parse(data)).toEqual(data);
    expect(RepoSnapshotDataSchema.safeParse({ ...data, byRange: { '7d': values } }).success).toBe(false);
    expect(RepoSnapshotDataSchema.safeParse({ ...data, day: '2026-12-9' }).success).toBe(false);
  });

  it('needs 7 points at 7 days and 14 at 30 and 90', () => {
    expect([snapshotPointsNeeded('7d'), snapshotPointsNeeded('30d'), snapshotPointsNeeded('90d')]).toEqual([
      7, 14, 14,
    ]);
  });

  it('code scans keep at most 200 files', () => {
    const file = {
      path: 'a.ts',
      commits: 1,
      lines: 2,
      authors: 1,
      lastChanged: '2026-12-01T00:00:00Z',
      complexity: 1.5,
      score: 0.5,
      quadrant: 'calm',
    };
    const scan = {
      version: 1,
      headSha: 'abc',
      defaultBranch: 'main',
      since: '2026-09-11T00:00:00Z',
      commits: 1,
      truncated: false,
      thresholds: { commits: 1, complexity: 1 },
      files: [file],
      folders: [],
      people: [],
    };
    expect(CodeScanDataSchema.safeParse(scan).success).toBe(true);
    expect(
      CodeScanDataSchema.safeParse({ ...scan, files: Array.from({ length: 201 }, () => file) }).success,
    ).toBe(false);
  });
});

describe('rule and check bodies', () => {
  it('trims the text, validates the glob and empties to null', () => {
    expect(RepoRuleBodySchema.parse({ text: '  Do not report x.  ', pathGlob: '' })).toEqual({
      text: 'Do not report x.',
      pathGlob: null,
    });
    expect(RepoRuleBodySchema.safeParse({ text: 'x', pathGlob: '/abs/**' }).success).toBe(false);
    expect(RepoRuleBodySchema.safeParse({ text: 'x'.repeat(301) }).success).toBe(false);
    expect(RepoRuleBodySchema.safeParse({ text: 'x', category: 'style' }).success).toBe(false);
  });

  it('limits checks to 50 + 2,000 characters and three modes', () => {
    expect(RepoCheckBodySchema.safeParse({ name: 'n', instructions: 'i', mode: 'error' }).success).toBe(true);
    expect(
      RepoCheckBodySchema.safeParse({ name: 'n'.repeat(51), instructions: 'i', mode: 'error' }).success,
    ).toBe(false);
    expect(
      RepoCheckBodySchema.safeParse({ name: 'n', instructions: 'i'.repeat(2001), mode: 'off' }).success,
    ).toBe(false);
    expect(RepoCheckBodySchema.safeParse({ name: 'n', instructions: 'i', mode: 'strict' }).success).toBe(
      false,
    );
    expect(RepoCheckMoveSchema.parse({ direction: 'up' })).toEqual({ direction: 'up' });
  });
});

describe('digest settings', () => {
  const base = { enabled: true, channel: 'email' as const, recipients: ['Maya@Example.com'], weekday: 1 };

  it('lowercases recipients and needs one when email is on', () => {
    expect(DigestSettingsBodySchema.parse(base).recipients).toEqual(['maya@example.com']);
    expect(DigestSettingsBodySchema.safeParse({ ...base, recipients: [] }).success).toBe(false);
    expect(DigestSettingsBodySchema.safeParse({ ...base, enabled: false, recipients: [] }).success).toBe(
      true,
    );
    expect(DigestSettingsBodySchema.safeParse({ ...base, recipients: ['a@b.co', 'A@b.co'] }).success).toBe(
      false,
    );
    expect(
      DigestSettingsBodySchema.safeParse({
        ...base,
        recipients: Array.from({ length: 11 }, (_, i) => `u${i}@b.co`),
      }).success,
    ).toBe(false);
    expect(DigestSettingsBodySchema.safeParse({ ...base, weekday: 8 }).success).toBe(false);
  });

  it('needs a Slack webhook given or saved', () => {
    const slack = DigestSettingsBodySchema.parse({ ...base, channel: 'slack', recipients: [] });
    expect(digestSlackMissing(slack, false)).toBe(true);
    expect(digestSlackMissing(slack, true)).toBe(false);
    expect(
      DigestSettingsBodySchema.safeParse({ ...base, channel: 'slack', slackWebhookUrl: null }).success,
    ).toBe(false);
    expect(slackWebhookAllowed('https://hooks.slack.com/services/T/B/x', false)).toBe(true);
    expect(slackWebhookAllowed('http://localhost:4830/slack/hooks/T/B/x', false)).toBe(false);
    expect(slackWebhookAllowed('http://localhost:4830/slack/hooks/T/B/x', true)).toBe(true);
  });
});

describe('queries', () => {
  it('defaults to 30 days and 10 per page', () => {
    expect(RangeQuerySchema.parse({})).toEqual({ range: '30d' });
    expect(ImpactFindingsQuerySchema.parse({ kind: 'fixed' })).toEqual({
      range: '30d',
      kind: 'fixed',
      take: 10,
    });
    expect(ImpactFindingsQuerySchema.safeParse({ kind: 'fixed', take: '21' }).success).toBe(false);
  });
});
