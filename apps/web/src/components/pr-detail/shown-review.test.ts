import { describe, expect, it } from 'vitest';
import { pullRequestTitle, shownReviewIndex } from './shown-review';

const done = (score: number) => ({ status: 'done' as const, score });
const running = { status: 'running' as const, score: null };
const queued = { status: 'queued' as const, score: null };
const failed = { status: 'failed' as const, score: null };

describe('shownReviewIndex', () => {
  it('opens the latest review', () => {
    expect(shownReviewIndex([done(72), done(54)])).toBe(0);
    expect(shownReviewIndex([failed, done(54)])).toBe(0);
  });

  it('keeps the previous result while a new review is queued or running', () => {
    expect(shownReviewIndex([running, done(72)])).toBe(1);
    expect(shownReviewIndex([queued, failed, done(60)])).toBe(2);
  });

  it('shows the in-flight review when nothing finished before it', () => {
    expect(shownReviewIndex([running])).toBe(0);
    expect(shownReviewIndex([queued, failed])).toBe(0);
  });

  it('is -1 without reviews', () => {
    expect(shownReviewIndex([])).toBe(-1);
  });
});

describe('pullRequestTitle', () => {
  it('adds the shown score', () => {
    expect(pullRequestTitle({ number: 256, title: 'Persist cart', reviews: [done(66)] })).toBe(
      '#256 Persist cart · 66',
    );
    expect(pullRequestTitle({ number: 278, title: 'Email copy', reviews: [running, done(72)] })).toBe(
      '#278 Email copy · 72',
    );
  });

  it('omits the score when there is none', () => {
    expect(pullRequestTitle({ number: 9, title: 'Draft', reviews: [] })).toBe('#9 Draft');
    expect(pullRequestTitle({ number: 9, title: 'Broken', reviews: [failed, done(80)] })).toBe('#9 Broken');
  });
});
