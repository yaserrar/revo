/**
 * Repo page tabs (repo-insights spec 4.0–4.6) against the test database
 * (TEST_DATABASE_URL via vitest.config.ts): GET /api/repos/[id]/{summary,
 * impact,findings,flow,snapshots} with a stubbed session and access snapshot.
 * Numbers come from the metrics core; the last sparkline point equals the
 * metrics core over the window ending yesterday; the repo's Summary equals
 * /trends?repo=<id> for 30 days; another user's repo answers 404. Creates its
 * own rows (relative to now) and deletes them after.
 */
import { randomInt } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { computeRepoSnapshot, impact, precision, reviewNumbers } from '@revo/db/insights';
import {
  endOfUtcDay,
  INSIGHT_RANGES,
  resolveWindow,
  utcDayKey,
  type Severity,
  type UserDto,
} from '@revo/shared';
import type {
  ImpactFindingsPageDto,
  RepoFlowDto,
  RepoImpactDto,
  RepoSnapshotsDto,
  RepoSummaryDto,
} from '~/types/repo-insights';
import { prisma } from '../../config/prisma';

const session = vi.hoisted(() => ({ user: null as UserDto | null }));
vi.mock('~/server/auth/session', () => ({
  getSessionUser: async () => session.user,
  requireUser: async () => session.user,
}));
// Access comes from the RepoAccess rows written below, never refreshed from GitHub.
vi.mock('~/server/auth/repo-access', async () => {
  const { prisma: db } = await import('~/server/config/prisma');
  const { notFound } = await import('~/server/http/errors');
  const rows = (userId: string) => db.repoAccess.findMany({ where: { userId } });
  return {
    accessibleRepoIds: async (userId: string) => (await rows(userId)).map((r) => r.repoId),
    assertRepoAccess: async (userId: string, repoId: string) => {
      if (!(await rows(userId)).some((r) => r.repoId === repoId)) throw notFound('Repo');
    },
    repoPermission: async (userId: string, repoId: string) => {
      const row = (await rows(userId)).find((r) => r.repoId === repoId);
      if (!row) throw notFound('Repo');
      return row.permission;
    },
    needsGithubSignIn: async () => false,
  };
});

const routes = {
  summary: await import('~/app/api/repos/[id]/summary/route'),
  impact: await import('~/app/api/repos/[id]/impact/route'),
  findings: await import('~/app/api/repos/[id]/findings/route'),
  flow: await import('~/app/api/repos/[id]/flow/route'),
  snapshots: await import('~/app/api/repos/[id]/snapshots/route'),
};
const { trendsService } = await import('../trends/trends.service');

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = new Date();
const ago = (days: number, hours = 0) => new Date(now.getTime() - days * DAY + hours * HOUR);

const base = 720_000_000 + randomInt(1, 90_000_000);
const login = `repo-insights-${base}`;
const ids = { installation: '', alpha: '', beta: '', merged: '', stale: '' };
const users: Record<'maya' | 'outsider', UserDto> = {} as never;
let prNumber = 0;

async function get<T>(
  name: keyof typeof routes,
  as: keyof typeof users,
  id: string,
  query: Record<string, string> = {},
) {
  session.user = users[as];
  const search = new URLSearchParams(query).toString();
  const res = await routes[name].GET(
    new NextRequest(`http://localhost/api/repos/${id}/${name}${search ? `?${search}` : ''}`),
    { params: Promise.resolve({ id }) },
  );
  return { status: res.status, json: (await res.json()) as T };
}

async function makeUser(n: number, name: string): Promise<UserDto> {
  const user = await prisma.user.create({ data: { githubId: base + 100 + n, login: `${name}-${base}` } });
  return { id: user.id, githubId: Number(user.githubId), login: user.login, name: null, avatarUrl: null };
}

async function newPr(
  repoId: string,
  data: {
    openedAt: Date;
    state?: 'open' | 'merged';
    mergedAt?: Date;
    githubUpdatedAt?: Date;
    lastReviewedAt?: Date;
    firstHumanReviewAt?: Date;
    additions?: number;
    deletions?: number;
  },
) {
  prNumber++;
  return prisma.pullRequest.create({
    data: {
      repoId,
      number: prNumber,
      title: `PR ${prNumber}`,
      author: 'ana',
      baseRef: 'main',
      headRef: `f${prNumber}`,
      headSha: 'c'.repeat(40),
      url: `https://github.com/${login}/alpha/pull/${prNumber}`,
      state: data.state ?? 'open',
      openedAt: data.openedAt,
      mergedAt: data.mergedAt ?? null,
      githubUpdatedAt: data.githubUpdatedAt ?? null,
      lastReviewedAt: data.lastReviewedAt ?? null,
      firstHumanReviewAt: data.firstHumanReviewAt ?? null,
      humanReviewers: data.firstHumanReviewAt ? ['bo'] : [],
      additions: data.additions ?? null,
      deletions: data.deletions ?? null,
      // Revo wrote the row just now: activity must still come from githubUpdatedAt / lastReviewedAt.
      feedbackSyncedAt: now,
      reviewsSyncedAt: now,
    },
  });
}

type Problem = { title: string; severity?: Severity; resolution?: 'fixed' };

async function newReview(
  repoId: string,
  prId: string,
  createdAt: Date,
  problems: Problem[],
  extra: { score: number; passed: boolean; costUsd: number; checksFailed?: number },
) {
  const review = await prisma.review.create({
    data: {
      pullRequestId: prId,
      repoId,
      headSha: `sha${createdAt.getTime()}${randomInt(1000, 9999)}`,
      status: 'done',
      model: 'claude-sonnet-5-5',
      score: extra.score,
      passed: extra.passed,
      checksFailed: extra.checksFailed ?? 0,
      createdAt,
      findings: {
        create: problems.map((p, index) => ({
          index,
          category: 'bug',
          severity: p.severity ?? 'major',
          file: 'src/cart.ts',
          lineStart: 10,
          lineEnd: 12,
          title: p.title,
          explanation: 'e',
          suggestion: 's',
          snippet: 'x',
          confidence: 0.9,
          verified: true,
          createdAt,
          ...(p.resolution
            ? { resolution: p.resolution, resolvedAt: createdAt, resolvedSha: 'fix1234567' }
            : {}),
        })),
      },
    },
    include: { findings: true },
  });
  await prisma.reviewCost.create({
    data: { repoId, reviewId: review.id, costUsd: extra.costUsd.toFixed(6), spentAt: createdAt },
  });
  return review;
}

beforeAll(async () => {
  const installation = await prisma.installation.create({
    data: { githubId: base, accountLogin: login, accountType: 'Organization', accountGithubId: base },
  });
  ids.installation = installation.id;
  const alpha = await prisma.repo.create({
    data: { githubId: base + 1, fullName: `${login}/alpha`, installationId: installation.id },
  });
  const beta = await prisma.repo.create({
    data: { githubId: base + 2, fullName: `${login}/beta`, installationId: installation.id },
  });
  ids.alpha = alpha.id;
  ids.beta = beta.id;
  users.maya = await makeUser(1, 'maya');
  users.outsider = await makeUser(2, 'outsider');
  await prisma.repoAccess.createMany({
    data: [
      { userId: users.maya.id, repoId: alpha.id, permission: 'admin' },
      { userId: users.maya.id, repoId: beta.id, permission: 'admin' },
      { userId: users.outsider.id, repoId: beta.id, permission: 'admin' },
    ],
  });

  // A merged PR: problem A raised, then fixed by the next push; problem B carried and still open.
  const merged = await newPr(alpha.id, {
    openedAt: ago(5),
    state: 'merged',
    mergedAt: ago(2),
    githubUpdatedAt: ago(2),
    lastReviewedAt: ago(3),
    firstHumanReviewAt: ago(5, 3),
    additions: 20,
    deletions: 5,
  });
  ids.merged = merged.id;
  const first = await newReview(
    alpha.id,
    merged.id,
    ago(4),
    [{ title: 'Discount after tax', severity: 'blocker' }, { title: 'Swallowed error' }],
    { score: 70, passed: true, costUsd: 0.3 },
  );
  await newReview(
    alpha.id,
    merged.id,
    ago(3),
    [{ title: 'Discount after tax', severity: 'blocker', resolution: 'fixed' }, { title: 'Swallowed error' }],
    { score: 90, passed: true, costUsd: 0.2 },
  );

  // An open PR idle for 9 days: problem C voted Wrong; the error-mode custom check failed.
  const stale = await newPr(alpha.id, {
    openedAt: ago(20),
    githubUpdatedAt: ago(9),
    lastReviewedAt: ago(9),
    additions: 400,
    deletions: 100,
  });
  ids.stale = stale.id;
  const old = await newReview(alpha.id, stale.id, ago(9), [{ title: 'SQL interpolation' }], {
    score: 82,
    passed: true,
    costUsd: 0.1,
    checksFailed: 1,
  });
  await prisma.feedback.createMany({
    data: [
      { findingId: first.findings[0]!.id, userId: users.maya.id, outcome: 'useful', createdAt: ago(4) },
      { findingId: old.findings[0]!.id, userId: users.maya.id, outcome: 'wrong', createdAt: ago(8) },
    ],
  });
  await prisma.repoRule.createMany({
    data: [
      {
        repoId: alpha.id,
        text: 'Do not report "SQL interpolation" (Bug) in src/**.',
        source: 'vote',
        createdAt: ago(8),
      },
      // A suggestion nobody turned on is not a rule yet.
      { repoId: alpha.id, text: 'Suggested', source: 'github_resolved', enabled: false, createdAt: ago(2) },
    ],
  });

  // Nightly snapshots for the last 21 complete days, through the same metrics core.
  for (let d = 21; d >= 1; d--) {
    const day = new Date(`${utcDayKey(ago(d))}T00:00:00Z`);
    const data = await computeRepoSnapshot(prisma, alpha.id, day);
    await prisma.repoSnapshot.create({ data: { repoId: alpha.id, day, data } });
  }
});

afterAll(async () => {
  await prisma.installation.deleteMany({ where: { id: ids.installation } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(users).map((u) => u.id) } } });
  await prisma.$disconnect();
});

describe('GET /api/repos/[id]/summary', () => {
  it('gives the impact equation, live tiles and the attention counts', async () => {
    const res = await get<RepoSummaryDto>('summary', 'maya', ids.alpha, { range: '30d' });
    expect(res.status).toBe(200);
    const s = res.json;
    expect(s.range).toBe('30d');
    // A fixed (a later push), B open on the latest review, C dismissed (voted Wrong).
    expect(s.impact).toMatchObject({ found: 3, fixed: 1, dismissed: 1, open: 1, mergedPrs: 1 });
    expect(s.impact.fixRate).toBeCloseTo(1 / 3);
    expect(s.impact.costPerMergedPrUsd).toBeCloseTo(0.5);
    expect(s.tiles.avgScore.value).toBe(80.7);
    expect(s.tiles.prsReviewed).toMatchObject({ value: 2, reviewRuns: 3 });
    expect(s.tiles.precision).toMatchObject({ useful: 1, wrong: 1, rate: 0.5 });
    expect(s.tiles.costPerMergedPr).toMatchObject({ value: 0.5, n: 1 });
    // Nothing in the previous 30 days: the delta needs both sides, the count delta is the count.
    expect(s.tiles.avgScore.trend).toMatchObject({ previous: null, delta: null });
    expect(s.tiles.prsReviewed.trend).toMatchObject({ previous: 0, delta: 2 });
    expect(s.attention).toEqual({
      stale: 1,
      vulnerable: null,
      topHotspot: null,
      noisyRules: 0,
      failedChecks: 0,
    });
    expect(s.snapshotAsOf).not.toBeNull();
  });

  it('ends each sparkline on the metrics core over the window ending yesterday', async () => {
    const yesterday = endOfUtcDay(ago(1));
    for (const range of INSIGHT_RANGES) {
      const { json } = await get<RepoSummaryDto>('summary', 'maya', ids.alpha, { range });
      const w = resolveWindow(range, yesterday);
      const [reviews, votes, problems] = await Promise.all([
        reviewNumbers(prisma, ids.alpha, w),
        precision(prisma, [ids.alpha], w),
        impact(prisma, ids.alpha, w),
      ]);
      const last = (key: keyof RepoSummaryDto['tiles']) => json.tiles[key].trend.points.at(-1);
      expect(last('avgScore')).toEqual({ day: utcDayKey(yesterday), value: reviews.avgScore });
      expect(last('prsReviewed')?.value).toBe(reviews.prsReviewed);
      expect(last('precision')?.value).toBe(votes.rate);
      expect(last('costPerMergedPr')?.value).toBe(problems.costPerMergedPrUsd);
      // 21 snapshot days: enough for every range (7 of 7, 14 of 14).
      expect(json.tiles.avgScore.trend.collecting).toBeNull();
    }
  });

  it('counts the failed error-mode check in the window that holds it', async () => {
    await prisma.reviewCheckResult.create({
      data: {
        reviewId: (await prisma.review.findFirstOrThrow({ where: { pullRequestId: ids.stale } })).id,
        repoId: ids.alpha,
        name: 'No console.log',
        mode: 'error',
        status: 'fail',
        reason: 'console.log in src/cart.ts',
        createdAt: ago(9),
      },
    });
    expect(
      (await get<RepoSummaryDto>('summary', 'maya', ids.alpha, { range: '30d' })).json.attention.failedChecks,
    ).toBe(1);
    expect(
      (await get<RepoSummaryDto>('summary', 'maya', ids.alpha, { range: '7d' })).json.attention.failedChecks,
    ).toBe(0);
  });

  it('collects until the range has enough snapshot days', async () => {
    const { json } = await get<RepoSummaryDto>('summary', 'maya', ids.beta, { range: '30d' });
    expect(json.tiles.avgScore.trend.collecting).toEqual({ have: 0, need: 14 });
    expect(json.tiles.prsReviewed.value).toBe(0);
    expect(json.snapshotAsOf).toBeNull();
  });

  it('equals /trends?repo=<id> for 30 days', async () => {
    const [{ json }, trends] = await Promise.all([
      get<RepoSummaryDto>('summary', 'maya', ids.alpha, { range: '30d' }),
      trendsService.get([ids.alpha, ids.beta], { range: '30d', repo: ids.alpha }),
    ]);
    expect(json.tiles.prsReviewed.value).toBe(trends.totals.prsReviewed);
    expect(json.tiles.prsReviewed.reviewRuns).toBe(trends.totals.reviewRuns);
    expect(json.tiles.avgScore.value).toBe(trends.totals.avgScore);
  });
});

describe('GET /api/repos/[id]/impact and /findings', () => {
  it('gives the equation, live votes, the precision series and the rule days', async () => {
    const { status, json } = await get<RepoImpactDto>('impact', 'maya', ids.alpha, { range: '30d' });
    expect(status).toBe(200);
    expect(json.impact).toMatchObject({ found: 3, fixed: 1, dismissed: 1, open: 1 });
    expect(json.prsReviewed).toBe(2);
    expect(json.precision).toEqual({ useful: 1, wrong: 1, rate: 0.5 });
    expect(json.snapshots).toEqual({ have: 21, need: 14 });
    expect(json.precisionSeries).toHaveLength(30);
    expect(json.precisionSeries.at(-1)).toEqual({ day: utcDayKey(ago(1)), rate: 0.5, votes: 2 });
    // The vote rule only: the suggestion is not a rule yet.
    expect(json.ruleEvents).toEqual([{ day: utcDayKey(ago(8)), count: 1 }]);
    expect(json.firstRuleDay).toBe(utcDayKey(ago(8)));
  });

  it('lists each kind with the review that first found it, a page at a time', async () => {
    const fixed = await get<ImpactFindingsPageDto>('findings', 'maya', ids.alpha, {
      range: '30d',
      kind: 'fixed',
    });
    expect(fixed.status).toBe(200);
    expect(fixed.json.items).toHaveLength(1);
    expect(fixed.json.items[0]).toMatchObject({
      title: 'Discount after tax',
      severity: 'blocker',
      pr: { id: ids.merged },
      resolvedSha: 'fix1234567',
    });
    expect(fixed.json.nextCursor).toBeNull();

    const open = await get<ImpactFindingsPageDto>('findings', 'maya', ids.alpha, {
      range: '30d',
      kind: 'open',
      take: '1',
    });
    expect(open.json.items.map((f) => f.title)).toEqual(['Swallowed error']);
    expect(open.json.nextCursor).toBeNull();

    const dismissed = await get<ImpactFindingsPageDto>('findings', 'maya', ids.alpha, {
      range: '7d',
      kind: 'dismissed',
    });
    // The Wrong-voted problem's PR was reviewed 9 days ago: outside 7 days.
    expect(dismissed.json.items).toEqual([]);
  });

  it('refuses a kind it does not know', async () => {
    expect((await get('findings', 'maya', ids.alpha, { kind: 'lost' })).status).toBe(400);
  });
});

describe('GET /api/repos/[id]/flow', () => {
  it('gives the first review and merge times, sizes and the stale PRs', async () => {
    const { status, json } = await get<RepoFlowDto>('flow', 'maya', ids.alpha, { range: '7d' });
    expect(status).toBe(200);
    expect(json.firstReview).toEqual({ medianH: 3, p90H: null, n: 1, waiting: 0 });
    expect(json.merge.n).toBe(1);
    expect(json.merge.medianH).toBe(72);
    expect(json.sizes.find((s) => s.bucket === 'S')?.prs).toBe(1);
    expect(json.perBucket).toHaveLength(7);
    // Stale even though Revo wrote the row just now (feedbackSyncedAt, reviewsSyncedAt).
    expect(json.stale).toHaveLength(1);
    expect(json.stale[0]).toMatchObject({
      id: ids.stale,
      idleDays: 9,
      latestReview: { score: 82, passed: true, checkPassed: false },
    });
  });
});

describe('GET /api/repos/[id]/snapshots', () => {
  it('gives each snapshot day of the window with that range values', async () => {
    const { json } = await get<RepoSnapshotsDto>('snapshots', 'maya', ids.alpha, { range: '7d' });
    expect(json.need).toBe(7);
    expect(json.points.map((p) => p.day)).toEqual(Array.from({ length: 7 }, (_, i) => utcDayKey(ago(7 - i))));
    const w = resolveWindow('7d', endOfUtcDay(ago(1)));
    expect(json.points.at(-1)).toMatchObject({
      prsReviewed: (await reviewNumbers(prisma, ids.alpha, w)).prsReviewed,
      stale: 1,
      deps: null,
    });
  });
});

describe('access', () => {
  it('answers 404 for a repo the user cannot see and for an unknown id', async () => {
    for (const name of ['summary', 'impact', 'flow', 'snapshots'] as const) {
      expect((await get(name, 'outsider', ids.alpha, { range: '30d' })).status).toBe(404);
      expect((await get(name, 'maya', 'nope', { range: '30d' })).status).toBe(404);
    }
    expect((await get('findings', 'outsider', ids.alpha, { kind: 'fixed' })).status).toBe(404);
  });

  it('refuses a window it does not know', async () => {
    expect((await get('summary', 'maya', ids.alpha, { range: '14d' })).status).toBe(400);
  });
});
