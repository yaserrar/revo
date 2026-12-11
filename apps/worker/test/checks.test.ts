import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeEngine, type EngineContext, type ReviewEngine } from '@revo/review';
import { MAX_PROMPT_RULES, ruleFromFinding } from '@revo/shared';
import { runReviewJob } from '../src/review/job';
import { createWorld, TEST_DATABASE_URL, type World } from './world';

const FIRST = { attemptsMade: 0, attempts: 3 };

/** One finding (local midnight, a confirmed minor) and a console.log; nothing else. */
const REPORT = [
  'export function startOfToday(): Date {',
  '  const today = new Date();',
  '  today.setHours(0, 0, 0, 0);',
  '  return today;',
  '}',
  '',
].join('\n');
/** Nothing the fake engine reports, but a console.log on line 2. */
const LOGGED = [
  'export function hello(name: string): string {',
  '  console.log(name);',
  '  return name;',
  '}',
  '',
].join('\n');

const TIMEZONE = 'Date parsed in the server timezone';

describe.runIf(Boolean(TEST_DATABASE_URL))(
  'learned rules and custom checks in reviews (spec 4.6, 4.7)',
  () => {
    let w: World;
    beforeAll(async () => {
      w = await createWorld();
    });
    afterAll(() => w?.close());
    afterEach(async () => {
      await w.prisma.repoRule.deleteMany({ where: { repoId: w.repo.id } });
      await w.prisma.repoCheck.deleteMany({ where: { repoId: w.repo.id } });
    });

    /** The fake engine, recording what each pass received. */
    const recording = () => {
      const seen: EngineContext[] = [];
      const engine: ReviewEngine = {
        kind: 'fake',
        find: (ctx) => {
          seen.push(ctx);
          return fakeEngine.find(ctx);
        },
        verify: (ctx, findings) => {
          seen.push(ctx);
          return fakeEngine.verify(ctx, findings);
        },
      };
      return { engine, seen };
    };

    const rule = (over: { enabled?: boolean; createdAt?: Date; category?: string } = {}) =>
      w.prisma.repoRule.create({
        data: {
          repoId: w.repo.id,
          ...ruleFromFinding({ title: TIMEZONE, category: 'data', file: 'src/lib/report.ts' }),
          source: 'manual',
          ...over,
        },
      });

    const reviewOf = (pull: Parameters<World['payload']>[0]) =>
      w.prisma.review.findFirstOrThrow({
        where: { repoId: w.repo.id, headSha: w.app.head(pull).sha },
        include: { findings: true, checkResults: true },
      });

    it('sends enabled rules newest first to both passes and stores the finding a rule hid', async () => {
      const older = await rule({ createdAt: new Date(Date.now() - 60_000) });
      const newer = await rule();
      const off = await rule({ enabled: false });
      const { engine, seen } = recording();
      const pull = w.openPull([{ path: 'src/lib/report.ts', before: null, after: REPORT }]);
      const result = await runReviewJob(w.payload(pull), FIRST, w.deps(engine));
      expect(result).toMatchObject({ outcome: 'done', score: 100, passed: true });

      expect(seen).toHaveLength(2);
      for (const ctx of seen) expect(ctx.rules?.map((r) => r.id)).toEqual([newer.id, older.id]);
      expect(seen[0]!.rules?.map((r) => r.id)).not.toContain(off.id);

      const review = await reviewOf(pull);
      const hidden = review.findings.find((f) => f.title === TIMEZONE);
      expect(hidden).toMatchObject({ verified: false, suppressedByRuleId: newer.id });
      expect(review.findings.filter((f) => f.verified)).toHaveLength(0);

      const counts = await w.prisma.repoRule.findMany({
        where: { repoId: w.repo.id },
        orderBy: { createdAt: 'asc' },
        select: { id: true, appliedCount: true },
      });
      expect(Object.fromEntries(counts.map((r) => [r.id, r.appliedCount]))).toEqual({
        [older.id]: 1,
        [newer.id]: 1,
        [off.id]: 0,
      });
      const summary = w.activity(pull).comments[0]!.body;
      expect(summary).toContain('1 by rules learned from this repo');
    });

    it(`sends at most ${MAX_PROMPT_RULES} rules`, async () => {
      await w.prisma.repoRule.createMany({
        data: Array.from({ length: MAX_PROMPT_RULES + 2 }, (_, i) => ({
          repoId: w.repo.id,
          text: `Do not report rule ${i}.`,
          source: 'manual' as const,
          titleKey: `rule ${i}`,
        })),
      });
      const { engine, seen } = recording();
      const pull = w.openPull([{ path: 'src/lib/report.ts', before: null, after: REPORT }]);
      await runReviewJob(w.payload(pull), FIRST, w.deps(engine));
      expect(seen[0]!.rules).toHaveLength(MAX_PROMPT_RULES);
    });

    it('a rule added after a finding was posted drops it on the next push', async () => {
      const pull = w.openPull([{ path: 'src/lib/report.ts', before: null, after: REPORT }]);
      const first = await runReviewJob(w.payload(pull), FIRST, w.deps());
      expect(first).toMatchObject({ outcome: 'done' });
      expect((await reviewOf(pull)).findings.filter((f) => f.verified).map((f) => f.title)).toEqual([
        TIMEZONE,
      ]);

      const added = await rule();
      w.app.pushCommit(pull, [{ path: 'src/util.ts', after: 'export const one = 1;\n' }]);
      expect(await runReviewJob(w.payload(pull), FIRST, w.deps())).toMatchObject({
        outcome: 'done',
        score: 100,
      });
      const second = await reviewOf(pull);
      expect(second.findings.filter((f) => f.verified)).toHaveLength(0);
      expect(second.findings.find((f) => f.title === TIMEZONE)?.suppressedByRuleId).toBe(added.id);
    });

    it('stores check results; a failed error-mode check fails the GitHub check while the score passes', async () => {
      const error = await w.prisma.repoCheck.create({
        data: {
          repoId: w.repo.id,
          name: 'No console.log in src',
          instructions: 'Never call `console.log` in src/; use the logger.',
          mode: 'error',
          position: 0,
        },
      });
      await w.prisma.repoCheck.create({
        data: {
          repoId: w.repo.id,
          name: 'No TODO comments',
          instructions: 'No `TODO` comments.',
          mode: 'off',
          position: 1,
        },
      });
      const warning = await w.prisma.repoCheck.create({
        data: {
          repoId: w.repo.id,
          name: 'Prices in cents',
          instructions: 'Prices are always in cents.',
          mode: 'warning',
          position: 2,
        },
      });
      const { engine, seen } = recording();
      const pull = w.openPull([{ path: 'src/hello.ts', before: null, after: LOGGED }]);
      const result = await runReviewJob(w.payload(pull), FIRST, w.deps(engine));
      expect(result).toMatchObject({ outcome: 'done', score: 100, passed: true });
      // Checks that are off are never sent.
      expect(seen[0]!.checks?.map((c) => c.id)).toEqual([error.id, warning.id]);

      const review = await reviewOf(pull);
      expect(review).toMatchObject({ passed: true, score: 100, checksFailed: 1, checksWarned: 0 });
      const results = [...review.checkResults].sort((a, b) => a.name.localeCompare(b.name));
      expect(results.map((r) => [r.checkId, r.name, r.mode, r.status, r.file, r.line])).toEqual([
        [error.id, 'No console.log in src', 'error', 'fail', 'src/hello.ts', 2],
        [warning.id, 'Prices in cents', 'warning', 'not_applicable', null, null],
      ]);
      expect(results.every((r) => r.repoId === w.repo.id)).toBe(true);

      const [check] = w.activity(pull).checkRuns;
      expect(check).toMatchObject({
        conclusion: 'failure',
        title: 'Score 100/100, good to merge · 1 check failed',
      });
      const summary = w.activity(pull).comments[0]!.body;
      expect(summary).toContain('❌ **Check failed**: 1 custom check in error mode failed.');
      expect(summary).toContain('### Custom checks');
      expect(summary).toContain('| ❌ | No console.log in src | Error | Failed ·');

      // "Review again" replaces the results of the same commit instead of adding to them.
      await runReviewJob(w.payload(pull, { trigger: 'manual' }), FIRST, w.deps());
      expect(await w.prisma.reviewCheckResult.count({ where: { reviewId: review.id } })).toBe(2);
    });

    it('a failed warning-mode check never fails the GitHub check', async () => {
      await w.prisma.repoCheck.create({
        data: {
          repoId: w.repo.id,
          name: 'No console.log in src',
          instructions: 'Never call `console.log` in src/.',
          mode: 'warning',
        },
      });
      const pull = w.openPull([{ path: 'src/hello.ts', before: null, after: LOGGED }]);
      await runReviewJob(w.payload(pull), FIRST, w.deps());
      expect(await reviewOf(pull)).toMatchObject({ checksFailed: 0, checksWarned: 1, passed: true });
      expect(w.activity(pull).checkRuns[0]).toMatchObject({
        conclusion: 'success',
        title: 'Score 100/100, good to merge',
      });
    });

    it('keeps the results when their check is deleted during the review', async () => {
      const check = await w.prisma.repoCheck.create({
        data: {
          repoId: w.repo.id,
          name: 'No console.log',
          instructions: 'Never `console.log`.',
          mode: 'error',
        },
      });
      const engine: ReviewEngine = {
        ...fakeEngine,
        find: async (ctx) => {
          const found = await fakeEngine.find(ctx);
          await w.prisma.repoCheck.delete({ where: { id: check.id } });
          return found;
        },
      };
      const pull = w.openPull([{ path: 'src/hello.ts', before: null, after: LOGGED }]);
      expect(await runReviewJob(w.payload(pull), FIRST, w.deps(engine))).toMatchObject({ outcome: 'done' });
      const review = await reviewOf(pull);
      expect(review.checkResults.map((r) => [r.checkId, r.name, r.status])).toEqual([
        [null, 'No console.log', 'fail'],
      ]);
    });
  },
);
