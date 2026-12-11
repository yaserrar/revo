/**
 * The Repos table against the test database (TEST_DATABASE_URL via
 * vitest.config.ts): PRs reviewed and the average score over the fixed 30-day
 * window (spec D2), the newest review of any age, this month's spend and the
 * paused state. Creates its own installation with unique GitHub ids and
 * deletes it (cascade) afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveWindow } from '@revo/shared';
import { prisma } from '../../config/prisma';
import { reposService } from './repos.service';

// 00:30 UTC: the window holds 29 full days and 30 minutes of today.
const now = new Date('2026-06-15T00:30:00.000Z');
const { from } = resolveWindow('30d', now);
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(now.getTime() - hours * HOUR);
const base = 910_000_000 + Math.floor(Math.random() * 80_000_000);

const ids = { installation: '', busy: '', quiet: '', fresh: '' };

async function pr(repoId: string, number: number) {
  return prisma.pullRequest.create({
    data: {
      repoId,
      number,
      title: `Change ${number}`,
      author: 'ana',
      baseRef: 'main',
      headRef: `feat/${number}`,
      headSha: `${number}`.padEnd(40, '0'),
      url: `https://github.com/test/r/pull/${number}`,
      state: 'open',
      openedAt: ago(24 * 60),
    },
  });
}

async function review(
  repoId: string,
  pullRequestId: string,
  sha: string,
  createdAt: Date,
  status: 'done' | 'failed' | 'queued',
  score: number | null = null,
) {
  await prisma.review.create({
    data: {
      pullRequestId,
      repoId,
      headSha: sha.repeat(40).slice(0, 40),
      status,
      score,
      passed: score === null ? null : score >= 70,
      model: 'claude-sonnet-5-5',
      createdAt,
    },
  });
}

beforeAll(async () => {
  const inst = await prisma.installation.create({
    data: { githubId: base, accountLogin: `itest-repos-${base}`, accountType: 'Organization' },
  });
  ids.installation = inst.id;
  const make = (offset: number, name: string) =>
    prisma.repo.create({
      data: {
        githubId: base + offset,
        fullName: `itest-repos-${base}/${name}`,
        installationId: inst.id,
        settings: { create: { monthlyBudgetUsd: 5 } },
      },
    });
  const [busy, quiet, fresh] = await Promise.all([make(1, 'busy'), make(2, 'quiet'), make(3, 'fresh')]);
  Object.assign(ids, { busy: busy.id, quiet: quiet.id, fresh: fresh.id });

  // busy: one PR reviewed after two pushes, one reviewed at the very start of the window,
  // one reviewed just before it, one only reviewed 40 days ago, and a failed run (newest).
  const [twice, edge, before, old, failed] = await Promise.all([
    pr(busy.id, 1),
    pr(busy.id, 2),
    pr(busy.id, 3),
    pr(busy.id, 4),
    pr(busy.id, 5),
  ]);
  await review(busy.id, twice.id, 'a', ago(30), 'done', 80);
  await review(busy.id, twice.id, 'b', ago(2), 'done', 90);
  await review(busy.id, edge.id, 'c', from, 'done', 70);
  await review(busy.id, before.id, 'd', new Date(from.getTime() - 1), 'done', 10);
  await review(busy.id, old.id, 'e', ago(24 * 40), 'done', 20);
  await review(busy.id, failed.id, 'f', ago(1), 'failed');
  await prisma.reviewCost.createMany({
    data: [
      { repoId: busy.id, costUsd: '0.400000', spentAt: ago(2) },
      // Last month: not this month's spend.
      { repoId: busy.id, costUsd: '9.000000', spentAt: ago(24 * 20) },
    ],
  });

  // quiet: reviewed, but not in the last 30 days.
  const quietPr = await pr(quiet.id, 6);
  await review(quiet.id, quietPr.id, 'g', ago(24 * 45), 'done', 95);
});

afterAll(async () => {
  await prisma.installation.delete({ where: { id: ids.installation } });
});

describe('reposService.list', () => {
  it('counts PRs reviewed and averages scores over the 30-day window only', async () => {
    const list = await reposService.list([ids.busy, ids.quiet, ids.fresh], now);
    expect(list.items.map((r) => r.name)).toEqual(['busy', 'fresh', 'quiet']);
    const busy = list.items.find((r) => r.id === ids.busy)!;
    // PRs 1 (two runs, counted once) and 2 (exactly at the window start); not 3, 4 or the failed 5.
    expect(busy.prsReviewed).toBe(2);
    expect(busy.avgScore).toBe(80); // (80 + 90 + 70) / 3: one value per finished review.
    expect(busy.lastReviewAt).toBe(ago(1).toISOString());
  });

  it('keeps the last review of an idle repo and says nothing for one never reviewed', async () => {
    const list = await reposService.list([ids.quiet, ids.fresh], now);
    const quiet = list.items.find((r) => r.id === ids.quiet)!;
    expect(quiet).toMatchObject({ prsReviewed: 0, avgScore: null, lastReviewAt: ago(24 * 45).toISOString() });
    const fresh = list.items.find((r) => r.id === ids.fresh)!;
    expect(fresh).toMatchObject({ prsReviewed: 0, avgScore: null, lastReviewAt: null });
    expect(fresh.budget).toMatchObject({ spentUsd: 0, budgetUsd: 5, reached: false });
  });

  it('sums this month’s spend and shows a paused repo as paused', async () => {
    await reposService.updateSettings(ids.busy, { enabled: false });
    const list = await reposService.list([ids.busy], now);
    expect(list.items[0]).toMatchObject({ enabled: false });
    expect(list.items[0]!.budget.spentUsd).toBeCloseTo(0.4, 6);
    expect(list.installations.map((i) => i.id)).toEqual([ids.installation]);
  });

  it('lists nothing without accessible repos', async () => {
    expect(await reposService.list([], now)).toEqual({ items: [], installations: [] });
  });
});
