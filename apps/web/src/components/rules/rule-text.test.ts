import { describe, expect, it } from 'vitest';
import type { RepoRuleDto } from '@revo/shared';
import { quotedTitle, ruleOrigin, ruleScopeText, ruleUsageText, splitRules } from './rule-text';

const rule = (over: Partial<RepoRuleDto>): RepoRuleDto => ({
  id: 'r1',
  repoId: 'repo',
  text: 'Do not report "Date parsed in the server timezone" (Data) in src/lib/**.',
  category: 'data',
  pathGlob: 'src/lib/**',
  enabled: true,
  source: 'vote',
  note: null,
  sourceFinding: {
    id: 'f1',
    title: 'Date parsed in the server timezone',
    pullRequestId: 'pr1',
    prNumber: 256,
  },
  createdByLogin: 'maya-chen',
  createdAt: '2026-12-03T10:00:00.000Z',
  updatedAt: '2026-12-03T10:00:00.000Z',
  editedAt: null,
  editedBy: null,
  suggested: false,
  appliedCount: 14,
  suppressedCount: 3,
  suppressed30d: 3,
  noisy: false,
  ...over,
});

describe('rule texts', () => {
  it('says where a rule applies', () => {
    expect(ruleScopeText(rule({}))).toBe('Applies to src/lib/** · Data');
    expect(ruleScopeText(rule({ pathGlob: null, category: null }))).toBe('Applies to every file');
    expect(ruleScopeText(rule({ pathGlob: null, category: 'security' }))).toBe(
      'Applies to every file · Security',
    );
  });

  it('counts use with singulars', () => {
    expect(ruleUsageText(rule({}))).toBe('Used in 14 reviews · hid 3 findings');
    expect(ruleUsageText(rule({ appliedCount: 1, suppressedCount: 1 }))).toBe(
      'Used in 1 review · hid 1 finding',
    );
    expect(ruleUsageText(rule({ appliedCount: 0, suppressedCount: 0 }))).toBe(
      'Not used in a review yet · hid 0 findings',
    );
  });

  it('cuts long titles', () => {
    expect(quotedTitle('Short')).toBe('“Short”');
    const cut = quotedTitle('A finding title that is much longer than forty characters');
    expect(cut.length).toBeLessThanOrEqual(42);
    expect(cut.endsWith('…”')).toBe(true);
  });

  it('names the origin of each source', () => {
    const vote = ruleOrigin(rule({}));
    expect(vote.lead).toBe('From');
    expect(vote.pr).toEqual({ id: 'pr1', number: 256 });
    expect(vote.details[0]).toBe('“Date parsed in the server timezone”');
    expect(vote.details.at(-1)).toBe('maya-chen');

    const manual = ruleOrigin(
      rule({
        source: 'manual',
        sourceFinding: { id: null, title: null, pullRequestId: null, prNumber: null },
      }),
    );
    expect(manual).toMatchObject({ lead: 'Added by hand', pr: null });

    const suggestion = ruleOrigin(
      rule({ source: 'github_resolved', enabled: false, suggested: true, createdByLogin: 'jonas-weber' }),
    );
    expect(suggestion).toEqual({
      lead: 'Suggested from a resolved thread on',
      pr: { id: 'pr1', number: 256 },
      details: ['resolved by jonas-weber'],
    });

    const edited = ruleOrigin(rule({ editedAt: '2026-12-05T10:00:00.000Z', editedBy: 'maya-chen' }));
    expect(edited.details.at(-1)).toMatch(/^edited by maya-chen /);
  });

  it('puts suggestions in their own group', () => {
    const groups = splitRules([rule({ id: 'a' }), rule({ id: 'b', suggested: true }), rule({ id: 'c' })]);
    expect(groups.suggested.map((r) => r.id)).toEqual(['b']);
    expect(groups.rules.map((r) => r.id)).toEqual(['a', 'c']);
  });
});
