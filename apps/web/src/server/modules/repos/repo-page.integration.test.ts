/**
 * Repo page API against the test database (TEST_DATABASE_URL via vitest.config.ts):
 * GET /api/repos/[id] with a stubbed session and access snapshot. The row is the
 * same as the /repos table's, the role decides `canEdit`, and a repo the user
 * cannot see answers 404 like an unknown one. Creates its own rows, deletes them after.
 */
import { randomInt } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@revo/db';
import type { UserDto } from '@revo/shared';
import type { RepoPageDto } from '~/types/repo-page';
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

const repoRoute = await import('~/app/api/repos/[id]/route');
const { repoPageService } = await import('./repo-page.service');
const { reposService } = await import('./repos.service');

const base = 710_000_000 + randomInt(1, 90_000_000);
const login = `repo-page-${base}`;
const ids = { installation: '', alpha: '', beta: '' };
const users: Record<'admin' | 'reader' | 'outsider', UserDto> = {} as never;

async function get(as: keyof typeof users, id: string) {
  session.user = users[as];
  const res = await repoRoute.GET(new NextRequest(`http://localhost/api/repos/${id}`), {
    params: Promise.resolve({ id }),
  });
  return { status: res.status, json: (await res.json()) as RepoPageDto };
}

async function makeUser(n: number, name: string): Promise<UserDto> {
  const user = await prisma.user.create({ data: { githubId: base + 100 + n, login: `${name}-${base}` } });
  return { id: user.id, githubId: Number(user.githubId), login: user.login, name: null, avatarUrl: null };
}

beforeAll(async () => {
  const installation = await prisma.installation.create({
    data: { githubId: base, accountLogin: login, accountType: 'Organization', accountGithubId: base },
  });
  ids.installation = installation.id;
  const alpha = await prisma.repo.create({
    data: {
      githubId: base + 1,
      fullName: `${login}/alpha`,
      installationId: installation.id,
      settings: {
        create: { model: 'claude-haiku-5-5', threshold: 80, monthlyBudgetUsd: new Prisma.Decimal(15) },
      },
    },
  });
  const beta = await prisma.repo.create({
    data: { githubId: base + 2, fullName: `${login}/beta`, installationId: installation.id, enabled: false },
  });
  ids.alpha = alpha.id;
  ids.beta = beta.id;
  users.admin = await makeUser(1, 'admin');
  users.reader = await makeUser(2, 'reader');
  users.outsider = await makeUser(3, 'outsider');
  await prisma.repoAccess.createMany({
    data: [
      { userId: users.admin.id, repoId: alpha.id, permission: 'admin' },
      { userId: users.admin.id, repoId: beta.id, permission: 'maintain' },
      { userId: users.reader.id, repoId: alpha.id, permission: 'read' },
    ],
  });
  const pr = await prisma.pullRequest.create({
    data: {
      repoId: alpha.id,
      number: 7,
      title: 'Add checkout',
      author: 'ana',
      baseRef: 'main',
      headRef: 'feat/checkout',
      headSha: 'b'.repeat(40),
      url: `https://github.com/${login}/alpha/pull/7`,
      state: 'open',
      openedAt: new Date(Date.now() - 3 * 86_400_000),
    },
  });
  await prisma.review.create({
    data: {
      pullRequestId: pr.id,
      repoId: alpha.id,
      headSha: pr.headSha,
      status: 'done',
      score: 88,
      label: 'good_to_merge',
      model: 'claude-haiku-5-5',
      passed: true,
      createdAt: new Date(Date.now() - 86_400_000),
    },
  });
});

afterAll(async () => {
  await prisma.installation.deleteMany({ where: { id: ids.installation } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(users).map((u) => u.id) } } });
  await prisma.$disconnect();
});

describe('GET /api/repos/[id]', () => {
  it('returns the /repos row of the repo, its threshold, who pays and the role', async () => {
    const res = await get('admin', ids.alpha);
    expect(res.status).toBe(200);
    const [row] = (await reposService.list([ids.alpha])).items;
    expect(res.json.repo).toEqual(row);
    expect(res.json).toMatchObject({
      repo: { fullName: `${login}/alpha`, model: 'claude-haiku-5-5', avgScore: 88, enabled: true },
      installation: { id: ids.installation, accountLogin: login, suspended: false },
      permission: 'admin',
      canEdit: true,
      threshold: 80,
      paidBy: 'Free tier',
    });
  });

  it('uses the default threshold for a repo without settings', async () => {
    const res = await get('admin', ids.beta);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      repo: { enabled: false, prsReviewed: 0, avgScore: null, lastReviewAt: null },
      permission: 'maintain',
      canEdit: true,
      threshold: 70,
    });
  });

  it('lets a reader see the page without editing', async () => {
    const res = await get('reader', ids.alpha);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ permission: 'read', canEdit: false });
  });

  it('answers 404 for a repo the user cannot see and for an unknown id', async () => {
    expect((await get('reader', ids.beta)).status).toBe(404);
    expect((await get('outsider', ids.alpha)).status).toBe(404);
    expect((await get('admin', 'nope')).status).toBe(404);
  });
});

describe('repoPageService.head', () => {
  it('names an accessible repo and hides the others', async () => {
    expect(await repoPageService.head(ids.alpha, [ids.alpha])).toEqual({
      id: ids.alpha,
      fullName: `${login}/alpha`,
      owner: login,
      name: 'alpha',
    });
    expect(await repoPageService.head(ids.beta, [ids.alpha])).toBeNull();
    expect(await repoPageService.head('nope', ['nope'])).toBeNull();
  });
});
