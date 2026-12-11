import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { endOfUtcDay, INSIGHT_RANGES, resolveWindow, type CodeScanData } from '@revo/shared';
import { createPrismaClient, type Severity } from '../src';
import {
  attention,
  bucketKeys,
  computeRepoSnapshot,
  digestData,
  flow,
  impact,
  impactFindings,
  precision,
  reviewBalance,
  reviewNumbers,
  ruleStats,
  stalePrs,
} from '../src/insights';

const url = process.env.TEST_DATABASE_URL;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A fixed `now` far from other tests' rows (everything is scoped by repo anyway). */
const NOW = new Date('2031-03-20T12:00:00Z');
const at = (daysAgo: number, hours = 0) => new Date(NOW.getTime() - daysAgo * DAY + hours * HOUR);

describe('bucketKeys', () => {
  it('lists UTC days, or ISO weeks from the Monday of the first one', () => {
    expect(bucketKeys(new Date('2031-03-18T00:00:00Z'), new Date('2031-03-20T12:00:00Z'), 'day')).toEqual([
      '2031-03-18',
      '2031-03-19',
      '2031-03-20',
    ]);
    // 2031-03-20 is a Thursday: its week starts on Monday 03-17.
    expect(bucketKeys(new Date('2031-03-05T00:00:00Z'), new Date('2031-03-20T12:00:00Z'), 'week')).toEqual([
      '2031-03-03',
      '2031-03-10',
      '2031-03-17',
    ]);
  });
});

describe.runIf(Boolean(url))('metrics core (revo_test)', () => {
  const prisma = createPrismaClient({ connectionString: url });
  const installationIds: string[] = [];
  let repoId = '';
  let otherRepoId = '';
  let prNumber = 0;

  async function newRepo(name: string) {
    const githubId = BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));
    const installation = await prisma.installation.create({
      data: { githubId, accountLogin: `insights-${githubId}`, accountType: 'Organization' },
    });
    installationIds.push(installation.id);
    const repo = await prisma.repo.create({
      data: {
        githubId,
        fullName: `insights-${githubId}/${name}`,
        installationId: installation.id,
        settings: { create: {} },
      },
    });
    return repo.id;
  }

  async function newPr(
    repo: string,
    data: Partial<{
      openedAt: Date;
      mergedAt: Date | null;
      state: 'open' | 'merged' | 'closed';
      draft: boolean;
      additions: number | null;
      deletions: number | null;
      githubUpdatedAt: Date | null;
      lastReviewedAt: Date | null;
      firstHumanReviewAt: Date | null;
      humanReviewers: string[];
      author: string;
    }> = {},
  ) {
    prNumber++;
    return prisma.pullRequest.create({
      data: {
        repoId: repo,
        number: prNumber,
        title: `PR ${prNumber}`,
        author: data.author ?? 'maya-chen',
        baseRef: 'main',
        headRef: `f${prNumber}`,
        headSha: 'abc1234',
        url: `https://github.com/o/r/pull/${prNumber}`,
        openedAt: data.openedAt ?? at(10),
        state: data.state ?? 'open',
        draft: data.draft ?? false,
        mergedAt: data.mergedAt ?? null,
        additions: data.additions ?? null,
        deletions: data.deletions ?? null,
        githubUpdatedAt: data.githubUpdatedAt ?? null,
        lastReviewedAt: data.lastReviewedAt ?? null,
        firstHumanReviewAt: data.firstHumanReviewAt ?? null,
        humanReviewers: data.humanReviewers ?? [],
      },
    });
  }

  type Problem = {
    title: string;
    severity?: Severity;
    resolution?: 'fixed' | 'dismissed';
    resolvedAt?: Date;
  };
  async function newReview(
    repo: string,
    prId: string,
    createdAt: Date,
    problems: Problem[],
    extra: Partial<{ score: number; passed: boolean; costUsd: number; checksFailed: number }> = {},
  ) {
    const review = await prisma.review.create({
      data: {
        pullRequestId: prId,
        repoId: repo,
        headSha: `sha${createdAt.getTime()}${Math.random().toString(16).slice(2, 8)}`,
        status: 'done',
        model: 'claude-sonnet-5-5',
        score: extra.score ?? 80,
        passed: extra.passed ?? true,
        checksFailed: extra.checksFailed ?? 0,
        createdAt,
        findings: {
          create: problems.map((p, index) => ({
            index,
            category: 'bug',
            severity: p.severity ?? 'major',
            file: 'src/a.ts',
            lineStart: 1,
            lineEnd: 1,
            title: p.title,
            explanation: 'e',
            suggestion: 's',
            snippet: 'x',
            confidence: 0.9,
            verified: true,
            createdAt,
            ...(p.resolution
              ? { resolution: p.resolution, resolvedAt: p.resolvedAt ?? createdAt, resolvedSha: 'fix1234' }
              : {}),
          })),
        },
      },
      include: { findings: true },
    });
    if (extra.costUsd)
      await prisma.reviewCost.create({
        data: { repoId: repo, reviewId: review.id, costUsd: extra.costUsd.toFixed(6), spentAt: createdAt },
      });
    return review;
  }

  beforeAll(async () => {
    repoId = await newRepo('app');
    otherRepoId = await newRepo('other');
  });

  afterAll(async () => {
    await prisma.installation.deleteMany({ where: { id: { in: installationIds } } });
    await prisma.$disconnect();
  });

  it('impact: one problem per PR and key, fixed > dismissed > open (spec 4.1)', async () => {
    const user = await prisma.user.create({
      data: { githubId: BigInt(Date.now()) * 1000n + 7n, login: `voter-${Date.now()}` },
    });
    try {
      const pr = await newPr(repoId, { openedAt: at(9), state: 'merged', mergedAt: at(5) });
      // Review 1: A and B. Review 2: A (fixed by the next push) and B. Review 3: B and C.
      const r1 = await newReview(repoId, pr.id, at(8), [{ title: 'Problem A' }, { title: 'Problem  b ' }], {
        costUsd: 0.2,
      });
      await newReview(repoId, pr.id, at(7), [
        { title: 'Problem A', resolution: 'fixed', resolvedAt: at(6) },
        { title: 'Problem B' },
      ]);
      await newReview(repoId, pr.id, at(6), [{ title: 'problem b' }, { title: 'Problem C' }], {
        costUsd: 0.1,
      });
      // Wrong vote on B's row of review 1.
      const rowB = r1.findings.find((f) => f.title.startsWith('Problem  b'))!;
      await prisma.feedback.create({
        data: { findingId: rowB.id, userId: user.id, outcome: 'wrong', createdAt: at(8) },
      });

      // A problem dismissed first and fixed later counts as fixed.
      const pr2 = await newPr(repoId, { openedAt: at(4) });
      await newReview(repoId, pr2.id, at(4), [
        { title: 'Problem D', resolution: 'dismissed', resolvedAt: at(3.5) },
      ]);
      await newReview(repoId, pr2.id, at(3), [
        { title: 'Problem D', resolution: 'fixed', resolvedAt: at(2) },
      ]);
      await newReview(repoId, pr2.id, at(2), []);

      const w = resolveWindow('30d', NOW);
      expect(await impact(prisma, repoId, w)).toEqual({
        found: 4,
        fixed: 2,
        dismissed: 1,
        open: 1,
        fixRate: 0.5,
        mergedPrs: 1,
        costMergedUsd: 0.3,
        costPerMergedPrUsd: 0.3,
      });

      const fixed = await impactFindings(prisma, repoId, w, 'fixed', { take: 1 });
      expect(fixed.items).toHaveLength(1);
      expect(fixed.items[0]).toMatchObject({
        title: 'Problem D',
        pr: { id: pr2.id },
        resolvedSha: 'fix1234',
      });
      expect(fixed.nextCursor).toBe('1');
      const next = await impactFindings(prisma, repoId, w, 'fixed', { take: 1, cursor: fixed.nextCursor! });
      // Shown as the row of the review that first found it.
      expect(next.items[0]).toMatchObject({ title: 'Problem A', reviewId: r1.id, foundAt: at(8) });
      expect(next.nextCursor).toBeNull();
      const dismissed = await impactFindings(prisma, repoId, w, 'dismissed', { take: 10 });
      expect(dismissed.items.map((f) => f.title)).toEqual(['Problem  b ']);
      const open = await impactFindings(prisma, repoId, w, 'open', { take: 10 });
      expect(open.items.map((f) => f.title)).toEqual(['Problem C']);

      // Seen from the end of day -7, A was not fixed yet and C did not exist.
      const before = await impact(prisma, repoId, resolveWindow('30d', endOfUtcDay(at(7))));
      expect(before).toMatchObject({ found: 2, fixed: 0, dismissed: 1, open: 1 });

      expect(await precision(prisma, [repoId], w)).toEqual({ useful: 0, wrong: 1, rate: 0 });
      expect(await precision(prisma, [otherRepoId], w)).toEqual({ useful: 0, wrong: 0, rate: null });
    } finally {
      await prisma.user.delete({ where: { id: user.id } });
    }
  });

  it('reviewNumbers counts done reviews of the window only', async () => {
    const repo = await newRepo('numbers');
    const pr = await newPr(repo, { openedAt: at(40) });
    await newReview(repo, pr.id, at(40), [], { score: 50 });
    await newReview(repo, pr.id, at(2), [], { score: 90, costUsd: 0.5 });
    await newReview(repo, pr.id, at(1), [], { score: 71 });
    const w = resolveWindow('30d', NOW);
    expect(await reviewNumbers(prisma, repo, w)).toEqual({
      avgScore: 80.5,
      reviewRuns: 2,
      prsReviewed: 1,
      costUsd: 0.5,
      costPerPrUsd: 0.5,
    });
    expect((await reviewNumbers(prisma, repo, resolveWindow('90d', NOW))).reviewRuns).toBe(3);
  });

  it('flow: medians, P90 from 5 PRs, sizes and buckets (spec 4.2)', async () => {
    const repo = await newRepo('flow');
    const hours = [1, 2, 3, 4, 10];
    for (const [i, h] of hours.entries()) {
      const openedAt = at(6, i);
      await newPr(repo, {
        openedAt,
        firstHumanReviewAt: new Date(openedAt.getTime() + h * HOUR),
        state: 'merged',
        mergedAt: new Date(openedAt.getTime() + 2 * h * HOUR),
        additions: [5, 20, 100, 600, 2000][i]!,
        deletions: 0,
      });
    }
    await newPr(repo, { openedAt: at(1) });
    await newPr(repo, { openedAt: at(1), draft: true });

    const result = await flow(prisma, repo, resolveWindow('7d', NOW), NOW);
    expect(result.firstReview).toEqual({ medianH: 3, p90H: 7.6, n: 5, waiting: 1 });
    expect(result.merge).toEqual({ medianH: 6, p90H: 15.2, n: 5 });
    expect(result.sizes.map((s) => [s.label, s.prs])).toEqual([
      ['XS ≤10', 1],
      ['S 11–50', 1],
      ['M 51–250', 1],
      ['L 251–1,000', 1],
      ['XL >1,000', 1],
    ]);
    expect(result.unknownSize).toBe(2);
    expect(result.perBucket).toHaveLength(7);
    expect(result.perBucket.reduce((n, b) => n + b.opened, 0)).toBe(7);
    expect(result.perBucket.find((b) => b.date === '2031-03-14')).toEqual({
      date: '2031-03-14',
      opened: 5,
      merged: 4,
    });

    const few = await flow(prisma, repo, resolveWindow('7d', new Date(NOW.getTime() + 60 * DAY)), NOW);
    expect(few.firstReview).toEqual({ medianH: null, p90H: null, n: 0, waiting: 0 });
  });

  it('stale: GitHub activity and Revo reviews, never the row updatedAt', async () => {
    const repo = await newRepo('stale');
    const now = new Date();
    const nineDaysAgo = new Date(now.getTime() - 9 * DAY);
    const stale = await newPr(repo, {
      openedAt: nineDaysAgo,
      githubUpdatedAt: nineDaysAgo,
      lastReviewedAt: nineDaysAgo,
    });
    // Revo writes the row (feedback and reviewers syncs): updatedAt is now, the PR is still stale.
    await prisma.pullRequest.update({
      where: { id: stale.id },
      data: { feedbackSyncedAt: now, reviewsSyncedAt: now },
    });
    await newPr(repo, { openedAt: nineDaysAgo, githubUpdatedAt: new Date(now.getTime() - DAY) });
    await newPr(repo, { openedAt: nineDaysAgo, lastReviewedAt: new Date(now.getTime() - 2 * DAY) });
    await newPr(repo, { openedAt: nineDaysAgo, draft: true });
    await newPr(repo, { openedAt: nineDaysAgo, state: 'merged', mergedAt: nineDaysAgo });

    const rows = await stalePrs(prisma, repo, now, 50);
    expect(rows.map((r) => r.id)).toEqual([stale.id]);
    expect(rows[0]).toMatchObject({ idleDays: 9, latestReview: null });
  });

  it('reviewBalance: given and received per login, bots out, alphabetical', async () => {
    const repo = await newRepo('balance');
    await newPr(repo, {
      author: 'maya-chen',
      openedAt: at(3),
      humanReviewers: ['jonas-weber', 'priya-raman'],
    });
    await newPr(repo, { author: 'jonas-weber', openedAt: at(2), humanReviewers: ['maya-chen'] });
    await newPr(repo, { author: 'jonas-weber', openedAt: at(1) });
    await newPr(repo, { author: 'dependabot[bot]', openedAt: at(1), humanReviewers: ['maya-chen'] });
    await newPr(repo, { author: 'amara-okafor', openedAt: at(45), humanReviewers: ['maya-chen'] });
    expect(await reviewBalance(prisma, repo, resolveWindow('30d', NOW))).toEqual([
      { login: 'jonas-weber', given: 1, received: 1 },
      { login: 'maya-chen', given: 2, received: 1 },
      { login: 'priya-raman', given: 1, received: 0 },
    ]);
  });

  it('rules, attention and the snapshot agree with the live numbers', async () => {
    const repo = await newRepo('snap');
    const pr = await newPr(repo, { openedAt: at(20), state: 'merged', mergedAt: at(18) });
    const review = await newReview(repo, pr.id, at(19), [{ title: 'Kept' }], { score: 64, costUsd: 0.25 });
    await newReview(repo, pr.id, at(3), [], { score: 92, costUsd: 0.05 });
    const rule = await prisma.repoRule.create({
      data: { repoId: repo, text: 'Do not report x.', source: 'manual', createdAt: at(25) },
    });
    for (let i = 0; i < 5; i++)
      await prisma.finding.create({
        data: {
          reviewId: review.id,
          index: 10 + i,
          category: 'bug',
          severity: 'minor',
          file: 'src/b.ts',
          lineStart: 1,
          lineEnd: 1,
          title: `Hidden ${i}`,
          explanation: 'e',
          suggestion: 's',
          snippet: 'x',
          confidence: 0.5,
          verified: false,
          suppressedByRuleId: rule.id,
          createdAt: at(19),
        },
      });
    await prisma.reviewCheckResult.create({
      data: {
        reviewId: review.id,
        repoId: repo,
        name: 'No console.log',
        mode: 'error',
        status: 'fail',
        reason: 'r',
        createdAt: at(19),
      },
    });
    const code: CodeScanData = {
      version: 1,
      headSha: 'abc',
      defaultBranch: 'main',
      since: at(90).toISOString(),
      commits: 3,
      truncated: false,
      thresholds: { commits: 1, complexity: 1 },
      files: [
        {
          path: 'src/calm.ts',
          commits: 1,
          lines: 2,
          authors: 1,
          lastChanged: at(2).toISOString(),
          complexity: 0.5,
          score: 0.1,
          quadrant: 'calm',
        },
        {
          path: 'src/hot.ts',
          commits: 9,
          lines: 90,
          authors: 2,
          lastChanged: at(2).toISOString(),
          complexity: 12,
          score: 0.9,
          quadrant: 'hotspot',
        },
      ],
      folders: [],
      people: [],
    };
    await prisma.repoScan.create({
      data: { repoId: repo, kind: 'code', status: 'done', data: code, dataAt: at(10) },
    });

    expect((await ruleStats(prisma, repo, NOW)).get(rule.id)).toEqual({ suppressed: 5, suppressed30d: 5 });
    const w30 = resolveWindow('30d', NOW);
    expect(await attention(prisma, repo, w30, NOW)).toMatchObject({
      vulnerable: null,
      topHotspot: { path: 'src/hot.ts' },
      noisyRules: 1,
      failedChecks: 1,
    });
    expect((await attention(prisma, repo, resolveWindow('7d', NOW), NOW)).failedChecks).toBe(0);

    const yesterday = new Date(NOW.getTime() - DAY);
    const snapshot = await computeRepoSnapshot(prisma, repo, yesterday);
    expect(snapshot.day).toBe('2031-03-19');
    for (const range of INSIGHT_RANGES) {
      const w = resolveWindow(range, endOfUtcDay(yesterday));
      const live = await reviewNumbers(prisma, repo, w);
      const problems = await impact(prisma, repo, w);
      expect(snapshot.byRange[range]).toMatchObject({
        avgScore: live.avgScore,
        reviewRuns: live.reviewRuns,
        prsReviewed: live.prsReviewed,
        costUsd: live.costUsd,
        mergedPrs: problems.mergedPrs,
        impact: { found: problems.found, fixed: problems.fixed },
      });
    }
    expect(snapshot.byRange['30d']).toMatchObject({
      avgScore: 78,
      reviewRuns: 2,
      checks: { failed: 1, warned: 0 },
    });
    expect(snapshot.byRange['7d']).toMatchObject({ avgScore: 92, reviewRuns: 1 });
    expect(snapshot).toMatchObject({
      rules: { enabled: 1, suppressed: 5 },
      hotspots: { count: 1 },
      deps: null,
    });
    // A scan produced after the day is not part of that day.
    expect((await computeRepoSnapshot(prisma, repo, at(12))).hotspots).toBeNull();
  });

  it('digestData covers the 7 complete days ending yesterday', async () => {
    const repo = await newRepo('digest');
    const pr = await newPr(repo, { openedAt: at(5), state: 'merged', mergedAt: at(2) });
    await newReview(repo, pr.id, at(4), [{ title: 'Raised' }], { score: 66, passed: false });
    const today = await newPr(repo, { openedAt: at(0.1), state: 'merged', mergedAt: at(0, -1) });
    await newReview(repo, today.id, at(0.1), [{ title: 'Today' }]);

    const data = await digestData(prisma, repo, NOW, 'https://revo.test/');
    expect(data.from).toBe('2031-03-13T00:00:00.000Z');
    expect(data.to).toBe('2031-03-19T23:59:59.999Z');
    expect(data.week).toBe('2031-W12');
    expect(data.impact).toMatchObject({ found: 1, open: 1 });
    expect(data.merged).toEqual([
      {
        id: pr.id,
        number: pr.number,
        title: pr.title,
        score: 66,
        checkFailed: true,
        url: `https://revo.test/prs/${pr.id}`,
      },
    ]);
    expect(data.links.repoPage).toBe(`https://revo.test/repos/${repo}?range=7d`);
    await expect(digestData(prisma, 'missing', NOW, 'https://revo.test')).rejects.toThrow(/not found/);
  });
});
