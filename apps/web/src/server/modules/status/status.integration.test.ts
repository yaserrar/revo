/**
 * GET /api/status against the test database (TEST_DATABASE_URL via
 * vitest.config.ts): the five cases of the reviews-blocked banner (spec F15).
 * The route handler runs with a stubbed session and access snapshot; the free
 * tier knobs are pinned here so the root .env does not change the outcome.
 * Creates its own installations, repos, users and ledger rows, deletes them after.
 */
import { randomInt } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startOfNextUtcMonth, type UserDto } from '@revo/shared';
import type * as EnvModule from '~/server/config/env';
import type { AppStatusDto, BlockedReasonDto } from '~/types/status';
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
  const row = async (userId: string, repoId: string) => {
    const found = (await rows(userId)).find((r) => r.repoId === repoId);
    if (!found) throw notFound('Repo');
    return found;
  };
  return {
    accessibleRepoIds: async (userId: string) => (await rows(userId)).map((r) => r.repoId),
    assertRepoAccess: async (userId: string, repoId: string) => void (await row(userId, repoId)),
    repoPermission: async (userId: string, repoId: string) => (await row(userId, repoId)).permission,
  };
});
const knobs = vi.hoisted(() => ({
  FREE_REVIEWS_PER_MONTH: 3,
  FREE_MONTHLY_CAP_USD: 1_000_000_000,
  REVO_OWNER_ACCOUNTS: [] as string[],
}));
vi.mock('~/server/config/env', async (importOriginal) => {
  const actual = await importOriginal<typeof EnvModule>();
  return {
    ...actual,
    env: new Proxy(actual.env, {
      get: (target, key) => (key in knobs ? knobs[key as keyof typeof knobs] : Reflect.get(target, key)),
    }),
  };
});

const statusRoute = await import('~/app/api/status/route');

const base = 600_000_000 + randomInt(1, 90_000_000);
const logins = {
  free: `status-free-${base}`,
  owner: `status-owner-${base}`,
  suspended: `status-suspended-${base}`,
};
const ids = { free: '', owner: '', suspended: '', freeRepo: '', ownerRepo: '', overBudget: '' };
const users: Record<'admin' | 'reader' | 'outsider', UserDto> = {} as never;

async function status(as: keyof typeof users): Promise<{ code: number; body: AppStatusDto }> {
  session.user = users[as];
  const res = await statusRoute.GET(new NextRequest('http://localhost/api/status'), {
    params: Promise.resolve({}),
  });
  return { code: res.status, body: (await res.json()) as AppStatusDto };
}

const ofKind = <K extends BlockedReasonDto['kind']>(body: AppStatusDto, kind: K) =>
  body.blocked.filter((b): b is Extract<BlockedReasonDto, { kind: K }> => b.kind === kind);

async function makeUser(n: number, name: string): Promise<UserDto> {
  const user = await prisma.user.create({ data: { githubId: base + 100 + n, login: `${name}-${base}` } });
  return { id: user.id, githubId: Number(user.githubId), login: user.login, name: null, avatarUrl: null };
}

/** `count` free reviews billed this month to an account (the ledger the free tier counts). */
function ledgerRows(login: string, accountGithubId: number, count: number) {
  return prisma.freeTierUsage.createMany({
    data: Array.from({ length: count }, () => ({
      accountGithubId,
      accountLogin: login,
      costUsd: '0.050000',
    })),
  });
}

beforeAll(async () => {
  const installation = (n: number, login: string, extra: { suspendedAt?: Date } = {}) =>
    prisma.installation.create({
      data: {
        githubId: base + n,
        accountLogin: login,
        accountType: 'Organization',
        accountGithubId: base + n,
        ...extra,
      },
    });
  const free = await installation(1, logins.free);
  const owner = await installation(2, logins.owner);
  const suspended = await installation(3, logins.suspended, { suspendedAt: new Date() });
  Object.assign(ids, { free: free.id, owner: owner.id, suspended: suspended.id });

  const repo = (n: number, installationId: string, fullName: string, budget: number, enabled = true) =>
    prisma.repo.create({
      data: {
        githubId: base + 10 + n,
        fullName,
        installationId,
        enabled,
        settings: { create: { monthlyBudgetUsd: budget } },
      },
    });
  ids.freeRepo = (await repo(1, free.id, `${logins.free}/alpha`, 50)).id;
  ids.ownerRepo = (await repo(2, owner.id, `${logins.owner}/beta`, 50)).id;
  ids.overBudget = (await repo(3, owner.id, `${logins.owner}/gamma`, 1)).id;
  const suspendedRepo = await repo(4, suspended.id, `${logins.suspended}/delta`, 0);
  // Reviews off: a $0 budget there is not a reason to warn.
  const pausedRepo = await repo(5, owner.id, `${logins.owner}/epsilon`, 0, false);

  await prisma.reviewCost.createMany({
    data: [
      { repoId: ids.overBudget, costUsd: '0.750000' },
      { repoId: ids.overBudget, costUsd: '0.500000' },
      { repoId: ids.ownerRepo, costUsd: '1.000000' },
    ],
  });

  users.admin = await makeUser(1, 'admin');
  users.reader = await makeUser(2, 'reader');
  users.outsider = await makeUser(3, 'outsider');
  await prisma.repoAccess.createMany({
    data: [
      ...[ids.freeRepo, ids.ownerRepo, ids.overBudget, suspendedRepo.id, pausedRepo.id].map((repoId) => ({
        userId: users.admin.id,
        repoId,
        permission: 'admin' as const,
      })),
      { userId: users.reader.id, repoId: ids.freeRepo, permission: 'read' },
    ],
  });
});

afterAll(async () => {
  await prisma.installation.deleteMany({ where: { id: { in: [ids.free, ids.owner, ids.suspended] } } });
  await prisma.freeTierUsage.deleteMany({ where: { accountLogin: { in: Object.values(logins) } } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(users).map((u) => u.id) } } });
});

beforeEach(async () => {
  knobs.FREE_REVIEWS_PER_MONTH = 3;
  knobs.FREE_MONTHLY_CAP_USD = 1_000_000_000;
  knobs.REVO_OWNER_ACCOUNTS = [logins.owner];
  await prisma.freeTierUsage.deleteMany({ where: { accountLogin: { in: Object.values(logins) } } });
});

describe('GET /api/status', () => {
  it('reports nothing while the account has free reviews left and no budget is reached', async () => {
    await ledgerRows(logins.free, base + 1, 2);
    const { code, body } = await status('reader');
    expect(code).toBe(200);
    expect(body).toEqual({ blocked: [] });
  });

  it('free_limit: a non-owner account used FREE_REVIEWS_PER_MONTH reviews this month', async () => {
    await ledgerRows(logins.free, base + 1, 3);
    const admin = ofKind((await status('admin')).body, 'free_limit');
    expect(admin).toEqual([
      {
        kind: 'free_limit',
        accountLogin: logins.free,
        resetsAt: startOfNextUtcMonth(new Date()).toISOString(),
        canEdit: true,
      },
    ]);
    // A reader sees the notice without the "Add an API key" action.
    const reader = (await status('reader')).body;
    expect(reader.blocked).toEqual([{ ...admin[0], canEdit: false }]);
  });

  it('an owner account is never free_limit, however many reviews it ran', async () => {
    await ledgerRows(logins.owner, base + 2, 10);
    const body = (await status('admin')).body;
    expect(ofKind(body, 'free_limit').map((b) => b.accountLogin)).not.toContain(logins.owner);

    knobs.REVO_OWNER_ACCOUNTS = [];
    const asFree = ofKind((await status('admin')).body, 'free_limit');
    expect(asFree.map((b) => b.accountLogin)).toContain(logins.owner);
  });

  it("free_paused: Revo's free-tier spend reached the monthly cap", async () => {
    knobs.FREE_MONTHLY_CAP_USD = 0;
    await ledgerRows(logins.free, base + 1, 3);
    const admin = (await status('admin')).body;
    expect(ofKind(admin, 'free_paused')).toEqual([{ kind: 'free_paused', canEdit: true }]);
    // Paused covers every free account: no separate used-up line.
    expect(ofKind(admin, 'free_limit')).toEqual([]);
    expect(ofKind((await status('reader')).body, 'free_paused')).toEqual([
      { kind: 'free_paused', canEdit: false },
    ]);
  });

  it('suspended: the App is suspended on an account', async () => {
    const body = (await status('admin')).body;
    expect(ofKind(body, 'suspended')).toEqual([{ kind: 'suspended', accountLogin: logins.suspended }]);
    // Its $0 budget is not reported on top: nothing runs there anyway.
    const budget = ofKind(body, 'budget')[0];
    expect(budget?.repos.map((r) => r.fullName)).not.toContain(`${logins.suspended}/delta`);
  });

  it('budget: repos whose spend this month reached their budget, reviews-off repos left out', async () => {
    const body = (await status('admin')).body;
    expect(ofKind(body, 'budget')).toEqual([
      {
        kind: 'budget',
        repos: [{ id: ids.overBudget, fullName: `${logins.owner}/gamma`, spentUsd: 1.25, budgetUsd: 1 }],
      },
    ]);
    expect((await status('reader')).body.blocked).toEqual([]);
  });

  it('a user without repos gets an empty status', async () => {
    const { code, body } = await status('outsider');
    expect(code).toBe(200);
    expect(body).toEqual({ blocked: [] });
  });
});
