/**
 * Learned rules and custom checks against the test database (TEST_DATABASE_URL
 * via vitest.config.ts), through the route handlers with a stubbed session and
 * access snapshot (spec 4.6, 4.7, 8.2): a writer's Wrong vote makes a rule and
 * a reader's does not, Undo, taking a vote back deletes only an unedited vote
 * rule, PATCH marks the edit, Maintain gates, checks CRUD with the 10-check
 * limit, and the review detail's checks and hidden-by-rules. Creates its own
 * installation and users, deletes them after.
 */
import { randomInt } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RepoCheckDto, RepoRuleDto, UserDto } from '@revo/shared';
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

const feedbackRoute = await import('~/app/api/findings/[id]/feedback/route');
const rulesRoute = await import('~/app/api/repos/[id]/rules/route');
const ruleRoute = await import('~/app/api/repos/[id]/rules/[ruleId]/route');
const checksRoute = await import('~/app/api/repos/[id]/checks/route');
const checkRoute = await import('~/app/api/repos/[id]/checks/[checkId]/route');
const reviewRoute = await import('~/app/api/reviews/[id]/route');

const base = 600_000_000 + randomInt(1, 90_000_000);
const login = `rules-${base}`;
const DAY = 86_400_000;

const ids = {
  installation: '',
  repo: '',
  otherRepo: '',
  pr: '',
  review: '',
  fDate: '',
  fLoop: '',
  fSql: '',
  fHidden: '',
  hiddenRule: '',
};
type Role = 'maintainer' | 'writer' | 'reader' | 'outsider';
const users = {} as Record<Role, UserDto>;

type Handler = (req: NextRequest, c: { params: Promise<unknown> }) => Promise<Response>;

async function call(
  as: Role,
  handler: Handler,
  method: string,
  params: Record<string, string>,
  body?: unknown,
) {
  session.user = users[as];
  const req = new NextRequest('http://localhost/api/test', {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await handler(req, { params: Promise.resolve(params) });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

const vote = (as: Role, findingId: string, body: { outcome: 'useful' | 'wrong'; note?: string }) =>
  call(as, feedbackRoute.PUT, 'PUT', { id: findingId }, body);
const unvote = (as: Role, findingId: string) => call(as, feedbackRoute.DELETE, 'DELETE', { id: findingId });
const rulesOf = (findingId: string) => prisma.repoRule.findMany({ where: { sourceFindingId: findingId } });

async function makeUser(n: number, name: string): Promise<UserDto> {
  const user = await prisma.user.create({ data: { githubId: base + 100 + n, login: `${name}-${base}` } });
  return { id: user.id, githubId: Number(user.githubId), login: user.login, name: null, avatarUrl: null };
}

function finding(reviewId: string, index: number, over: { title: string; file: string; category: string }) {
  return {
    reviewId,
    index,
    severity: 'major' as const,
    lineStart: 10,
    lineEnd: 12,
    explanation: 'Explained.',
    suggestion: 'Fix it.',
    snippet: 'const x = 1;',
    confidence: 0.9,
    verified: true,
    ...over,
  };
}

beforeAll(async () => {
  const installation = await prisma.installation.create({
    data: { githubId: base, accountLogin: login, accountType: 'Organization', accountGithubId: base },
  });
  ids.installation = installation.id;
  const repo = await prisma.repo.create({
    data: { githubId: base + 1, fullName: `${login}/shop`, installationId: installation.id },
  });
  const other = await prisma.repo.create({
    data: { githubId: base + 2, fullName: `${login}/other`, installationId: installation.id },
  });
  ids.repo = repo.id;
  ids.otherRepo = other.id;
  users.maintainer = await makeUser(1, 'maintainer');
  users.writer = await makeUser(2, 'writer');
  users.reader = await makeUser(3, 'reader');
  users.outsider = await makeUser(4, 'outsider');
  await prisma.repoAccess.createMany({
    data: [
      { userId: users.maintainer.id, repoId: repo.id, permission: 'maintain' },
      { userId: users.writer.id, repoId: repo.id, permission: 'write' },
      { userId: users.reader.id, repoId: repo.id, permission: 'read' },
      { userId: users.outsider.id, repoId: other.id, permission: 'admin' },
    ],
  });
  const pr = await prisma.pullRequest.create({
    data: {
      repoId: repo.id,
      number: 256,
      title: 'Persist cart',
      author: 'ana',
      baseRef: 'main',
      headRef: 'feat/cart',
      headSha: 'b'.repeat(40),
      url: `https://github.com/${login}/shop/pull/256`,
      state: 'open',
      openedAt: new Date(Date.now() - DAY),
    },
  });
  ids.pr = pr.id;
  const review = await prisma.review.create({
    data: {
      pullRequestId: pr.id,
      repoId: repo.id,
      headSha: 'b'.repeat(40),
      status: 'done',
      model: 'claude-sonnet-5-5',
      score: 88,
      label: 'needs_a_look',
      passed: true,
      checksFailed: 1,
      checksWarned: 0,
      finishedAt: new Date(),
    },
  });
  ids.review = review.id;
  ids.fDate = (
    await prisma.finding.create({
      data: finding(review.id, 0, {
        title: 'Date parsed in the server timezone',
        file: 'src/lib/date.ts',
        category: 'data',
      }),
    })
  ).id;
  ids.fLoop = (
    await prisma.finding.create({
      data: finding(review.id, 1, {
        title: 'Off-by-one drops the last page',
        file: 'src/lib/page.ts',
        category: 'bug',
      }),
    })
  ).id;
  ids.fSql = (
    await prisma.finding.create({
      data: finding(review.id, 2, {
        title: 'SQL built from user input',
        file: 'src/db.ts',
        category: 'security',
      }),
    })
  ).id;
  const hiddenRule = await prisma.repoRule.create({
    data: {
      repoId: repo.id,
      text: 'Do not report "parseInt without a radix" (Bug) in src/**.',
      category: 'bug',
      pathGlob: 'src/**',
      titleKey: 'parseint without a radix',
      source: 'manual',
    },
  });
  ids.hiddenRule = hiddenRule.id;
  ids.fHidden = (
    await prisma.finding.create({
      data: {
        ...finding(review.id, 3, {
          title: 'parseInt without a radix',
          file: 'src/lib/qty.ts',
          category: 'bug',
        }),
        verified: false,
        rejectReason: `Matches a rule learned from this repo: ${hiddenRule.text}`,
        suppressedByRuleId: hiddenRule.id,
      },
    })
  ).id;
  const check = await prisma.repoCheck.create({
    data: {
      repoId: repo.id,
      name: 'No console.log in src',
      instructions: 'Never call `console.log`.',
      mode: 'error',
    },
  });
  await prisma.reviewCheckResult.createMany({
    data: [
      {
        reviewId: review.id,
        repoId: repo.id,
        checkId: check.id,
        name: check.name,
        mode: 'error',
        status: 'fail',
        reason: '`console.log(cart)` was added.',
        file: 'src/app/api/checkout/route.ts',
        line: 34,
      },
    ],
  });
});

afterAll(async () => {
  await prisma.installation.deleteMany({ where: { id: ids.installation } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(users).map((u) => u.id) } } });
  await prisma.$disconnect();
});

describe('Wrong votes and learned rules', () => {
  it('turns a writer’s Wrong vote into an enabled rule, with the note', async () => {
    const res = await vote('writer', ids.fDate, { outcome: 'wrong', note: 'We store UTC on purpose' });
    expect(res.status).toBe(200);
    const rule = res.json!.rule as RepoRuleDto;
    expect(rule).toMatchObject({
      text: 'Do not report "Date parsed in the server timezone" (Data) in src/lib/**. The team said: "We store UTC on purpose"',
      category: 'data',
      pathGlob: 'src/lib/**',
      enabled: true,
      source: 'vote',
      createdByLogin: users.writer.login,
      editedAt: null,
      suggested: false,
      sourceFinding: {
        id: ids.fDate,
        title: 'Date parsed in the server timezone',
        pullRequestId: ids.pr,
        prNumber: 256,
      },
    });
    expect(res.json).toMatchObject({ ruleSkippedReason: null, canEditRule: false });
    expect(await rulesOf(ids.fDate)).toHaveLength(1);
  });

  it('counts a reader’s Wrong vote as feedback only', async () => {
    const res = await vote('reader', ids.fLoop, { outcome: 'wrong' });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ rule: null, ruleSkippedReason: 'permission' });
    expect(res.json!.myFeedback).toMatchObject({ outcome: 'wrong' });
    expect(await rulesOf(ids.fLoop)).toHaveLength(0);
    await unvote('reader', ids.fLoop);
  });

  it('Undo deletes the rule and keeps the vote (creator, without Maintain)', async () => {
    const [rule] = await rulesOf(ids.fDate);
    const res = await call('writer', ruleRoute.DELETE, 'DELETE', { id: ids.repo, ruleId: rule!.id });
    expect(res.status).toBe(204);
    expect(await rulesOf(ids.fDate)).toHaveLength(0);
    const kept = await prisma.feedback.findFirst({
      where: { findingId: ids.fDate, userId: users.writer.id },
    });
    expect(kept?.outcome).toBe('wrong');
    // Saving a note on the same vote afterwards does not bring the rule back.
    const noted = await vote('writer', ids.fDate, { outcome: 'wrong', note: 'Still wrong' });
    expect(noted.json).toMatchObject({ rule: null, ruleSkippedReason: null });
    expect(await rulesOf(ids.fDate)).toHaveLength(0);
    await unvote('writer', ids.fDate);
  });

  it('only the creator within 24 hours or a maintainer may delete', async () => {
    const res = await vote('writer', ids.fLoop, { outcome: 'wrong' });
    const rule = res.json!.rule as RepoRuleDto;
    expect((await call('reader', ruleRoute.DELETE, 'DELETE', { id: ids.repo, ruleId: rule.id })).status).toBe(
      403,
    );
    await prisma.repoRule.update({
      where: { id: rule.id },
      data: { createdAt: new Date(Date.now() - 2 * DAY) },
    });
    expect((await call('writer', ruleRoute.DELETE, 'DELETE', { id: ids.repo, ruleId: rule.id })).status).toBe(
      403,
    );
    expect(
      (await call('outsider', ruleRoute.DELETE, 'DELETE', { id: ids.repo, ruleId: rule.id })).status,
    ).toBe(404);
    expect(
      (await call('maintainer', ruleRoute.DELETE, 'DELETE', { id: ids.repo, ruleId: rule.id })).status,
    ).toBe(204);
    await unvote('writer', ids.fLoop);
  });

  it('taking the vote back deletes an unedited vote rule', async () => {
    await vote('writer', ids.fDate, { outcome: 'wrong' });
    expect(await rulesOf(ids.fDate)).toHaveLength(1);
    await unvote('writer', ids.fDate);
    expect(await rulesOf(ids.fDate)).toHaveLength(0);

    await vote('writer', ids.fDate, { outcome: 'wrong' });
    const changed = await vote('writer', ids.fDate, { outcome: 'useful' });
    expect(changed.json).toMatchObject({ rule: null, ruleSkippedReason: null });
    expect(await rulesOf(ids.fDate)).toHaveLength(0);
    await unvote('writer', ids.fDate);
  });

  it('keeps a rule a person edited, even after reviews bumped it', async () => {
    const res = await vote('writer', ids.fDate, { outcome: 'wrong' });
    const rule = res.json!.rule as RepoRuleDto;
    const edited = await call(
      'maintainer',
      ruleRoute.PATCH,
      'PATCH',
      { id: ids.repo, ruleId: rule.id },
      {
        pathGlob: 'src/**',
      },
    );
    expect(edited.status).toBe(200);
    expect(edited.json).toMatchObject({ pathGlob: 'src/**', editedBy: users.maintainer.login });
    expect(edited.json!.editedAt).toEqual(expect.any(String));
    // What saveDone does on every review that was sent the rule.
    await prisma.repoRule.update({ where: { id: rule.id }, data: { appliedCount: { increment: 1 } } });

    await unvote('writer', ids.fDate);
    const [kept] = await rulesOf(ids.fDate);
    expect(kept).toMatchObject({ id: rule.id, appliedCount: 1, pathGlob: 'src/**' });
    await prisma.repoRule.delete({ where: { id: rule.id } });
  });

  it('turns a resolved-thread suggestion into the voter’s rule', async () => {
    const suggestion = await prisma.repoRule.create({
      data: {
        repoId: ids.repo,
        text: 'Do not report "SQL built from user input" (Security) in src/db.ts.',
        category: 'security',
        pathGlob: 'src/db.ts',
        titleKey: 'sql built from user input',
        enabled: false,
        source: 'github_resolved',
        sourceFindingId: ids.fSql,
        createdByLogin: 'jonas-weber',
      },
    });
    const res = await vote('writer', ids.fSql, { outcome: 'wrong' });
    expect(res.json!.rule).toMatchObject({
      id: suggestion.id,
      enabled: true,
      source: 'vote',
      suggested: false,
    });
    await unvote('writer', ids.fSql);
    expect(await rulesOf(ids.fSql)).toHaveLength(0);
  });
});

describe('rules API', () => {
  it('lists the rules for anyone with access, editable with Maintain', async () => {
    const maintainer = await call('maintainer', rulesRoute.GET, 'GET', { id: ids.repo });
    expect(maintainer.status).toBe(200);
    expect(maintainer.json!.canEdit).toBe(true);
    const items = maintainer.json!.items as RepoRuleDto[];
    expect(items.find((r) => r.id === ids.hiddenRule)).toMatchObject({ suppressedCount: 1, noisy: false });

    const reader = await call('reader', rulesRoute.GET, 'GET', { id: ids.repo });
    expect(reader.json!.canEdit).toBe(false);
    expect((await call('outsider', rulesRoute.GET, 'GET', { id: ids.repo })).status).toBe(404);
  });

  it('adds a rule by hand (Maintain), refuses writers and catch-all rules', async () => {
    const body = {
      text: 'Do not ask for tests of route handlers.',
      pathGlob: 'src/app/api/**',
      category: null,
    };
    expect((await call('writer', rulesRoute.POST, 'POST', { id: ids.repo }, body)).status).toBe(403);
    const created = await call('maintainer', rulesRoute.POST, 'POST', { id: ids.repo }, body);
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({
      source: 'manual',
      pathGlob: 'src/app/api/**',
      category: null,
      enabled: true,
    });

    const catchAll = await call(
      'maintainer',
      rulesRoute.POST,
      'POST',
      { id: ids.repo },
      { text: 'Be nice.' },
    );
    expect(catchAll.status).toBe(422);
    const badGlob = await call(
      'maintainer',
      rulesRoute.POST,
      'POST',
      { id: ids.repo },
      {
        text: 'x',
        pathGlob: '/abs/**',
      },
    );
    expect(badGlob.status).toBe(400);

    const id = (created.json as RepoRuleDto).id;
    expect(
      (await call('writer', ruleRoute.PATCH, 'PATCH', { id: ids.repo, ruleId: id }, { enabled: false }))
        .status,
    ).toBe(403);
    const off = await call(
      'maintainer',
      ruleRoute.PATCH,
      'PATCH',
      { id: ids.repo, ruleId: id },
      { enabled: false },
    );
    expect(off.json).toMatchObject({ enabled: false, editedBy: users.maintainer.login });
    const cleared = await call(
      'maintainer',
      ruleRoute.PATCH,
      'PATCH',
      { id: ids.repo, ruleId: id },
      { pathGlob: '' },
    );
    expect(cleared.status).toBe(422);
    expect((await call('maintainer', ruleRoute.DELETE, 'DELETE', { id: ids.repo, ruleId: id })).status).toBe(
      204,
    );
    expect(
      (await call('maintainer', ruleRoute.PATCH, 'PATCH', { id: ids.repo, ruleId: id }, { enabled: true }))
        .status,
    ).toBe(404);
  });
});

describe('checks API', () => {
  it('adds, edits, moves and deletes checks; Maintain only; at most 10', async () => {
    const add = (name: string) =>
      call(
        'maintainer',
        checksRoute.POST,
        'POST',
        { id: ids.repo },
        { name, instructions: `Check ${name}.`, mode: 'warning' },
      );
    expect(
      (
        await call(
          'writer',
          checksRoute.POST,
          'POST',
          { id: ids.repo },
          { name: 'x', instructions: 'y', mode: 'off' },
        )
      ).status,
    ).toBe(403);

    const created: RepoCheckDto[] = [];
    for (let i = 1; i <= 9; i++) {
      const res = await add(`Check ${i}`);
      expect(res.status).toBe(201);
      created.push(res.json as unknown as RepoCheckDto);
    }
    expect((await add('Eleventh')).status).toBe(422);

    const list = await call('reader', checksRoute.GET, 'GET', { id: ids.repo });
    expect(list.json).toMatchObject({ canEdit: false, max: 10 });
    const items = list.json!.items as RepoCheckDto[];
    expect(items).toHaveLength(10);
    expect(items[0]).toMatchObject({ name: 'No console.log in src', failedRecent: { failed: 1, of: 1 } });
    expect(items[1]).toMatchObject({ name: 'Check 1', failedRecent: { failed: 0, of: 0 } });

    const first = created[0]!;
    const edited = await call(
      'maintainer',
      checkRoute.PATCH,
      'PATCH',
      { id: ids.repo, checkId: first.id },
      {
        mode: 'error',
        name: 'Prices in cents',
      },
    );
    expect(edited.json).toMatchObject({ name: 'Prices in cents', mode: 'error' });
    const tooLong = await call(
      'maintainer',
      checkRoute.PATCH,
      'PATCH',
      { id: ids.repo, checkId: first.id },
      {
        name: 'x'.repeat(51),
      },
    );
    expect(tooLong.status).toBe(400);

    const up = await call(
      'maintainer',
      checkRoute.PATCH,
      'PATCH',
      { id: ids.repo, checkId: first.id },
      { direction: 'up' },
    );
    expect(up.json).toMatchObject({ position: 0 });
    const order = async () =>
      ((await call('reader', checksRoute.GET, 'GET', { id: ids.repo })).json!.items as RepoCheckDto[]).map(
        (c) => c.name,
      );
    expect((await order()).slice(0, 2)).toEqual(['Prices in cents', 'No console.log in src']);
    await call(
      'maintainer',
      checkRoute.PATCH,
      'PATCH',
      { id: ids.repo, checkId: first.id },
      { direction: 'up' },
    );
    expect((await order())[0]).toBe('Prices in cents');
    await call(
      'maintainer',
      checkRoute.PATCH,
      'PATCH',
      { id: ids.repo, checkId: first.id },
      { direction: 'down' },
    );
    expect((await order()).slice(0, 2)).toEqual(['No console.log in src', 'Prices in cents']);

    expect(
      (await call('writer', checkRoute.DELETE, 'DELETE', { id: ids.repo, checkId: first.id })).status,
    ).toBe(403);
    expect(
      (await call('outsider', checkRoute.DELETE, 'DELETE', { id: ids.repo, checkId: first.id })).status,
    ).toBe(404);
    for (const c of created)
      expect(
        (await call('maintainer', checkRoute.DELETE, 'DELETE', { id: ids.repo, checkId: c.id })).status,
      ).toBe(204);
    expect(await order()).toEqual(['No console.log in src']);
  });

  it('counts failures among each check’s last 20 results only', async () => {
    const repoId = ids.otherRepo;
    const check = await prisma.repoCheck.create({
      data: {
        repoId,
        name: 'Prices in cents',
        instructions: 'Use cents.',
        mode: 'warning',
        createdAt: new Date(Date.now() - 30 * DAY),
      },
    });
    const pr = await prisma.pullRequest.create({
      data: {
        repoId,
        number: 7,
        title: 'Many pushes',
        author: 'ana',
        baseRef: 'main',
        headRef: 'feat/prices',
        headSha: 'c'.repeat(40),
        url: `https://github.com/${login}/other/pull/7`,
        state: 'open',
        openedAt: new Date(Date.now() - 30 * DAY),
      },
    });
    // 22 reviews, oldest first: the two oldest fail (beyond the last 20), then 3 of the newest 20.
    for (let i = 0; i < 22; i++) {
      const at = new Date(Date.now() - (22 - i) * 3_600_000);
      const review = await prisma.review.create({
        data: {
          pullRequestId: pr.id,
          repoId,
          headSha: i.toString(16).padStart(40, '0'),
          status: 'done',
          model: 'claude-sonnet-5-5',
          score: 90,
          passed: true,
          createdAt: at,
          finishedAt: at,
        },
      });
      await prisma.reviewCheckResult.create({
        data: {
          reviewId: review.id,
          repoId,
          checkId: check.id,
          name: check.name,
          mode: 'warning',
          status: i < 2 || i >= 19 ? 'fail' : 'pass',
          reason: 'Checked.',
          createdAt: at,
        },
      });
    }
    const list = await call('outsider', checksRoute.GET, 'GET', { id: repoId });
    expect((list.json!.items as RepoCheckDto[]).find((c) => c.id === check.id)?.failedRecent).toEqual({
      failed: 3,
      of: 20,
    });
  });
});

describe('review detail', () => {
  it('names the checks of the review and the rules that hid findings', async () => {
    const res = await call('reader', reviewRoute.GET, 'GET', { id: ids.review });
    expect(res.status).toBe(200);
    expect(res.json!.checks).toEqual([
      expect.objectContaining({ name: 'No console.log in src', status: 'fail', mode: 'error', line: 34 }),
    ]);
    expect(res.json!.hiddenByRules).toEqual({
      count: 1,
      rules: [
        { id: ids.hiddenRule, text: 'Do not report "parseInt without a radix" (Bug) in src/**.', count: 1 },
      ],
    });
    const rejected = res.json!.rejected as { id: string; suppressedByRule: unknown }[];
    expect(rejected.find((f) => f.id === ids.fHidden)?.suppressedByRule).toEqual({
      id: ids.hiddenRule,
      text: 'Do not report "parseInt without a radix" (Bug) in src/**.',
    });
    expect(res.json!.review).toMatchObject({ passed: true, checkPassed: false, checksFailed: 1 });
  });
});
