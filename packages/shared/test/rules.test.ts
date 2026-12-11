import { describe, expect, it } from 'vitest';
import {
  globError,
  normaliseTitle,
  RULE_TEXT_MAX,
  ruleFromFinding,
  ruleMatches,
  rulePathGlob,
  titleSimilarity,
} from '../src';

describe('normaliseTitle', () => {
  it('lowercases and drops punctuation and numbers', () => {
    expect(normaliseTitle('Off-by-one drops page 2 of the export!')).toBe(
      'off by one drops page of the export',
    );
    expect(normaliseTitle('  "parseInt"   without a radix ')).toBe('parseint without a radix');
  });
});

describe('ruleFromFinding', () => {
  it('writes the rule text, folder glob and title key', () => {
    expect(
      ruleFromFinding({
        title: 'Date parsed in the server timezone',
        category: 'data',
        file: 'src/lib/money.ts',
      }),
    ).toEqual({
      text: 'Do not report "Date parsed in the server timezone" (Data) in src/lib/**.',
      category: 'data',
      pathGlob: 'src/lib/**',
      titleKey: 'date parsed in the server timezone',
    });
  });

  it('keeps a root file as its own glob and quotes the note', () => {
    const rule = ruleFromFinding({
      title: 'Secret in code',
      category: 'security',
      file: 'config.ts',
      note: 'Test key.',
    });
    expect(rule.pathGlob).toBe('config.ts');
    expect(rule.text).toBe(
      'Do not report "Secret in code" (Security) in config.ts. The team said: "Test key."',
    );
  });

  it('cuts a long note so the text fits', () => {
    const rule = ruleFromFinding({ title: 'T', category: 'bug', file: 'a/b.ts', note: 'x'.repeat(500) });
    expect(rule.text.length).toBeLessThanOrEqual(RULE_TEXT_MAX);
    expect(rule.text.endsWith('…"')).toBe(true);
  });

  it('rulePathGlob strips ./', () => {
    expect(rulePathGlob('./src/a.ts')).toBe('src/**');
  });
});

describe('ruleMatches', () => {
  const rule = { category: 'data', pathGlob: 'src/lib/**', titleKey: 'date parsed in the server timezone' };
  const finding = { title: 'Date parsed in the server timezone', category: 'data', file: 'src/lib/promo.ts' };

  it('matches the same problem in the same folder', () => {
    expect(ruleMatches(rule, finding)).toBe(true);
    expect(
      ruleMatches(rule, { ...finding, title: 'Date parsed in server timezone', file: 'src/lib/x/y.ts' }),
    ).toBe(true);
  });

  it('refuses other categories, folders, titles and disabled rules', () => {
    expect(ruleMatches(rule, { ...finding, category: 'bug' })).toBe(false);
    expect(ruleMatches(rule, { ...finding, file: 'src/app/page.tsx' })).toBe(false);
    expect(ruleMatches(rule, { ...finding, title: 'Promo expiry compared in server time' })).toBe(false);
    expect(ruleMatches({ ...rule, enabled: false }, finding)).toBe(false);
  });

  it('a rule learned from a finding matches that finding, whatever the folder names', () => {
    const files = [
      'apps/web/src/app/api/repos/[id]/checks/route.ts',
      'src/app/[...slug]/page.tsx',
      'src/app/(app)/prs/page.tsx',
      'src/app/{a,b}/x.ts',
      'src/my folder/*draft?/x.ts',
      '[slug].tsx',
      'src/lib/money.ts',
    ];
    for (const file of files) {
      const learned = { title: 'Unchecked id', category: 'bug' as const, file };
      const rule = ruleFromFinding(learned);
      expect(globError(rule.pathGlob), file).toBeNull();
      expect(ruleMatches(rule, learned), file).toBe(true);
      expect(ruleMatches(rule, { ...learned, file: 'src/other/route.ts' }), file).toBe(false);
    }
    const dynamic = ruleFromFinding({
      title: 'Unchecked id',
      category: 'bug',
      file: 'apps/web/src/app/api/repos/[id]/checks/route.ts',
    });
    expect(dynamic.pathGlob).toBe('apps/web/src/app/api/repos/?id?/checks/**');
    expect(dynamic.text).toBe(
      'Do not report "Unchecked id" (Bug) in apps/web/src/app/api/repos/[id]/checks/**.',
    );
  });

  it('null fields match anything', () => {
    expect(ruleMatches({ category: null, pathGlob: null, titleKey: null }, finding)).toBe(true);
  });

  it('titleSimilarity is Jaccard on words', () => {
    expect(titleSimilarity('a b c', 'a b d')).toBeCloseTo(0.5);
    expect(titleSimilarity('', '')).toBe(0);
  });
});
