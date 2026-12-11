/**
 * Digest and "Refresh now" API against the test database (TEST_DATABASE_URL via
 * vitest.config.ts): the route handlers end to end with a stubbed session and
 * access snapshot, and a recording stand-in for the insights queue (no Redis).
 * Settings round trip (the Slack URL never comes back), who may change them,
 * the preview, test sends and their per-user-and-repo limit, refresh and its
 * per-repo limit, and signed unsubscribe links. Creates its own installation,
 * repos and users, and deletes them after.
 */
import { randomInt } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { digestUnsubscribeMessage, digestUnsubscribeUrl, type UserDto } from '@revo/shared';
import { createSigner } from '@revo/shared/secret-box';
import { prisma } from '../../config/prisma';
import { decryptSecret } from '../../security/crypto';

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
const queue = vi.hoisted(() => ({ jobs: [] as { payload: Record<string, unknown>; nonce?: string }[] }));
vi.mock('~/server/queue/insights-queue', () => ({
  enqueueInsights: async (payload: Record<string, unknown>, nonce?: string) => {
    queue.jobs.push({ payload, nonce });
    return { jobId: `job-${payload.kind as string}-${nonce ?? 'none'}` };
  },
}));

const digestRoute = await import('~/app/api/repos/[id]/digest/route');
const slackRoute = await import('~/app/api/repos/[id]/digest/slack-webhook/route');
const previewRoute = await import('~/app/api/repos/[id]/digest/preview/route');
const testRoute = await import('~/app/api/repos/[id]/digest/test/route');
const refreshRoute = await import('~/app/api/repos/[id]/refresh/route');
const unsubscribeRoute = await import('~/app/api/digest/unsubscribe/route');

const base = 600_000_000 + randomInt(1, 90_000_000);
const login = `digest-${base}`;
const WEBHOOK = 'http://localhost:4830/slack/hooks/T000/B000/secret-wxyz';

const ids = { installation: '', repoA: '', repoB: '', repoC: '' };
const users: Record<'maintainer' | 'reader' | 'outsider', UserDto> = {} as never;

type Handler = (req: NextRequest, c: { params: Promise<unknown> }) => Promise<Response>;

async function call(
  as: keyof typeof users | null,
  handler: Handler,
  method: string,
  options: { id?: string; body?: unknown } = {},
) {
  session.user = as ? users[as] : null;
  const req = new NextRequest('http://localhost/api/test', {
    method,
    headers: {
      'x-forwarded-for': '203.0.113.7',
      ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const res = await handler(req, { params: Promise.resolve({ id: options.id ?? '' }) });
  const text = await res.text();
  return { status: res.status, text, json: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

async function makeUser(n: number, name: string): Promise<UserDto> {
  const user = await prisma.user.create({ data: { githubId: base + 100 + n, login: `${name}-${base}` } });
  return { id: user.id, githubId: Number(user.githubId), login: user.login, name: null, avatarUrl: null };
}

const settings = (overrides: Record<string, unknown> = {}) => ({
  enabled: true,
  channel: 'email',
  recipients: ['Maya@Example.com', 'jonas@example.com'],
  weekday: 3,
  ...overrides,
});

beforeAll(async () => {
  const installation = await prisma.installation.create({
    data: { githubId: base, accountLogin: login, accountType: 'Organization', accountGithubId: base },
  });
  ids.installation = installation.id;
  for (const [key, n] of [
    ['repoA', 1],
    ['repoB', 2],
    ['repoC', 3],
  ] as const) {
    const repo = await prisma.repo.create({
      data: { githubId: base + n, fullName: `${login}/${key}`, installationId: installation.id },
    });
    ids[key] = repo.id;
  }
  users.maintainer = await makeUser(1, 'maintainer');
  users.reader = await makeUser(2, 'reader');
  users.outsider = await makeUser(3, 'outsider');
  await prisma.repoAccess.createMany({
    data: [
      { userId: users.maintainer.id, repoId: ids.repoA, permission: 'maintain' },
      { userId: users.maintainer.id, repoId: ids.repoB, permission: 'admin' },
      { userId: users.maintainer.id, repoId: ids.repoC, permission: 'maintain' },
      { userId: users.reader.id, repoId: ids.repoA, permission: 'read' },
    ],
  });
});

afterAll(async () => {
  await prisma.installation.deleteMany({ where: { id: ids.installation } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(users).map((u) => u.id) } } });
  await prisma.$disconnect();
});

beforeEach(() => {
  queue.jobs = [];
});

describe('digest settings', () => {
  it('starts with the defaults, read-only for readers and hidden from outsiders', async () => {
    const reader = await call('reader', digestRoute.GET, 'GET', { id: ids.repoA });
    expect(reader.status).toBe(200);
    expect(reader.json).toMatchObject({
      enabled: false,
      channel: 'email',
      recipients: [],
      weekday: 1,
      hourUtc: 8,
      slack: { saved: false, hint: null },
      lastTest: null,
      canEdit: false,
      saved: false,
    });
    expect((await call('outsider', digestRoute.GET, 'GET', { id: ids.repoA })).status).toBe(404);
    expect((await call(null, digestRoute.GET, 'GET', { id: ids.repoA })).status).toBe(401);
  });

  it('saves for maintainers only, lowercases addresses and refuses an empty email digest', async () => {
    const denied = await call('reader', digestRoute.PUT, 'PUT', { id: ids.repoA, body: settings() });
    expect(denied.status).toBe(403);

    const empty = await call('maintainer', digestRoute.PUT, 'PUT', {
      id: ids.repoA,
      body: settings({ recipients: [] }),
    });
    expect(empty.status).toBe(400);

    const saved = await call('maintainer', digestRoute.PUT, 'PUT', { id: ids.repoA, body: settings() });
    expect(saved.status).toBe(200);
    expect(saved.json).toMatchObject({
      enabled: true,
      channel: 'email',
      recipients: ['maya@example.com', 'jonas@example.com'],
      weekday: 3,
      canEdit: true,
      saved: true,
    });
    const row = await prisma.repoDigest.findUniqueOrThrow({ where: { repoId: ids.repoA } });
    expect(row.updatedBy).toBe(users.maintainer.login);
  });

  it('keeps the Slack webhook encrypted and never returns it', async () => {
    const missing = await call('maintainer', digestRoute.PUT, 'PUT', {
      id: ids.repoA,
      body: settings({ channel: 'slack' }),
    });
    expect(missing.status).toBe(422);
    expect(missing.json?.message).toBe('Add a Slack webhook URL.');

    const foreign = await call('maintainer', digestRoute.PUT, 'PUT', {
      id: ids.repoA,
      body: settings({ channel: 'slack', slackWebhookUrl: 'https://evil.example/hook' }),
    });
    expect(foreign.status).toBe(422);

    const saved = await call('maintainer', digestRoute.PUT, 'PUT', {
      id: ids.repoA,
      body: settings({ channel: 'slack', slackWebhookUrl: WEBHOOK }),
    });
    expect(saved.status).toBe(200);
    expect(saved.text).not.toContain('secret-wxyz');
    expect(saved.json?.slack).toEqual({ saved: true, hint: 'wxyz' });
    const row = await prisma.repoDigest.findUniqueOrThrow({ where: { repoId: ids.repoA } });
    expect(row.slackWebhookEnc).not.toContain('secret');
    expect(decryptSecret(row.slackWebhookEnc!)).toBe(WEBHOOK);

    // Absent = keep the saved URL.
    const kept = await call('maintainer', digestRoute.PUT, 'PUT', {
      id: ids.repoA,
      body: settings({ channel: 'slack', weekday: 5 }),
    });
    expect(kept.status).toBe(200);
    expect(kept.json?.slack).toEqual({ saved: true, hint: 'wxyz' });

    const read = await call('reader', digestRoute.GET, 'GET', { id: ids.repoA });
    expect(read.text).not.toContain('hooks/T000');

    // Not while the digest goes to Slack.
    const busy = await call('maintainer', slackRoute.DELETE, 'DELETE', { id: ids.repoA });
    expect(busy.status).toBe(409);
    await call('maintainer', digestRoute.PUT, 'PUT', { id: ids.repoA, body: settings() });
    expect((await call('reader', slackRoute.DELETE, 'DELETE', { id: ids.repoA })).status).toBe(403);
    const removed = await call('maintainer', slackRoute.DELETE, 'DELETE', { id: ids.repoA });
    expect(removed.status).toBe(200);
    expect(removed.json?.slack).toEqual({ saved: false, hint: null });
  });
});

describe('preview and test', () => {
  it('previews this week for readers too', async () => {
    const preview = await call('reader', previewRoute.GET, 'GET', { id: ids.repoA });
    expect(preview.status).toBe(200);
    expect(preview.json?.subject).toMatch(/^repoA: Revo raised no problems \(/);
    expect(preview.json?.html).toContain('<!DOCTYPE html>');
    expect(preview.json?.text).toContain(`/repos/${ids.repoA}?range=7d`);
    expect((await call('outsider', previewRoute.GET, 'GET', { id: ids.repoA })).status).toBe(404);
  });

  it('needs saved settings, then queues tests up to 3 an hour per user and repo', async () => {
    const unsaved = await call('maintainer', testRoute.POST, 'POST', { id: ids.repoB, body: {} });
    expect(unsaved.status).toBe(409);
    expect((await call('reader', testRoute.POST, 'POST', { id: ids.repoA, body: {} })).status).toBe(403);

    const first = await call('maintainer', testRoute.POST, 'POST', { id: ids.repoA, body: {} });
    expect(first.status).toBe(202);
    expect(queue.jobs[0]!.payload).toMatchObject({
      kind: 'digest',
      repoId: ids.repoA,
      repoGithubId: base + 1,
      test: { email: 'maya@example.com', requestedByUserId: users.maintainer.id },
    });
    expect(queue.jobs[0]!.nonce).toBeTruthy();
    const second = await call('maintainer', testRoute.POST, 'POST', {
      id: ids.repoA,
      body: { email: 'Someone@Example.com' },
    });
    expect(second.status).toBe(202);
    expect(queue.jobs[1]!.payload).toMatchObject({ test: { email: 'someone@example.com' } });
    expect((await call('maintainer', testRoute.POST, 'POST', { id: ids.repoA, body: {} })).status).toBe(202);
    const limited = await call('maintainer', testRoute.POST, 'POST', { id: ids.repoA, body: {} });
    expect(limited.status).toBe(429);
    expect((limited.json?.details as { retryAfterSec: number }).retryAfterSec).toBeGreaterThan(0);
    expect(queue.jobs).toHaveLength(3);
  });

  it('shows the last test from its delivery', async () => {
    await prisma.digestDelivery.create({
      data: {
        repoId: ids.repoA,
        kind: 'test',
        week: '2026-W50',
        channel: 'email',
        status: 'failed',
        error: 'SMTP refused',
      },
    });
    const read = await call('maintainer', digestRoute.GET, 'GET', { id: ids.repoA });
    expect(read.json?.lastTest).toMatchObject({ status: 'failed', error: 'SMTP refused' });
  });
});

describe('refresh now', () => {
  it('queues a snapshot of today and a scan, limited per user and repo', async () => {
    expect((await call('reader', refreshRoute.POST, 'POST', { id: ids.repoA })).status).toBe(403);
    expect((await call('outsider', refreshRoute.POST, 'POST', { id: ids.repoA })).status).toBe(404);

    const first = await call('maintainer', refreshRoute.POST, 'POST', { id: ids.repoC });
    expect(first.status).toBe(202);
    expect((first.json?.queued as { kind: string }[]).map((q) => q.kind)).toEqual(['snapshot', 'scan']);
    expect(queue.jobs.map((j) => j.payload)).toEqual([
      {
        kind: 'snapshot',
        repoId: ids.repoC,
        repoGithubId: base + 3,
        day: new Date().toISOString().slice(0, 10),
      },
      {
        kind: 'scan',
        repoId: ids.repoC,
        repoGithubId: base + 3,
        installationGithubId: base,
        repoFullName: `${login}/repoC`,
        trigger: 'manual',
      },
    ]);
    expect(queue.jobs.every((j) => j.nonce)).toBe(true);
    await call('maintainer', refreshRoute.POST, 'POST', { id: ids.repoC });
    await call('maintainer', refreshRoute.POST, 'POST', { id: ids.repoC });
    const limited = await call('maintainer', refreshRoute.POST, 'POST', { id: ids.repoC });
    expect(limited.status).toBe(429);
    expect((limited.json?.details as { retryAfterSec: number }).retryAfterSec).toBeGreaterThan(0);

    // Another repo is not held back by the first one's limit.
    expect((await call('maintainer', refreshRoute.POST, 'POST', { id: ids.repoB })).status).toBe(202);
  });

  it('refuses a suspended installation', async () => {
    await prisma.installation.update({ where: { id: ids.installation }, data: { suspendedAt: new Date() } });
    try {
      const res = await call('maintainer', refreshRoute.POST, 'POST', { id: ids.repoA });
      expect(res.status).toBe(409);
      expect(queue.jobs).toHaveLength(0);
    } finally {
      await prisma.installation.update({ where: { id: ids.installation }, data: { suspendedAt: null } });
    }
  });
});

describe('unsubscribe', () => {
  const signer = createSigner({ authSecret: process.env.AUTH_SECRET });
  const link = (
    repoId: string,
    email: string,
    token = signer.sign(digestUnsubscribeMessage(repoId, email)),
  ) => {
    const url = new URL(digestUnsubscribeUrl('http://localhost', repoId, email, token));
    return { r: url.searchParams.get('r')!, e: url.searchParams.get('e')!, t: url.searchParams.get('t')! };
  };

  it('removes the address of a signed link, without a session', async () => {
    await call('maintainer', digestRoute.PUT, 'PUT', { id: ids.repoA, body: settings() });
    const forged = await call(null, unsubscribeRoute.POST, 'POST', {
      body: link(
        ids.repoA,
        'jonas@example.com',
        signer.sign(digestUnsubscribeMessage(ids.repoB, 'jonas@example.com')),
      ),
    });
    expect(forged.status).toBe(400);
    const res = await call(null, unsubscribeRoute.POST, 'POST', {
      body: link(ids.repoA, 'jonas@example.com'),
    });
    expect(res.status).toBe(204);
    const row = await prisma.repoDigest.findUniqueOrThrow({ where: { repoId: ids.repoA } });
    expect(row.recipients).toEqual(['maya@example.com']);
    // A second click changes nothing and still answers 204.
    const again = await call(null, unsubscribeRoute.POST, 'POST', {
      body: link(ids.repoA, 'jonas@example.com'),
    });
    expect(again.status).toBe(204);
  });
});
