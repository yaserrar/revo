import { describe, expect, it } from 'vitest';
import { blockedLines, blockedSignature, budgetHref } from './reviews-blocked';

const now = new Date('2026-12-10T12:00:00Z');
const text = (parts: ReturnType<typeof blockedLines>[number]['parts']) =>
  parts.map((p) => (typeof p === 'string' ? p : p.text)).join('');

describe('blockedLines', () => {
  it('says when free reviews come back and offers a key only to admins', () => {
    const [admin] = blockedLines(
      {
        blocked: [
          {
            kind: 'free_limit',
            accountLogin: 'northwind-labs',
            resetsAt: '2027-01-01T00:00:00.000Z',
            canEdit: true,
          },
        ],
      },
      now,
    );
    expect(text(admin!.parts)).toBe(
      'Free reviews for northwind-labs are used up until January 1, 2027. New pull requests are not reviewed.',
    );
    expect(admin!.action).toEqual({ label: 'Add an API key', href: '/repos#ai-access' });

    const [reader] = blockedLines(
      {
        blocked: [
          { kind: 'free_limit', accountLogin: 'acme', resetsAt: '2027-01-01T00:00:00.000Z', canEdit: false },
        ],
      },
      now,
    );
    expect(reader!.action).toBeUndefined();
  });

  it('names the date the paused free tier resumes', () => {
    const [line] = blockedLines({ blocked: [{ kind: 'free_paused', canEdit: false }] }, now);
    expect(text(line!.parts)).toBe(
      "Revo's free reviews are paused for everyone until January 1, 2027. New pull requests are not reviewed.",
    );
    expect(line!.action).toBeUndefined();
  });

  it('gives one line per repo over budget, its name linked to the repo page', () => {
    const lines = blockedLines(
      {
        blocked: [
          {
            kind: 'budget',
            repos: [
              { id: 'r1', fullName: 'northwind-labs/storefront', spentUsd: 20.4, budgetUsd: 20 },
              { id: 'r2', fullName: 'northwind-labs/api', spentUsd: 0, budgetUsd: 0 },
            ],
          },
        ],
      },
      now,
    );
    expect(lines.map((l) => text(l.parts))).toEqual([
      'storefront reached its monthly budget ($20.00).',
      'api reached its monthly budget ($0.00).',
    ]);
    expect(lines[0]!.parts[0]).toEqual({ text: 'storefront', href: '/repos/r1' });
    expect(lines[0]!.action).toEqual({
      label: 'Raise the budget',
      href: '/repos/r1?tab=settings#budget',
      ariaLabel: 'Raise the budget of storefront',
    });
    expect(budgetHref('r2')).toBe('/repos/r2?tab=settings#budget');
  });

  it('puts a suspended App first, then the free tier, then budgets', () => {
    const lines = blockedLines(
      {
        blocked: [
          { kind: 'budget', repos: [{ id: 'r1', fullName: 'o/a', spentUsd: 5, budgetUsd: 5 }] },
          { kind: 'free_limit', accountLogin: 'o', resetsAt: '2027-01-01T00:00:00.000Z', canEdit: false },
          { kind: 'suspended', accountLogin: 'other' },
        ],
      },
      now,
    );
    expect(lines.map((l) => l.key)).toEqual(['suspended:other', 'free_limit:o', 'budget:r1']);
    expect(text(lines[0]!.parts)).toBe(
      'The Revo app is suspended on other. New pull requests are not reviewed until it is unsuspended on GitHub.',
    );
  });

  it('keeps the dismissal across new numbers, not across new causes', () => {
    const at = (spentUsd: number) =>
      blockedSignature(
        blockedLines(
          { blocked: [{ kind: 'budget', repos: [{ id: 'r1', fullName: 'o/a', spentUsd, budgetUsd: 5 }] }] },
          now,
        ),
      );
    expect(at(5)).toBe(at(7.5));
    const more = blockedSignature(
      blockedLines(
        {
          blocked: [
            { kind: 'budget', repos: [{ id: 'r1', fullName: 'o/a', spentUsd: 5, budgetUsd: 5 }] },
            { kind: 'free_paused', canEdit: true },
          ],
        },
        now,
      ),
    );
    expect(more).not.toBe(at(5));
    expect(blockedSignature([])).toBe('');
  });
});
