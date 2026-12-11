import 'server-only';
import { decimalToNumber, startOfUtcMonth } from '@revo/db';
import { DEFAULT_THRESHOLD, isStaleInFlight, resolveWindow, type InsightRange } from '@revo/shared';
import { precisionRate, roundTo, sharedThreshold } from '~/lib/metrics';
import { bucketKeys } from '~/lib/time-buckets';
import type { OverviewDto } from '~/types/overview';
import { prisma } from '../../config/prisma';
import { presentBudget } from '../../presenters/repo.presenter';
import { reviewCheckPassed } from '../../presenters/review.presenter';
import { budgetLimit, monthlySpend } from '../repos/budget';
import {
  shapeCostPerPr,
  shapePrsPerDay,
  shapeScoreBuckets,
  type CostDayRow,
  type ReviewDayRow,
} from './overview.shape';

/** Finished reviews of the current window and of the one just before it. */
type WindowRow = {
  prs_cur: number;
  prs_prev: number;
  runs_cur: number;
  runs_prev: number;
  avg_cur: number | null;
  avg_prev: number | null;
};
type MoneyRow = { cost_cur: number; cost_prev: number };
type FeedbackRow = { useful: number; wrong: number; useful_prev: number; wrong_prev: number };

export const overviewService = {
  /**
   * Every overview number over `resolveWindow(range, now)` (spec D1, F4), each
   * delta against the previous window cut at the same elapsed time. Money for
   * the budget is the exception: it counts since the 1st of the UTC month.
   * Money counts when it was spent (the ReviewCost ledger), like the budget check.
   */
  async get(repoIds: string[], range: InsightRange, now = new Date()): Promise<OverviewDto> {
    const w = resolveWindow(range, now);
    const monthStart = startOfUtcMonth(now);
    const ids = repoIds;

    const [windows, days, costDays, money, feedback, repos, spend, latest] = await Promise.all([
      prisma.$queryRaw<WindowRow[]>`
        SELECT
          count(DISTINCT r."pullRequestId") FILTER (WHERE r."createdAt" >= ${w.from})::int AS prs_cur,
          count(DISTINCT r."pullRequestId") FILTER (WHERE r."createdAt" < ${w.previousTo})::int AS prs_prev,
          count(*) FILTER (WHERE r."createdAt" >= ${w.from})::int AS runs_cur,
          count(*) FILTER (WHERE r."createdAt" < ${w.previousTo})::int AS runs_prev,
          avg(r.score) FILTER (WHERE r."createdAt" >= ${w.from})::float8 AS avg_cur,
          avg(r.score) FILTER (WHERE r."createdAt" < ${w.previousTo})::float8 AS avg_prev
        FROM "Review" r
        WHERE r."repoId" = ANY(${ids}::text[]) AND r.status = 'done'
          AND r."createdAt" >= ${w.previousFrom}
          AND (r."createdAt" >= ${w.from} OR r."createdAt" < ${w.previousTo})`,
      prisma.$queryRaw<ReviewDayRow[]>`
        SELECT date_trunc('day', r."createdAt") AS day,
          coalesce(sum(r.score), 0)::float8 AS score_sum,
          count(r.score)::int AS scored,
          count(DISTINCT r."pullRequestId")::int AS prs
        FROM "Review" r
        WHERE r."repoId" = ANY(${ids}::text[]) AND r.status = 'done'
          AND r."createdAt" >= ${w.from}
        GROUP BY 1`,
      prisma.$queryRaw<CostDayRow[]>`
        SELECT date_trunc('day', c."spentAt") AS day, coalesce(sum(c."costUsd"), 0)::float8 AS cost
        FROM "ReviewCost" c
        WHERE c."repoId" = ANY(${ids}::text[]) AND c."spentAt" >= ${w.from}
        GROUP BY 1`,
      prisma.$queryRaw<MoneyRow[]>`
        SELECT
          coalesce(sum(c."costUsd") FILTER (WHERE c."spentAt" >= ${w.from}), 0)::float8 AS cost_cur,
          coalesce(sum(c."costUsd") FILTER (
            WHERE c."spentAt" < ${w.previousTo}), 0)::float8 AS cost_prev
        FROM "ReviewCost" c
        WHERE c."repoId" = ANY(${ids}::text[])
          AND c."spentAt" >= ${w.previousFrom}`,
      prisma.$queryRaw<FeedbackRow[]>`
        SELECT
          count(*) FILTER (WHERE fb.outcome = 'useful' AND fb."createdAt" >= ${w.from})::int AS useful,
          count(*) FILTER (WHERE fb.outcome = 'wrong' AND fb."createdAt" >= ${w.from})::int AS wrong,
          count(*) FILTER (WHERE fb.outcome = 'useful' AND fb."createdAt" < ${w.previousTo})::int AS useful_prev,
          count(*) FILTER (WHERE fb.outcome = 'wrong' AND fb."createdAt" < ${w.previousTo})::int AS wrong_prev
        FROM "Feedback" fb
          JOIN "Finding" f ON f.id = fb."findingId"
          JOIN "Review" r ON r.id = f."reviewId"
        WHERE r."repoId" = ANY(${ids}::text[])
          AND fb."createdAt" >= ${w.previousFrom}`,
      prisma.repo.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          fullName: true,
          enabled: true,
          settings: { select: { monthlyBudgetUsd: true, threshold: true } },
        },
      }),
      monthlySpend(ids, now),
      latestPerPullRequest(ids, LATEST_LIMIT),
    ]);

    const t = windows[0] ?? {
      prs_cur: 0,
      prs_prev: 0,
      runs_cur: 0,
      runs_prev: 0,
      avg_cur: null,
      avg_prev: null,
    };
    const m = money[0] ?? { cost_cur: 0, cost_prev: 0 };
    const fb = feedback[0] ?? { useful: 0, wrong: 0, useful_prev: 0, wrong_prev: 0 };
    const dayKeys = bucketKeys(w.from, w.to, 'day');
    const scoreDays = shapeScoreBuckets(dayKeys, days, 'day');

    const budgets = repos.map((r) => ({
      enabled: r.enabled,
      budget: presentBudget(r, spend.get(r.id) ?? 0, budgetLimit(r.settings)),
    }));
    // The budget sums the same repos the spend comes from: enabled ones and any that spent this month.
    const counted = budgets.filter((b) => b.enabled || b.budget.spentUsd > 0);

    return {
      range,
      window: { from: w.from.toISOString(), to: w.to.toISOString(), days: w.days, bucket: w.bucket },
      repoCount: repos.length,
      threshold: sharedThreshold(repos.map((r) => r.settings?.threshold ?? DEFAULT_THRESHOLD)),
      score: {
        current: roundTo(t.avg_cur, 1),
        previous: roundTo(t.avg_prev, 1),
        reviews: scoreDays.reduce((n, d) => n + d.reviews, 0),
        buckets:
          w.bucket === 'day' ? scoreDays : shapeScoreBuckets(bucketKeys(w.from, w.to, 'week'), days, 'week'),
        days: scoreDays,
      },
      prsReviewed: { current: t.prs_cur, previous: t.prs_prev, perDay: shapePrsPerDay(dayKeys, days) },
      reviewRuns: { current: t.runs_cur, previous: t.runs_prev },
      precision: {
        useful: fb.useful,
        wrong: fb.wrong,
        rate: precisionRate(fb.useful, fb.wrong),
        previousRate: precisionRate(fb.useful_prev, fb.wrong_prev),
      },
      costPerPr: {
        current: t.prs_cur > 0 ? roundTo(m.cost_cur / t.prs_cur, 6) : null,
        previous: t.prs_prev > 0 ? roundTo(m.cost_prev / t.prs_prev, 6) : null,
        perDay: shapeCostPerPr(dayKeys, days, costDays),
      },
      month: {
        monthStart: monthStart.toISOString(),
        spentUsd:
          roundTo(
            budgets.reduce((sum, b) => sum + b.budget.spentUsd, 0),
            6,
          ) ?? 0,
        budgetUsd: counted.reduce((sum, b) => sum + b.budget.budgetUsd, 0),
      },
      budgetReached: budgets.filter((b) => b.enabled && b.budget.reached).map((b) => b.budget),
      latestReviews: latest.map((r) => ({
        id: r.id,
        headSha: r.headSha,
        previousScore: r.previousScore,
        pullRequestId: r.pullRequestId,
        repoId: r.repoId,
        repoFullName: r.repo.fullName,
        prNumber: r.pullRequest.number,
        prTitle: r.pullRequest.title,
        author: r.pullRequest.author,
        authorAvatarUrl: r.pullRequest.authorAvatarUrl,
        status: r.status,
        stale: isStaleInFlight(r, now),
        skipReason: r.skipReason,
        score: r.score,
        label: r.label,
        passed: r.passed,
        checkPassed: reviewCheckPassed(r),
        costUsd: decimalToNumber(r.costUsd),
        createdAt: r.createdAt.toISOString(),
      })),
    };
  },
};

const LATEST_LIMIT = 10;

/**
 * The latest review of each of the most recently reviewed PRs (one row per
 * PR, newest first), with the score of the PR's finished review before it.
 */
async function latestPerPullRequest(repoIds: string[], limit: number) {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT l.id FROM (
      SELECT DISTINCT ON (r."pullRequestId") r.id, r."createdAt"
      FROM "Review" r
      WHERE r."repoId" = ANY(${repoIds}::text[])
      ORDER BY r."pullRequestId", r."createdAt" DESC
    ) l
    ORDER BY l."createdAt" DESC
    LIMIT ${limit}`;
  const ids = rows.map((r) => r.id);
  const reviews = await prisma.review.findMany({
    where: { id: { in: ids } },
    include: {
      repo: { select: { fullName: true } },
      pullRequest: { select: { number: true, title: true, author: true, authorAvatarUrl: true } },
    },
  });
  const earlier = await prisma.review.findMany({
    where: {
      pullRequestId: { in: reviews.map((r) => r.pullRequestId) },
      id: { notIn: ids },
      status: 'done',
      score: { not: null },
    },
    orderBy: { createdAt: 'desc' },
    select: { pullRequestId: true, score: true, createdAt: true },
  });
  const byId = new Map(reviews.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const review = byId.get(id);
    if (!review) return [];
    const previous = earlier.find(
      (e) => e.pullRequestId === review.pullRequestId && e.createdAt < review.createdAt,
    );
    return [{ ...review, previousScore: previous?.score ?? null }];
  });
}
