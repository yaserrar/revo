import 'server-only';
import {
  attention,
  flow,
  impact,
  impactFindings,
  precision,
  reviewNumbers,
  stalePrs,
} from '@revo/db/insights';
import {
  RepoSnapshotDataSchema,
  resolveWindow,
  snapshotPointsNeeded,
  utcDayKey,
  type ImpactKind,
  type InsightRange,
  type ResolvedWindow,
} from '@revo/shared';
import { delta, roundTo } from '~/lib/metrics';
import type {
  ImpactFindingsPageDto,
  RepoFlowDto,
  RepoImpactDto,
  RepoSnapshotsDto,
  RepoSummaryDto,
} from '~/types/repo-insights';
import { logger } from '../../config/logger';
import { prisma } from '../../config/prisma';
import { notFound } from '../../http/errors';
import {
  buildTrend,
  precisionSeries,
  previousWindow,
  ruleEventsByDay,
  snapshotCoverage,
  snapshotDays,
  snapshotStart,
  windowDto,
  type SnapshotRow,
} from './repo-insights.shape';

/** Stale PRs listed on the Flow tab (the page shows 10, then "Show more"). */
const STALE_LIST_MAX = 50;

function assertRepo(repoId: string, repoIds: readonly string[]) {
  if (!repoIds.includes(repoId)) throw notFound('Repo');
}

/**
 * The repo's snapshots from the day before the window to today, parsed with
 * RepoSnapshotDataSchema; a row that does not parse is logged and left out.
 */
async function snapshotRows(repoId: string, w: ResolvedWindow): Promise<SnapshotRow[]> {
  const rows = await prisma.repoSnapshot.findMany({
    where: {
      repoId,
      day: { gte: snapshotStart(w), lte: new Date(`${utcDayKey(w.to)}T00:00:00Z`) },
    },
    select: { id: true, day: true, data: true, updatedAt: true },
    orderBy: { day: 'asc' },
  });
  return rows.flatMap((r) => {
    const parsed = RepoSnapshotDataSchema.safeParse(r.data);
    if (!parsed.success) {
      logger.warn({ repoId, snapshotId: r.id }, 'repo snapshot ignored: data does not parse');
      return [];
    }
    return [{ day: utcDayKey(r.day), data: parsed.data, updatedAt: r.updatedAt }];
  });
}

/**
 * The repo page tabs that read the metrics core (`@revo/db/insights`), so the
 * page, the snapshots and the digest agree. Every call checks the repo is one
 * of the user's (404 otherwise) and computes over `resolveWindow(range, now)`.
 */
export const repoInsightsService = {
  /** Summary: impact hero, four tiles (live value, live delta, snapshot sparkline), needs attention. */
  async summary(
    repoId: string,
    repoIds: readonly string[],
    range: InsightRange,
    now = new Date(),
  ): Promise<RepoSummaryDto> {
    assertRepo(repoId, repoIds);
    const w = resolveWindow(range, now);
    const prev = previousWindow(w);
    const [problems, prevProblems, reviews, prevReviews, votes, prevVotes, needs, rows] = await Promise.all([
      impact(prisma, repoId, w),
      impact(prisma, repoId, prev),
      reviewNumbers(prisma, repoId, w),
      reviewNumbers(prisma, repoId, prev),
      precision(prisma, [repoId], w),
      precision(prisma, [repoId], prev),
      attention(prisma, repoId, w, now),
      snapshotRows(repoId, w),
    ]);
    const days = snapshotDays(w, rows);
    const trend = (
      pick: Parameters<typeof buildTrend>[0]['pick'],
      previous: number | null,
      change: number | null,
    ) => buildTrend({ range, days, rows, pick, previous, delta: change });
    const inWindow = new Set(days);
    const newest = rows.filter((r) => inWindow.has(r.day)).at(-1);

    return {
      range,
      window: windowDto(w),
      impact: problems,
      tiles: {
        avgScore: {
          value: reviews.avgScore,
          trend: trend(
            (v) => v.avgScore,
            prevReviews.avgScore,
            delta(reviews.avgScore, prevReviews.avgScore, 1),
          ),
        },
        precision: {
          ...votes,
          // Change in percentage points.
          trend: trend(
            (v) => v.precision.rate,
            prevVotes.rate,
            votes.rate === null || prevVotes.rate === null
              ? null
              : roundTo((votes.rate - prevVotes.rate) * 100),
          ),
        },
        costPerMergedPr: {
          value: problems.costPerMergedPrUsd,
          n: problems.mergedPrs,
          trend: trend(
            (v) => v.costPerMergedPrUsd,
            prevProblems.costPerMergedPrUsd,
            delta(problems.costPerMergedPrUsd, prevProblems.costPerMergedPrUsd, 6),
          ),
        },
        prsReviewed: {
          value: reviews.prsReviewed,
          reviewRuns: reviews.reviewRuns,
          trend: trend(
            (v) => v.prsReviewed,
            prevReviews.prsReviewed,
            reviews.prsReviewed - prevReviews.prsReviewed,
          ),
        },
      },
      attention: {
        stale: needs.stale,
        vulnerable: needs.vulnerable,
        topHotspot: needs.topHotspot
          ? {
              path: needs.topHotspot.path,
              commits: needs.topHotspot.commits,
              complexity: needs.topHotspot.complexity,
            }
          : null,
        noisyRules: needs.noisyRules,
        failedChecks: needs.failedChecks,
      },
      snapshotAsOf: newest ? newest.updatedAt.toISOString() : null,
    };
  },

  /** Review quality: the equation, live votes, precision per snapshot day and the days rules were created. */
  async impact(
    repoId: string,
    repoIds: readonly string[],
    range: InsightRange,
    now = new Date(),
  ): Promise<RepoImpactDto> {
    assertRepo(repoId, repoIds);
    const w = resolveWindow(range, now);
    // A suggestion nobody turned on is not a rule yet (RepoRuleDto.suggested).
    const notSuggested = {
      NOT: { source: 'github_resolved' as const, enabled: false, editedAt: null },
    };
    const [problems, reviews, votes, rows, created, first] = await Promise.all([
      impact(prisma, repoId, w),
      reviewNumbers(prisma, repoId, w),
      precision(prisma, [repoId], w),
      snapshotRows(repoId, w),
      prisma.repoRule.findMany({
        where: { repoId, createdAt: { gte: w.from, lte: w.to }, ...notSuggested },
        select: { createdAt: true },
      }),
      prisma.repoRule.findFirst({
        where: { repoId, createdAt: { lte: w.to }, ...notSuggested },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
    ]);
    const days = snapshotDays(w, rows);
    return {
      range,
      window: windowDto(w),
      impact: problems,
      prsReviewed: reviews.prsReviewed,
      precision: votes,
      precisionSeries: precisionSeries(range, days, rows),
      snapshots: snapshotCoverage(range, days, rows),
      ruleEvents: ruleEventsByDay(created.map((r) => r.createdAt)),
      firstRuleDay: first ? utcDayKey(first.createdAt) : null,
    };
  },

  /** One page of the fixed, dismissed or open problems of the window. */
  async findings(
    repoId: string,
    repoIds: readonly string[],
    q: { range: InsightRange; kind: ImpactKind; cursor?: string; take: number },
    now = new Date(),
  ): Promise<ImpactFindingsPageDto> {
    assertRepo(repoId, repoIds);
    const page = await impactFindings(prisma, repoId, resolveWindow(q.range, now), q.kind, {
      cursor: q.cursor,
      take: q.take,
    });
    return {
      items: page.items.map((f) => ({
        ...f,
        resolvedAt: f.resolvedAt ? f.resolvedAt.toISOString() : null,
        foundAt: f.foundAt.toISOString(),
      })),
      nextCursor: page.nextCursor,
    };
  },

  /** Flow: first human review, merge, sizes, opened/merged per bucket and the stale PRs now. */
  async flow(
    repoId: string,
    repoIds: readonly string[],
    range: InsightRange,
    now = new Date(),
  ): Promise<RepoFlowDto> {
    assertRepo(repoId, repoIds);
    const w = resolveWindow(range, now);
    const [numbers, stale] = await Promise.all([
      flow(prisma, repoId, w, now),
      stalePrs(prisma, repoId, now, STALE_LIST_MAX),
    ]);
    return {
      range,
      window: windowDto(w),
      ...numbers,
      stale: stale.map((p) => ({
        id: p.id,
        number: p.number,
        title: p.title,
        author: p.author,
        url: p.url,
        lastActivityAt: p.lastActivityAt.toISOString(),
        idleDays: p.idleDays,
        latestReview: p.latestReview
          ? {
              id: p.latestReview.id,
              score: p.latestReview.score,
              passed: p.latestReview.passed,
              checkPassed:
                p.latestReview.passed === null
                  ? null
                  : p.latestReview.passed && p.latestReview.checksFailed === 0,
            }
          : null,
      })),
    };
  },

  /** The snapshot points of the window: that range's values plus the point-in-time ones. */
  async snapshots(
    repoId: string,
    repoIds: readonly string[],
    range: InsightRange,
    now = new Date(),
  ): Promise<RepoSnapshotsDto> {
    assertRepo(repoId, repoIds);
    const w = resolveWindow(range, now);
    const rows = await snapshotRows(repoId, w);
    const days = new Set(snapshotDays(w, rows));
    return {
      range,
      need: snapshotPointsNeeded(range),
      points: rows
        .filter((r) => days.has(r.day))
        .map(({ day, data }) => ({
          day,
          ...data.byRange[range],
          stale: data.stale,
          rules: data.rules,
          deps: data.deps,
          hotspots: data.hotspots,
        })),
    };
  },
};
