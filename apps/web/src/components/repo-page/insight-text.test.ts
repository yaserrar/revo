import { describe, expect, it } from 'vitest';
import {
  attentionItems,
  collectingText,
  firstReviewParts,
  fixRateText,
  laterText,
  mergeParts,
  noReviewsText,
  notEnoughVotesText,
  precisionSummary,
  sectionHref,
  snapshotAsOfText,
} from './insight-text';
import { REPO_TAB_LABELS, REPO_TABS, WINDOWED_TABS } from './tabs';

const none = { stale: 0, vulnerable: null, topHotspot: null, noisyRules: 0, failedChecks: 0 };

describe('repo tabs', () => {
  it('has the five tabs in order, three of them windowed', () => {
    expect(REPO_TABS.map((t) => REPO_TAB_LABELS[t])).toEqual([
      'Summary',
      'Review quality',
      'Code health',
      'Flow',
      'Settings',
    ]);
    expect([...WINDOWED_TABS]).toEqual(['summary', 'quality', 'flow']);
  });
});

describe('sectionHref', () => {
  it('keeps the window and adds the anchor', () => {
    expect(sectionHref('r1', 'flow', '7d', 'stale')).toBe('/repos/r1?tab=flow&range=7d#stale');
    expect(sectionHref('r1', 'quality', null, 'fixed')).toBe('/repos/r1?tab=quality#fixed');
    expect(sectionHref('r1', 'quality', '30d', 'fixed')).toBe('/repos/r1?tab=quality#fixed');
  });
});

describe('impact copy', () => {
  it('states the fix rate with its parts', () => {
    expect(fixRateText({ fixed: 31, found: 48 })).toBe('65% fixed · 31 of 48');
    expect(fixRateText({ fixed: 0, found: 0 })).toBeNull();
  });

  it('builds the empty copy from the window label', () => {
    expect(noReviewsText('7d')).toBe(
      'No reviews in the last 7 days. Revo counts problems once it reviews a pull request here.',
    );
    expect(noReviewsText('90d')).toContain('last 90 days');
  });

  it('says how long a fix took', () => {
    expect(laterText('2026-12-01T10:00:00Z', '2026-12-01T10:30:00Z')).toBe('within the hour');
    expect(laterText('2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z')).toBe('1 hour later');
    expect(laterText('2026-12-01T10:00:00Z', '2026-12-01T15:00:00Z')).toBe('5 hours later');
    expect(laterText('2026-12-01T10:00:00Z', '2026-12-03T10:00:00Z')).toBe('2 days later');
  });
});

describe('attentionItems', () => {
  it('is empty when nothing needs attention', () => {
    expect(attentionItems(none, 'r1', '30d')).toEqual([]);
    expect(attentionItems({ ...none, vulnerable: 0 }, 'r1', '30d')).toEqual([]);
  });

  it('lists each item with its link, keeping the window', () => {
    const items = attentionItems(
      {
        stale: 3,
        vulnerable: 2,
        topHotspot: { path: 'src/lib/cart.ts', commits: 24, complexity: 38.5 },
        noisyRules: 1,
        failedChecks: 2,
      },
      'r1',
      '7d',
    );
    expect(items.map((i) => [i.text, i.href])).toEqual([
      ['3 stale PRs', '/repos/r1?tab=flow&range=7d#stale'],
      ['2 vulnerable packages', '/repos/r1?tab=health&range=7d#dependencies'],
      ['Hotspot: src/lib/cart.ts · 24 commits', '/repos/r1?tab=health&range=7d#hotspots'],
      ['1 rule hides a lot of findings', '/repos/r1?tab=quality&range=7d#rules'],
      ['2 failed custom checks · 7 days', '/repos/r1?tab=quality&range=7d#checks'],
    ]);
  });

  it('words singulars and plurals', () => {
    const items = attentionItems(
      { ...none, stale: 1, vulnerable: 1, noisyRules: 2, failedChecks: 1 },
      'r',
      '30d',
    );
    expect(items.map((i) => i.text)).toEqual([
      '1 stale PR',
      '1 vulnerable package',
      '2 rules hide a lot of findings',
      '1 failed custom check · 30 days',
    ]);
  });
});

describe('snapshot copy', () => {
  it('says how many days are collected', () => {
    expect(collectingText({ have: 5, need: 14 })).toBe('Collecting data, 5 of 14 days');
    expect(notEnoughVotesText(3)).toBe('Not enough votes yet (3 of 10).');
  });

  it('says when the sparklines were computed, in UTC', () => {
    expect(snapshotAsOfText('2026-12-10T03:00:12Z')).toBe('Sparklines as of Dec 10, 03:00 UTC');
  });
});

describe('precisionSummary', () => {
  const series = [
    { day: '2026-11-18', rate: 0.81 },
    { day: '2026-11-19', rate: null },
    { day: '2026-11-20', rate: 0.84 },
    { day: '2026-11-21', rate: 0.89 },
  ];

  it('compares the day before the first rule with the newest point', () => {
    expect(precisionSummary({ series, firstRuleDay: '2026-11-20', votes: 64, range: '30d' })).toBe(
      'Precision 81% → 89% since the first rule (Nov 20), 64 votes.',
    );
  });

  it('describes the plotted days when the first rule is outside them', () => {
    expect(precisionSummary({ series, firstRuleDay: '2026-10-01', votes: 12, range: '30d' })).toBe(
      'Precision 81% → 89% over the plotted days, 12 votes.',
    );
    expect(precisionSummary({ series, firstRuleDay: null, votes: 1, range: '30d' })).toBe(
      'Precision 81% → 89% over the plotted days, 1 vote.',
    );
  });

  it('handles one point and none', () => {
    expect(
      precisionSummary({
        series: [{ day: '2026-11-21', rate: 0.5 }],
        firstRuleDay: null,
        votes: 10,
        range: '7d',
      }),
    ).toBe('Precision 50%, rolling 7 days, 10 votes.');
    expect(precisionSummary({ series: [], firstRuleDay: null, votes: 10, range: '7d' })).toBe(
      'No precision recorded yet, 10 votes.',
    );
  });
});

describe('flow figures', () => {
  it('reads the first review with its P90 and the waiting PRs', () => {
    expect(firstReviewParts({ medianH: 2, p90H: 9, n: 14, waiting: 4 }, '30d').join(' · ')).toBe(
      'First human review · 2 h median · 9 h for the slowest 10% · 14 PRs · 4 waiting for a first review',
    );
  });

  it('drops the P90 under 5 PRs and words n = 0 with the window', () => {
    expect(firstReviewParts({ medianH: 0.5, p90H: null, n: 3, waiting: 0 }, '7d')).toContain(
      'Not enough PRs for a P90',
    );
    expect(firstReviewParts({ medianH: null, p90H: null, n: 0, waiting: 4 }, '7d').join(' · ')).toBe(
      'No PRs got a human review in the last 7 days · 4 waiting',
    );
  });

  it('reads the merge time in days past 48 hours', () => {
    expect(mergeParts({ medianH: 36, p90H: 100.8, n: 11 }, '30d').join(' · ')).toBe(
      'Merge · 36 h median · 4.2 d for the slowest 10% · 11 PRs',
    );
    expect(mergeParts({ medianH: null, p90H: null, n: 0 }, '7d')).toEqual([
      'No PRs merged in the last 7 days',
    ]);
  });
});
