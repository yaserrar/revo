import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repoRef, type PullRequestReview } from '@revo/github';
import { runReviewJob } from '../src/review/job';
import { humanReviews, syncPullRequestReviews } from '../src/review/reviewers';
import { createWorld, TEST_DATABASE_URL, type World } from './world';

const FIRST = { attemptsMade: 0, attempts: 3 };
const FILE = [{ path: 'src/a.ts', before: null, after: 'export const a = 1;\nexport const b = 2;\n' }];

const review = (login: string | null, submittedAt: string | null, over: Partial<PullRequestReview> = {}) => ({
  id: 1,
  user: login === null ? null : { login, type: login.endsWith('[bot]') ? 'Bot' : 'User' },
  state: 'COMMENTED',
  submittedAt,
  ...over,
});

describe('humanReviews', () => {
  it('keeps people other than the author, not bots, not pending, and the earliest time', () => {
    expect(
      humanReviews(
        [
          review('maya-chen', '2026-12-01T08:00:00Z'),
          review('revo-dev[bot]', '2026-12-01T09:00:00Z'),
          review('dependabot', '2026-12-01T09:30:00Z', { user: { login: 'dependabot', type: 'User' } }),
          review('sam', null, { state: 'PENDING' }),
          review('jonas-weber', '2026-12-01T12:00:00Z', { state: 'APPROVED' }),
          review('Eve', '2026-12-01T10:00:00Z'),
          review('eve', '2026-12-02T10:00:00Z'),
          review(null, '2026-12-01T07:00:00Z'),
        ],
        'Maya-Chen',
      ),
    ).toEqual({
      firstHumanReviewAt: new Date('2026-12-01T10:00:00Z'),
      humanReviewers: ['Eve', 'jonas-weber'],
    });
    expect(humanReviews([review('maya-chen', '2026-12-01T08:00:00Z')], 'maya-chen')).toEqual({
      firstHumanReviewAt: null,
      humanReviewers: [],
    });
  });
});

describe.runIf(Boolean(TEST_DATABASE_URL))('syncPullRequestReviews against the mock GitHub', () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  });
  afterAll(() => w?.close());

  const prRow = (number: number) =>
    w.prisma.pullRequest.findFirstOrThrow({ where: { repoId: w.repo.id, number } });

  it('a review stores sizes, GitHub activity and the first human review', async () => {
    const pull = w.openPull(FILE, { author: 'maya-chen' });
    w.app.addHumanReview(pull, { login: 'maya-chen', submittedAt: '2026-12-01T08:00:00.000Z' });
    w.app.addHumanReview(pull, {
      login: 'jonas-weber',
      state: 'APPROVED',
      submittedAt: '2026-12-01T11:00:00.000Z',
    });
    w.app.addHumanReview(pull, {
      login: 'sam',
      state: 'CHANGES_REQUESTED',
      submittedAt: '2026-12-01T10:00:00.000Z',
    });
    const before = Date.now();
    expect(await runReviewJob(w.payload(pull), FIRST, w.deps())).toMatchObject({ outcome: 'done' });

    const pr = await prRow(pull.number);
    expect(pr).toMatchObject({
      additions: 2,
      deletions: 0,
      changedFiles: 1,
      firstHumanReviewAt: new Date('2026-12-01T10:00:00.000Z'),
      humanReviewers: ['jonas-weber', 'sam'],
    });
    expect(pr.githubUpdatedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(pr.reviewsSyncedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    // Revo's own COMMENT review (inline comments) is a bot: never a human review.
    expect(w.app.reviews.filter((r) => r.number === pull.number).length).toBeGreaterThanOrEqual(3);
  });

  it('never fails the review when GitHub cannot list the reviews', async () => {
    const pull = w.openPull(FILE);
    const [owner, repo] = w.repo.fullName.split('/');
    w.app.failNext('GET', `/repos/${owner}/${repo}/pulls/${pull.number}/reviews`, 500);
    expect(await runReviewJob(w.payload(pull), FIRST, w.deps())).toMatchObject({ outcome: 'done' });
    expect((await prRow(pull.number)).reviewsSyncedAt).toBeNull();
  });

  it('with refreshPr writes the live sizes, draft and activity, never the state', async () => {
    const pull = w.openPull(FILE);
    await runReviewJob(w.payload(pull), FIRST, w.deps());
    const row = await prRow(pull.number);
    const old = new Date(Date.now() - 9 * 86_400_000);
    await w.prisma.pullRequest.update({
      where: { id: row.id },
      data: { githubUpdatedAt: old, additions: null, deletions: null, changedFiles: null },
    });
    // GitHub says closed and draft; only the webhook and the review job change the state.
    w.app.pushCommit(pull, [{ path: 'src/b.ts', after: 'export const c = 3;\n' }]);
    pull.state = 'closed';
    pull.draft = true;
    w.app.addHumanReview(pull, { login: 'jonas-weber', submittedAt: '2026-12-02T09:00:00.000Z' });

    const octokit = await w.deps().github.installation(Number(w.installation.githubId));
    const now = new Date('2026-12-10T03:00:00.000Z');
    await syncPullRequestReviews(w.prisma, octokit, repoRef(w.repo.fullName), row, { refreshPr: true, now });

    const after = await prRow(pull.number);
    expect(after).toMatchObject({
      state: 'open',
      draft: true,
      additions: 3,
      deletions: 0,
      changedFiles: 2,
      firstHumanReviewAt: new Date('2026-12-02T09:00:00.000Z'),
      humanReviewers: ['jonas-weber'],
      reviewsSyncedAt: now,
    });
    expect(after.githubUpdatedAt!.getTime()).toBeGreaterThan(old.getTime());
  });
});
