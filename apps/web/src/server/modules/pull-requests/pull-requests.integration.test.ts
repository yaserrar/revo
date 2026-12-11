/**
 * PR list and detail against the test database (TEST_DATABASE_URL via
 * vitest.config.ts): stalled reviews (`stale`), the page headline (404 and
 * title), blockers per review and the threshold. Creates its own installation
 * with unique GitHub ids and deletes it (cascade) afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLD, PullRequestListQuerySchema } from '@revo/shared';
import { prisma } from '../../config/prisma';
import { pullRequestsService } from './pull-requests.service';

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
const base = 800_000_000 + Math.floor(Math.random() * 90_000_000);

const ids = {
  installation: '',
  repo: '',
  other: '',
  user: '',
  stalled: '',
  moving: '',
  blocked: '',
  hidden: '',
};

const prData = (repoId: string, n: number, title: string) => ({
  repoId,
  number: n,
  title,
  author: 'ana',
  baseRef: 'main',
  headRef: `feat/${n}`,
  headSha: `beef${n}`.padEnd(40, '0'),
  url: `https://github.com/itest/r/pull/${n}`,
  state: 'open' as const,
  openedAt: ago(72),
});

const review = (pullRequestId: string, repoId: string, over: Record<string, unknown>) => ({
  pullRequestId,
  repoId,
  headSha: `${Math.random().toString(16).slice(2)}`.padEnd(40, '0'),
  model: 'claude-sonnet-5-5',
  ...over,
});

const finding = (index: number, severity: 'blocker' | 'major' | 'minor', verified = true) => ({
  index,
  category: 'bug',
  severity,
  file: 'src/cart.ts',
  lineStart: 4,
  lineEnd: 6,
  title: `Problem ${index}`,
  explanation: 'It breaks.',
  suggestion: 'Fix it.',
  snippet: 'const x = 1;',
  confidence: 0.9,
  verified,
});

/** `updatedAt` is `@updatedAt`: set it with SQL so Prisma does not stamp it with now. */
async function setUpdatedAt(reviewId: string, at: Date) {
  await prisma.$executeRaw`UPDATE "Review" SET "updatedAt" = ${at} WHERE id = ${reviewId}`;
}

beforeAll(async () => {
  const inst = await prisma.installation.create({
    data: { githubId: base, accountLogin: `itest-prs-${base}`, accountType: 'Organization' },
  });
  ids.installation = inst.id;
  const repo = await prisma.repo.create({
    data: {
      githubId: base + 1,
      fullName: `itest-prs-${base}/shop`,
      installationId: inst.id,
      settings: { create: { threshold: 75 } },
    },
  });
  const other = await prisma.repo.create({
    data: { githubId: base + 2, fullName: `itest-prs-${base}/other`, installationId: inst.id },
  });
  ids.repo = repo.id;
  ids.other = other.id;
  const user = await prisma.user.create({ data: { githubId: base + 3, login: `itest-prs-user-${base}` } });
  ids.user = user.id;
  await prisma.repoAccess.create({ data: { userId: user.id, repoId: repo.id, permission: 'admin' } });

  // A PR whose second review has been "running" for two days, after a done review scored 72.
  const stalled = await prisma.pullRequest.create({ data: prData(repo.id, 278, 'Order confirmation copy') });
  ids.stalled = stalled.id;
  await prisma.review.create({
    data: review(stalled.id, repo.id, {
      status: 'done',
      score: 72,
      label: 'needs_a_look',
      passed: false,
      createdAt: ago(60),
      findings: { create: [finding(0, 'major'), finding(1, 'minor')] },
    }),
  });
  const running = await prisma.review.create({
    data: review(stalled.id, repo.id, { status: 'running', createdAt: ago(48), startedAt: ago(48) }),
  });
  await setUpdatedAt(running.id, ago(48));

  // A PR whose review started a minute ago: in flight, not stalled.
  const moving = await prisma.pullRequest.create({ data: prData(repo.id, 279, 'Gift cards') });
  ids.moving = moving.id;
  await prisma.review.create({
    data: review(moving.id, repo.id, { status: 'queued', createdAt: new Date(Date.now() - 60_000) }),
  });

  // A PR with a failed check: one confirmed blocker (and a rejected one, which does not count).
  const blocked = await prisma.pullRequest.create({ data: prData(repo.id, 234, 'Persist cart') });
  ids.blocked = blocked.id;
  await prisma.review.create({
    data: review(blocked.id, repo.id, {
      status: 'done',
      score: 70,
      label: 'needs_a_look',
      passed: false,
      createdAt: ago(5),
      findings: { create: [finding(0, 'blocker'), finding(1, 'blocker', false)] },
    }),
  });

  const hidden = await prisma.pullRequest.create({ data: prData(other.id, 12, 'Secret work') });
  ids.hidden = hidden.id;
});

afterAll(async () => {
  if (ids.installation) await prisma.installation.delete({ where: { id: ids.installation } });
  if (ids.user) await prisma.user.delete({ where: { id: ids.user } });
  await prisma.$disconnect();
});

const repoIds = () => [ids.repo];

describe('stale reviews (spec D5, F9)', () => {
  it('marks a review that has not moved for 30 minutes on the list', async () => {
    const list = await pullRequestsService.list(
      repoIds(),
      PullRequestListQuerySchema.parse({ pageSize: 50 }),
    );
    const byId = new Map(list.items.map((p) => [p.id, p]));
    expect(byId.get(ids.stalled)?.latestReview).toMatchObject({ status: 'running', stale: true });
    expect(byId.get(ids.moving)?.latestReview).toMatchObject({ status: 'queued', stale: false });
    expect(byId.get(ids.blocked)?.latestReview).toMatchObject({ status: 'done', stale: false });
  });

  it('marks it on the detail, with updatedAt, and lets "Review again" restart it', async () => {
    const pr = await pullRequestsService.detail(ids.stalled, repoIds(), ids.user);
    expect(pr.reviews.map((r) => [r.status, r.stale])).toEqual([
      ['running', true],
      ['done', false],
    ]);
    expect(Date.now() - new Date(pr.reviews[0]!.updatedAt).getTime()).toBeGreaterThan(47 * HOUR);
    expect(pr.reviewAgain.block).not.toBe('in_progress');

    const moving = await pullRequestsService.detail(ids.moving, repoIds(), ids.user);
    expect(moving.reviews[0]).toMatchObject({ status: 'queued', stale: false });
    expect(moving.reviewAgain.block).toBe('in_progress');
  });
});

describe('detail verdict inputs (spec D3, F7)', () => {
  it('counts confirmed blockers per finished review and gives the threshold', async () => {
    const pr = await pullRequestsService.detail(ids.blocked, repoIds(), ids.user);
    expect(pr.threshold).toBe(75);
    // Reviews created before the settings last changed may have run with another threshold.
    const settings = await prisma.repoSettings.findUniqueOrThrow({ where: { repoId: ids.repo } });
    expect(pr.thresholdSince).toBe(settings.updatedAt.toISOString());
    expect(pr.blockersByReview).toEqual({ [pr.reviews[0]!.id]: 1 });

    const stalled = await pullRequestsService.detail(ids.stalled, repoIds(), ids.user);
    expect(Object.values(stalled.blockersByReview)).toEqual([0]);
  });

  it('falls back to the default threshold without settings', async () => {
    await prisma.repoAccess.create({ data: { userId: ids.user, repoId: ids.other, permission: 'read' } });
    try {
      const pr = await pullRequestsService.detail(ids.hidden, [ids.repo, ids.other], ids.user);
      expect(pr.threshold).toBe(DEFAULT_THRESHOLD);
      expect(pr.thresholdSince).toBeNull();
      expect(pr.blockersByReview).toEqual({});
    } finally {
      await prisma.repoAccess.delete({ where: { userId_repoId: { userId: ids.user, repoId: ids.other } } });
    }
  });
});

describe('pullRequestsService.headline (page title, HTTP 404)', () => {
  it('returns number, title and reviews newest first', async () => {
    expect(await pullRequestsService.headline(ids.stalled, repoIds())).toEqual({
      number: 278,
      title: 'Order confirmation copy',
      reviews: [
        { status: 'running', score: null },
        { status: 'done', score: 72 },
      ],
    });
  });

  it('is null for an unknown id or a repo the user cannot access', async () => {
    expect(await pullRequestsService.headline('doesnotexist', repoIds())).toBeNull();
    expect(await pullRequestsService.headline(ids.hidden, repoIds())).toBeNull();
    expect(await pullRequestsService.headline(ids.stalled, [])).toBeNull();
  });
});
