/**
 * GET /api/repos/[id]/health against the test database: both scans with their
 * states, findings per hotspot, ownership at one depth, the 30-day review
 * balance, and access. Stubbed session and access snapshot. Own rows, deleted after.
 */
import { randomInt } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CodeScanData, DependencyScanData, UserDto } from '@revo/shared';
import { prisma } from '../../config/prisma';
import type { CodeHealthDto } from '~/types/code-health';

const session = vi.hoisted(() => ({ user: null as UserDto | null }));
vi.mock('~/server/auth/session', () => ({
  getSessionUser: async () => session.user,
  requireUser: async () => session.user,
}));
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

const healthRoute = await import('~/app/api/repos/[id]/health/route');

const base = 500_000_000 + randomInt(1, 90_000_000);
const login = `health-${base}`;
const DAY = 86_400_000;
const now = Date.now();
const ids = { installation: '', repo: '', empty: '' };
const users: Record<'maintainer' | 'reader' | 'outsider', UserDto> = {} as never;

const hotspot = (path: string, commits: number, complexity: number) => ({
  path,
  commits,
  lines: commits * 10,
  authors: 1,
  lastChanged: new Date(now - DAY).toISOString(),
  complexity,
  score: 0.5,
  quadrant: commits > 5 && complexity > 5 ? ('hotspot' as const) : ('calm' as const),
});
const owner = { key: 'maya@example.com', login: 'maya-chen', name: 'Maya Chen', share: 1 };
const folder = (path: string, depth: number, knownBy: number) => ({
  path,
  depth,
  files: 2,
  commits: 4,
  lines: 40,
  knownBy,
  owners: knownBy ? [owner] : [],
  lastTouched: new Date(now - DAY).toISOString(),
});
const codeData: CodeScanData = {
  version: 1,
  headSha: 'a1b2c3d4e5f6',
  defaultBranch: 'main',
  since: new Date(now - 90 * DAY).toISOString(),
  commits: 12,
  truncated: false,
  thresholds: { commits: 5, complexity: 5 },
  files: [hotspot('src/lib/cart.ts', 9, 12.5), hotspot('README.md', 1, 0)],
  folders: [folder('src', 1, 1), folder('src/lib', 2, 1), folder('src/old', 2, 0)],
  people: [{ key: owner.key, login: owner.login, name: owner.name }],
};
const depsData: DependencyScanData = {
  version: 1,
  headSha: 'a1b2c3d4e5f6',
  defaultBranch: 'main',
  checkedAt: new Date(now - 3 * 3_600_000).toISOString(),
  manifests: ['package.json'],
  packages: [],
  errors: [],
};

async function get(as: keyof typeof users, id: string, depth?: number) {
  session.user = users[as];
  const url = `http://localhost/api/repos/${id}/health${depth ? `?depth=${depth}` : ''}`;
  const res = await healthRoute.GET(new NextRequest(url), { params: Promise.resolve({ id }) });
  return { status: res.status, json: (await res.json()) as CodeHealthDto };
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
  const repo = await prisma.repo.create({
    data: { githubId: base + 1, fullName: `${login}/shop`, installationId: installation.id },
  });
  const empty = await prisma.repo.create({
    data: { githubId: base + 2, fullName: `${login}/empty`, installationId: installation.id },
  });
  ids.repo = repo.id;
  ids.empty = empty.id;
  users.maintainer = await makeUser(1, 'maintainer');
  users.reader = await makeUser(2, 'reader');
  users.outsider = await makeUser(3, 'outsider');
  await prisma.repoAccess.createMany({
    data: [
      { userId: users.maintainer.id, repoId: repo.id, permission: 'maintain' },
      { userId: users.maintainer.id, repoId: empty.id, permission: 'maintain' },
      { userId: users.reader.id, repoId: repo.id, permission: 'read' },
    ],
  });

  const pr = await prisma.pullRequest.create({
    data: {
      repoId: repo.id,
      githubId: base + 10,
      number: 256,
      title: 'Persist cart',
      author: 'Maya-Chen',
      authorAvatarUrl: 'https://avatars.example/maya.png',
      headSha: 'a1b2c3d',
      baseRef: 'main',
      headRef: 'cart',
      url: `https://github.com/${login}/shop/pull/256`,
      openedAt: new Date(now - 5 * DAY),
      humanReviewers: ['jonas-weber'],
    },
  });
  const review = await prisma.review.create({
    data: {
      pullRequestId: pr.id,
      repoId: repo.id,
      headSha: 'a1b2c3d',
      status: 'done',
      score: 70,
      model: 'claude-sonnet-5-5',
    },
  });
  const finding = (title: string, verified: boolean, index: number) => ({
    reviewId: review.id,
    index,
    category: 'bug',
    severity: 'major' as const,
    file: 'src/lib/cart.ts',
    lineStart: 1,
    lineEnd: 2,
    title,
    explanation: 'x',
    suggestion: 'y',
    snippet: 'z',
    confidence: 0.9,
    verified,
  });
  await prisma.finding.createMany({
    data: [
      finding('Cart total wrong', true, 0),
      finding('cart total WRONG', true, 1),
      finding('Noise', false, 2),
    ],
  });
  await prisma.repoScan.createMany({
    data: [
      {
        repoId: repo.id,
        kind: 'code',
        status: 'done',
        headSha: codeData.headSha,
        defaultBranch: 'main',
        data: codeData,
        dataAt: new Date(now - 3_600_000),
        startedAt: new Date(now - 3_700_000),
        finishedAt: new Date(now - 3_600_000),
      },
      {
        repoId: repo.id,
        kind: 'dependencies',
        status: 'failed',
        trigger: 'manual',
        data: depsData,
        dataAt: new Date(now - 2 * DAY),
        error: 'npm registry did not answer',
        startedAt: new Date(now - 3_700_000),
        finishedAt: new Date(now - 3_600_000),
      },
    ],
  });
});

afterAll(async () => {
  await prisma.installation.deleteMany({ where: { id: ids.installation } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(users).map((u) => u.id) } } });
  await prisma.$disconnect();
});

describe('GET /api/repos/[id]/health', () => {
  it('returns both scans, findings per hotspot and ownership at depth 2 by default', async () => {
    const { status, json } = await get('maintainer', ids.repo);
    expect(status).toBe(200);
    expect(json.canEdit).toBe(true);
    expect(json.code.status).toBe('done');
    expect(json.code.data?.commits).toBe(12);
    const [cart, readme] = json.code.data!.hotspots;
    expect(cart).toMatchObject({
      path: 'src/lib/cart.ts',
      findings: { count: 1, prs: [{ number: 256, title: 'Persist cart' }] },
    });
    expect(readme!.findings).toEqual({ count: 0, prs: [] });
    expect(json.code.data!.folders.map((f) => f.path)).toEqual(['src/lib']);
    expect(json.code.data!.avatars['maya-chen']).toBe('https://avatars.example/maya.png');

    // A failed scan keeps its error and the last good data.
    expect(json.dependencies).toMatchObject({
      status: 'failed',
      trigger: 'manual',
      error: 'npm registry did not answer',
      data: { manifests: ['package.json'] },
    });
    expect(json.reviewBalance).toEqual([
      { login: 'jonas-weber', given: 1, received: 0 },
      { login: 'Maya-Chen', given: 0, received: 1 },
    ]);
  });

  it('follows ?depth= and is read-only for readers', async () => {
    const { json } = await get('reader', ids.repo, 1);
    expect(json.canEdit).toBe(false);
    expect(json.code.data!.folders.map((f) => f.path)).toEqual(['src']);
  });

  it('says "never" for a repo with no scan, and 404 for another user', async () => {
    const { json } = await get('maintainer', ids.empty);
    expect(json.code).toMatchObject({ status: 'never', data: null });
    expect(json.dependencies).toMatchObject({ status: 'never', data: null });
    expect(json.reviewBalance).toEqual([]);
    expect((await get('outsider', ids.repo)).status).toBe(404);
  });
});
