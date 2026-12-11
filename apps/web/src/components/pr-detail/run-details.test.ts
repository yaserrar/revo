import { describe, expect, it } from 'vitest';
import type { ReviewDto } from '@revo/shared';
import { emptyRunText } from './run-details';

const review = (over: Partial<ReviewDto>): ReviewDto => ({
  id: 'r1',
  pullRequestId: 'p1',
  headSha: 'a'.repeat(40),
  status: 'done',
  skipReason: null,
  trigger: 'auto',
  score: 80,
  label: 'needs_a_look',
  passed: true,
  model: 'claude-sonnet-5-5',
  inputTokens: 0,
  outputTokens: 0,
  cachedTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0,
  durationMs: null,
  filesReviewed: 0,
  filesSkipped: 0,
  skippedFiles: [],
  notes: [],
  error: null,
  aiSource: null,
  createdAt: '2026-12-08T10:00:00.000Z',
  updatedAt: '2026-12-08T10:00:00.000Z',
  stale: false,
  checkPassed: true,
  checksFailed: 0,
  checksWarned: 0,
  finishedAt: null,
  ...over,
});

describe('emptyRunText', () => {
  it('collapses runs that billed nothing and took no time', () => {
    expect(emptyRunText(review({ status: 'skipped', skipReason: 'draft' }))).toBe(
      'No run details: this review was skipped (draft pull request).',
    );
    expect(emptyRunText(review({ status: 'running' }))).toBe('No run details: this review has not run yet.');
    expect(emptyRunText(review({ status: 'queued', stale: true }))).toBe(
      'No run details: this review has not run yet.',
    );
    expect(emptyRunText(review({ status: 'failed' }))).toBe(
      'No run details: this review stopped before the model answered.',
    );
  });

  it('keeps the grid when anything was billed or timed', () => {
    expect(emptyRunText(review({ status: 'failed', inputTokens: 1200 }))).toBeNull();
    expect(emptyRunText(review({ status: 'failed', durationMs: 95_000 }))).toBeNull();
    expect(emptyRunText(review({ costUsd: 0.004 }))).toBeNull();
    expect(emptyRunText(review({}))).toBeNull();
  });
});
