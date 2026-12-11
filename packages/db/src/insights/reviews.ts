import type { ResolvedWindow } from '@revo/shared';
import type { Db, PrecisionNumbers, ReviewNumbers } from './types';

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

/**
 * Review runs, PRs reviewed, average score and spend of a repo in the window
 * (glossary D2): the same SQL as Trends for one repo, so `/trends?repo=<id>`
 * and the repo page agree for the same window.
 */
export async function reviewNumbers(db: Db, repoId: string, w: ResolvedWindow): Promise<ReviewNumbers> {
  const rows = await db.$queryRaw<{ runs: number; prs: number; avg_score: number | null; cost: number }[]>`
    SELECT count(*)::int AS runs,
      count(DISTINCT r."pullRequestId")::int AS prs,
      avg(r.score)::float8 AS avg_score,
      (SELECT coalesce(sum(c."costUsd"), 0) FROM "ReviewCost" c
        WHERE c."repoId" = ${repoId} AND c."spentAt" >= ${w.from} AND c."spentAt" <= ${w.to})::float8 AS cost
    FROM "Review" r
    WHERE r."repoId" = ${repoId} AND r.status = 'done'
      AND r."createdAt" >= ${w.from} AND r."createdAt" <= ${w.to}`;
  const t = rows[0] ?? { runs: 0, prs: 0, avg_score: null, cost: 0 };
  const cost = round(t.cost, 6);
  return {
    avgScore: t.avg_score === null ? null : round(t.avg_score, 1),
    reviewRuns: t.runs,
    prsReviewed: t.prs,
    costUsd: cost,
    costPerPrUsd: t.prs === 0 ? null : round(cost / t.prs, 6),
  };
}

/**
 * Precision (glossary D2): useful ÷ (useful + wrong) votes given in the window
 * on findings of these repos, from every source (dashboard, GitHub, fixes),
 * like Overview and Trends.
 */
export async function precision(db: Db, repoIds: string[], w: ResolvedWindow): Promise<PrecisionNumbers> {
  if (repoIds.length === 0) return { useful: 0, wrong: 0, rate: null };
  const rows = await db.$queryRaw<{ useful: number; wrong: number }[]>`
    SELECT count(*) FILTER (WHERE fb.outcome = 'useful')::int AS useful,
      count(*) FILTER (WHERE fb.outcome = 'wrong')::int AS wrong
    FROM "Feedback" fb
      JOIN "Finding" f ON f.id = fb."findingId"
      JOIN "Review" r ON r.id = f."reviewId"
    WHERE r."repoId" = ANY(${repoIds}::text[])
      AND fb."createdAt" >= ${w.from} AND fb."createdAt" <= ${w.to}`;
  const { useful, wrong } = rows[0] ?? { useful: 0, wrong: 0 };
  return { useful, wrong, rate: useful + wrong === 0 ? null : useful / (useful + wrong) };
}
