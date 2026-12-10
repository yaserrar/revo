import { describe, expect, it } from 'vitest';
import type { BlockedReasonDto } from '~/types/status';
import { blockedDaysNote } from './blocked-note';

const days = (counts: number[], start = '2026-12-04') =>
  counts.map((reviews, i) => {
    const d = new Date(`${start}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return { date: d.toISOString().slice(0, 10), reviews };
  });

const freeLimit: BlockedReasonDto = {
  kind: 'free_limit',
  accountLogin: 'northwind-labs',
  resetsAt: '2027-01-01T00:00:00.000Z',
  canEdit: true,
};
const budget: BlockedReasonDto = {
  kind: 'budget',
  repos: [{ id: 'r1', fullName: 'northwind-labs/storefront', spentUsd: 20, budgetUsd: 20 }],
};
const storefront = { id: 'r1', fullName: 'northwind-labs/storefront' };
const api = { id: 'r2', fullName: 'acme/api' };

describe('blockedDaysNote', () => {
  it('names the trailing empty days, then the block, without dating the block', () => {
    expect(blockedDaysNote([freeLimit], days([2, 1, 3, 1, 2, 0, 0]))).toBe(
      'No reviews on Dec 9–10. Reviews are blocked now: free reviews for northwind-labs are used up.',
    );
  });

  it('names a single day', () => {
    expect(blockedDaysNote([freeLimit], days([2, 1, 3, 1, 2, 1, 0]))).toBe(
      'No reviews on Dec 10. Reviews are blocked now: free reviews for northwind-labs are used up.',
    );
  });

  it('spans a month change', () => {
    expect(blockedDaysNote([{ kind: 'free_paused', canEdit: false }], days([1, 0, 0], '2026-11-29'))).toBe(
      'No reviews on Nov 30–Dec 1. Reviews are blocked now: free reviews are paused.',
    );
  });

  it('says nothing without a block, or when the last day has reviews', () => {
    expect(blockedDaysNote(undefined, days([1, 0]))).toBeNull();
    expect(blockedDaysNote([], days([1, 0]))).toBeNull();
    expect(blockedDaysNote([freeLimit], days([0, 1]))).toBeNull();
    expect(blockedDaysNote([freeLimit], [])).toBeNull();
  });

  it('keeps only the blocks that concern the repos shown', () => {
    expect(blockedDaysNote([budget], days([1, 0]), [storefront])).toBe(
      'No reviews on Dec 5. Reviews are blocked now: storefront reached its monthly budget.',
    );
    expect(blockedDaysNote([budget], days([1, 0]), [api])).toBeNull();
    expect(blockedDaysNote([freeLimit], days([1, 0]), [api])).toBeNull();
    expect(blockedDaysNote([{ kind: 'suspended', accountLogin: 'acme' }], days([1, 0]), [api])).toBe(
      'No reviews on Dec 5. Reviews are blocked now: Revo is suspended on acme.',
    );
  });
});
