import { describe, expect, it } from 'vitest';
import type { RepoPageDto } from '~/types/repo-page';
import { repoPageHref } from './repo-href';
import { modelShortName, repoStatusLine } from './status-line';

describe('repoPageHref', () => {
  it('keeps the tab and the window', () => {
    expect(repoPageHref('r1', { tab: 'settings', range: '7d' })).toBe('/repos/r1?tab=settings&range=7d');
  });

  it('leaves the defaults out of the URL', () => {
    expect(repoPageHref('r1')).toBe('/repos/r1');
    expect(repoPageHref('r1', { tab: 'summary', range: null })).toBe('/repos/r1');
    expect(repoPageHref('r1', { tab: 'summary', range: '90d' })).toBe('/repos/r1?range=90d');
  });

  it('encodes the id', () => {
    expect(repoPageHref('a/b')).toBe('/repos/a%2Fb');
  });
});

function page(overrides: {
  enabled?: boolean;
  suspended?: boolean;
  model?: string;
  spentUsd?: number;
  budgetUsd?: number;
  threshold?: number;
}): RepoPageDto {
  return {
    repo: {
      id: 'r1',
      githubId: 1,
      fullName: 'northwind-labs/storefront',
      owner: 'northwind-labs',
      name: 'storefront',
      private: false,
      enabled: overrides.enabled ?? true,
      installationId: 'i1',
      url: 'https://github.com/northwind-labs/storefront',
      model: overrides.model ?? 'claude-sonnet-5-5',
      prsReviewed: 12,
      avgScore: 84,
      lastReviewAt: null,
      budget: {
        repoId: 'r1',
        repoFullName: 'northwind-labs/storefront',
        spentUsd: overrides.spentUsd ?? 4.12,
        budgetUsd: overrides.budgetUsd ?? 20,
        reached: false,
      },
    },
    installation: {
      id: 'i1',
      githubId: 1,
      accountLogin: 'northwind-labs',
      accountType: 'Organization',
      accountAvatarUrl: null,
      suspended: overrides.suspended ?? false,
    },
    permission: 'admin',
    canEdit: true,
    threshold: overrides.threshold ?? 70,
    paidBy: 'Free tier',
  };
}

describe('repoStatusLine', () => {
  it('says whether reviews run, the model, the threshold and the month spend', () => {
    expect(repoStatusLine(page({}))).toBe(
      'Reviews on · Sonnet 5.5 · fails below 70 · $4.12 of $20.00 this month',
    );
  });

  it('says when reviews are paused or the installation is suspended', () => {
    expect(repoStatusLine(page({ enabled: false, threshold: 75 }))).toBe(
      'Reviews paused · Sonnet 5.5 · fails below 75 · $4.12 of $20.00 this month',
    );
    expect(repoStatusLine(page({ suspended: true }))).toMatch(/^Reviews suspended on GitHub · /);
  });

  it('formats small and large amounts like every other money figure', () => {
    expect(repoStatusLine(page({ spentUsd: 0.004, budgetUsd: 1500 }))).toContain(
      '<$0.01 of $1,500.00 this month',
    );
  });
});

describe('modelShortName', () => {
  it('shortens known models and keeps unknown ids', () => {
    expect(modelShortName('claude-haiku-5-5')).toBe('Haiku 5.5');
    expect(modelShortName('claude-legacy-1')).toBe('claude-legacy-1');
  });
});
