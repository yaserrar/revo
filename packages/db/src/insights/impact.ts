import type { ImpactKind, ResolvedWindow } from '@revo/shared';
import { Prisma } from '../generated/prisma/client';
import type { Severity } from '../generated/prisma/enums';
import type { Db, ImpactFindingRow, ImpactNumbers } from './types';

/**
 * Every problem of the PRs reviewed in the window, with its status (spec 4.1).
 *
 * Scope: PRs with a done review created in the window. A problem is one
 * (PR, findingKey) over all confirmed rows of the PR's done reviews up to the
 * window's end (findingKey: file, category, title trimmed, spaces collapsed,
 * lower-cased, as the worker tracks them). First match wins: fixed (a row with
 * resolution fixed), dismissed (a row with resolution dismissed, or more Wrong
 * than Useful votes), open (a row of the PR's latest done review with no
 * resolution), else not counted. Resolutions and votes after the window's end
 * do not count, so a snapshot of a past day reads that day.
 */
function problemsSql(repoId: string, w: ResolvedWindow) {
  return Prisma.sql`
    WITH scope AS (
      SELECT DISTINCT r."pullRequestId" AS pr_id
      FROM "Review" r
      WHERE r."repoId" = ${repoId} AND r.status = 'done'
        AND r."createdAt" >= ${w.from} AND r."createdAt" <= ${w.to}
    ),
    done AS (
      SELECT r.id, r."pullRequestId" AS pr_id, r."createdAt" AS created_at
      FROM "Review" r JOIN scope s ON s.pr_id = r."pullRequestId"
      WHERE r.status = 'done' AND r."createdAt" <= ${w.to}
    ),
    latest AS (
      SELECT DISTINCT ON (pr_id) pr_id, id AS review_id
      FROM done
      ORDER BY pr_id, created_at DESC, id DESC
    ),
    votes AS (
      SELECT fb."findingId" AS finding_id,
        count(*) FILTER (WHERE fb.outcome = 'wrong') > count(*) FILTER (WHERE fb.outcome = 'useful') AS wrong
      FROM "Feedback" fb
        JOIN "Finding" f ON f.id = fb."findingId"
        JOIN done d ON d.id = f."reviewId"
      WHERE fb."createdAt" <= ${w.to}
      GROUP BY fb."findingId"
    ),
    rows AS (
      SELECT f.id, f."reviewId" AS review_id, d.pr_id, d.created_at AS found_at, f.index,
        f.file || chr(10) || f.category || chr(10) || lower(regexp_replace(btrim(f.title), '\\s+', ' ', 'g')) AS key,
        CASE WHEN f."resolvedAt" IS NULL OR f."resolvedAt" <= ${w.to} THEN f.resolution END AS resolution,
        f."resolvedAt" AS resolved_at, f."resolvedSha" AS resolved_sha,
        coalesce(v.wrong, false) AS voted_wrong,
        f."reviewId" = l.review_id AS in_latest
      FROM "Finding" f
        JOIN done d ON d.id = f."reviewId"
        JOIN latest l ON l.pr_id = d.pr_id
        LEFT JOIN votes v ON v.finding_id = f.id
      WHERE f.verified
    ),
    problems AS (
      SELECT pr_id, key,
        CASE
          WHEN bool_or(resolution = 'fixed') THEN 'fixed'
          WHEN bool_or(resolution = 'dismissed' OR voted_wrong) THEN 'dismissed'
          WHEN bool_or(in_latest AND resolution IS NULL) THEN 'open'
        END AS status
      FROM rows
      GROUP BY pr_id, key
    )`;
}

/** The impact equation over the window and the cost of the PRs merged in it (spec 4.1). */
export async function impact(db: Db, repoId: string, w: ResolvedWindow): Promise<ImpactNumbers> {
  const [counts, merged] = await Promise.all([
    db.$queryRaw<{ fixed: number; dismissed: number; open: number }[]>`
      ${problemsSql(repoId, w)}
      SELECT count(*) FILTER (WHERE status = 'fixed')::int AS fixed,
        count(*) FILTER (WHERE status = 'dismissed')::int AS dismissed,
        count(*) FILTER (WHERE status = 'open')::int AS open
      FROM problems`,
    db.$queryRaw<{ prs: number; cost: number }[]>`
      WITH merged AS (
        SELECT p.id
        FROM "PullRequest" p
        WHERE p."repoId" = ${repoId} AND p."mergedAt" >= ${w.from} AND p."mergedAt" <= ${w.to}
          AND EXISTS (
            SELECT 1 FROM "Review" r
            WHERE r."pullRequestId" = p.id AND r.status = 'done' AND r."createdAt" <= ${w.to}
          )
      )
      SELECT (SELECT count(*) FROM merged)::int AS prs,
        coalesce((
          SELECT sum(c."costUsd")
          FROM "ReviewCost" c
            JOIN "Review" r ON r.id = c."reviewId"
            JOIN merged m ON m.id = r."pullRequestId"
          WHERE c."spentAt" <= ${w.to}
        ), 0)::float8 AS cost`,
  ]);
  const c = counts[0] ?? { fixed: 0, dismissed: 0, open: 0 };
  const m = merged[0] ?? { prs: 0, cost: 0 };
  const found = c.fixed + c.dismissed + c.open;
  const cost = Math.round(m.cost * 1e6) / 1e6;
  return {
    found,
    fixed: c.fixed,
    dismissed: c.dismissed,
    open: c.open,
    fixRate: found === 0 ? null : c.fixed / found,
    mergedPrs: m.prs,
    costMergedUsd: cost,
    costPerMergedPrUsd: m.prs === 0 ? null : Math.round((cost / m.prs) * 1e6) / 1e6,
  };
}

type ImpactFindingSqlRow = {
  id: string;
  severity: Severity;
  category: string;
  title: string;
  file: string;
  line_start: number;
  line_end: number;
  pr_id: string;
  pr_number: number;
  pr_title: string;
  review_id: string;
  resolved_sha: string | null;
  resolved_at: Date | null;
  found_at: Date;
};

const ORDER: Record<ImpactKind, Prisma.Sql> = {
  fixed: Prisma.sql`ORDER BY resolved_at DESC NULLS LAST, found_at DESC, id`,
  dismissed: Prisma.sql`ORDER BY coalesce(resolved_at, found_at) DESC, id`,
  open: Prisma.sql`ORDER BY found_at DESC, id`,
};

/**
 * One page of the problems of a kind (the lists behind the equation's counts):
 * fixed newest fix first, dismissed newest first, open newest found first.
 * `cursor` is the `nextCursor` of the previous page.
 */
export async function impactFindings(
  db: Db,
  repoId: string,
  w: ResolvedWindow,
  kind: ImpactKind,
  { cursor, take }: { cursor?: string; take: number },
): Promise<{ items: ImpactFindingRow[]; nextCursor: string | null }> {
  const offset = cursor && /^\d+$/.test(cursor) ? Number(cursor) : 0;
  const limit = Math.max(1, Math.min(take, 100));
  const rows = await db.$queryRaw<ImpactFindingSqlRow[]>`
    ${problemsSql(repoId, w)},
    picked AS (
      SELECT p.pr_id, p.key FROM problems p WHERE p.status = ${kind}
    ),
    first_row AS (
      SELECT DISTINCT ON (r.pr_id, r.key) r.pr_id, r.key, r.id, r.review_id, r.found_at
      FROM rows r JOIN picked k ON k.pr_id = r.pr_id AND k.key = r.key
      ORDER BY r.pr_id, r.key, r.found_at, r.index
    ),
    resolved AS (
      SELECT DISTINCT ON (r.pr_id, r.key) r.pr_id, r.key, r.resolved_sha, r.resolved_at
      FROM rows r JOIN picked k ON k.pr_id = r.pr_id AND k.key = r.key
      WHERE r.resolution::text = ${kind}
      ORDER BY r.pr_id, r.key, r.resolved_at DESC NULLS LAST
    ),
    listed AS (
      SELECT f.id, f.severity, f.category, f.title, f.file, f."lineStart" AS line_start, f."lineEnd" AS line_end,
        p.id AS pr_id, p.number AS pr_number, p.title AS pr_title, fr.review_id,
        rs.resolved_sha, rs.resolved_at, fr.found_at
      FROM first_row fr
        JOIN "Finding" f ON f.id = fr.id
        JOIN "PullRequest" p ON p.id = fr.pr_id
        LEFT JOIN resolved rs ON rs.pr_id = fr.pr_id AND rs.key = fr.key
    )
    SELECT * FROM listed
    ${ORDER[kind]}
    LIMIT ${limit + 1} OFFSET ${offset}`;
  const items = rows.slice(0, limit).map((r): ImpactFindingRow => ({
    id: r.id,
    severity: r.severity,
    category: r.category,
    title: r.title,
    file: r.file,
    lineStart: r.line_start,
    lineEnd: r.line_end,
    pr: { id: r.pr_id, number: r.pr_number, title: r.pr_title },
    reviewId: r.review_id,
    resolvedSha: r.resolved_sha,
    resolvedAt: r.resolved_at,
    foundAt: r.found_at,
  }));
  return { items, nextCursor: rows.length > limit ? String(offset + limit) : null };
}
