import { describe, expect, it } from 'vitest';
import { DEFAULT_REPO_SETTINGS } from '@revo/shared';
import {
  globError,
  changedFields,
  restorableDraft,
  RepoSettingsBodySchema,
  RepoSettingsFormSchema,
  settingsFormKey,
  type RepoSettingsFormValues,
} from './repo-settings';

describe('globError', () => {
  it('accepts usual patterns', () => {
    for (const p of ['docs/**', '**/*.generated.ts', 'src/{a,b}/*.ts', 'fixtures/[0-9]*.json', 'README.md']) {
      expect(globError(p), p).toBeNull();
    }
  });
  it('explains what is wrong', () => {
    expect(globError('')).toMatch(/Enter/);
    expect(globError('/abs/**')).toMatch(/relative/);
    expect(globError('my docs/**')).toMatch(/spaces/);
    expect(globError('src\\**')).toMatch(/forward/);
    expect(globError('../secrets/**')).toMatch(/above/);
    expect(globError('src/{a,b/*.ts')).toMatch(/Unbalanced/);
    expect(globError('src/]a[')).toMatch(/Unbalanced/);
    expect(globError('src/***')).toMatch(/\*\*/);
    expect(globError('x'.repeat(201))).toMatch(/200/);
  });
});

describe('RepoSettingsFormSchema', () => {
  it('accepts the defaults', () => {
    expect(RepoSettingsFormSchema.safeParse(DEFAULT_REPO_SETTINGS).success).toBe(true);
  });
  it('flags the bad glob and duplicates by index', () => {
    const result = RepoSettingsFormSchema.safeParse({
      ...DEFAULT_REPO_SETTINGS,
      ignoreGlobs: ['docs/**', '/root', 'docs/**'],
    });
    expect(result.success).toBe(false);
    const paths = result.error!.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['ignoreGlobs.1', 'ignoreGlobs.2']));
  });
  it('enforces the 2,000-character instructions and at least one category', () => {
    expect(
      RepoSettingsFormSchema.safeParse({ ...DEFAULT_REPO_SETTINGS, instructions: 'x'.repeat(2001) }).success,
    ).toBe(false);
    expect(RepoSettingsFormSchema.safeParse({ ...DEFAULT_REPO_SETTINGS, categories: [] }).success).toBe(
      false,
    );
  });
});

describe('RepoSettingsBodySchema', () => {
  it('accepts a partial update', () => {
    expect(RepoSettingsBodySchema.parse({ enabled: false })).toEqual({ enabled: false });
    expect(RepoSettingsBodySchema.parse({ monthlyBudgetUsd: 0 })).toEqual({ monthlyBudgetUsd: 0 });
  });
  it('rejects an empty body, unknown models and bad globs', () => {
    expect(RepoSettingsBodySchema.safeParse({}).success).toBe(false);
    expect(RepoSettingsBodySchema.safeParse({ model: 'gpt-5' }).success).toBe(false);
    expect(RepoSettingsBodySchema.safeParse({ ignoreGlobs: ['/etc/**'] }).success).toBe(false);
  });
});

describe('settings drafts', () => {
  const saved: RepoSettingsFormValues = RepoSettingsFormSchema.parse(DEFAULT_REPO_SETTINGS);

  it('keys the draft by repo', () => {
    expect(settingsFormKey('repo_1')).toBe('settings:repo_1');
  });

  it('restores the edited fields of a valid draft', () => {
    const values = { ...saved, threshold: 82, ignoreGlobs: ['docs/**'] };
    expect(restorableDraft({ base: saved, values }, saved)).toEqual(values);
  });

  it('keeps settings saved elsewhere after the draft was taken', () => {
    // Threshold edited here, then reviews paused from /repos and the model changed in another tab.
    const draft = { base: saved, values: { ...saved, threshold: 82 } };
    const now = { ...saved, enabled: false, model: 'claude-haiku-5-5' as const };
    expect(restorableDraft(draft, now)).toEqual({ ...now, threshold: 82 });
    // An edit that the saved values caught up with is not a change any more.
    expect(restorableDraft(draft, { ...now, threshold: 82 })).toBeNull();
  });

  it('drops a missing, invalid or unchanged draft', () => {
    expect(restorableDraft(undefined, saved)).toBeNull();
    expect(restorableDraft(null, saved)).toBeNull();
    expect(
      restorableDraft({ base: saved, values: { ...saved, monthlyBudgetUsd: Number.NaN } }, saved),
    ).toBeNull();
    expect(
      restorableDraft({ base: saved, values: { ...saved, ignoreGlobs: ['/abs/**'] } }, saved),
    ).toBeNull();
    expect(restorableDraft({ ...saved, threshold: 82 }, saved)).toBeNull();
    expect(restorableDraft('not settings', saved)).toBeNull();
    // Same values in another key order are not a change.
    const reordered = Object.fromEntries(Object.entries(saved).reverse());
    expect(restorableDraft({ base: saved, values: reordered }, saved)).toBeNull();
  });
});

describe('changedFields', () => {
  const saved: RepoSettingsFormValues = RepoSettingsFormSchema.parse(DEFAULT_REPO_SETTINGS);

  it('returns only the fields that differ, arrays by content', () => {
    expect(changedFields(saved, saved)).toEqual({});
    expect(changedFields({ ...saved, threshold: 60, ignoreGlobs: ['docs/**'] }, saved)).toEqual({
      threshold: 60,
      ignoreGlobs: ['docs/**'],
    });
    expect(changedFields({ ...saved, categories: [...saved.categories] }, saved)).toEqual({});
  });
});
