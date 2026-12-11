import { isBotLogin, STALE_PR_DAYS, type ResolvedWindow } from '@revo/shared';
import { Prisma } from '../generated/prisma/client';
import {
  FLOW_MIN_P90,
  PR_SIZE_BUCKETS,
  type Db,
  type FlowNumbers,
  type ReviewBalanceRow,
  type StalePrRow,
} from './types';

const DAY_MS = 86_400_000;
const roundH = (hours: number | null) => (hours === null ? null : Math.round(hours * 10) / 10);

/** Start (YYYY-MM-DD) of every UTC day or ISO week (Monday) from `from` to `to`, like `date_trunc`. */
export function bucketKeys(from: Date, to: Date, unit: 'day' | 'week'): string[] {
  const start = (d: Date) => {
    const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    return unit === 'day' ? day : day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS;
  };
  const step = unit === 'day' ? DAY_MS : 7 * DAY_MS;
  const keys: string[] = [];
  for (let t = start(from); t <= start(to); t += step) keys.push(new Date(t).toISOString().slice(0, 10));
  return keys;
}

type Spread = { median: number | null; p90: number | null; n: number };

/**
 * PR flow of a repo (spec 4.2): time to the first human review (PRs opened in
 * the window), time to merge (PRs merged in it), sizes and opened/merged per
 * bucket. Hours as medians and P90s (`percentile_cont`), one decimal.
 */
export async function flow(db: Db, repoId: string, w: ResolvedWindow, now: Date): Promise<FlowNumbers> {
  const unit = Prisma.raw(`'${w.bucket}'`);
  const [first, merge, waiting, sizes, perBucket] = await Promise.all([
    db.$queryRaw<Spread[]>`
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY h)::float8 AS median,
        percentile_cont(0.9) WITHIN GROUP (ORDER BY h)::float8 AS p90, count(*)::int AS n
      FROM (
        SELECT extract(epoch FROM (p."firstHumanReviewAt" - p."openedAt")) / 3600 AS h
        FROM "PullRequest" p
        WHERE p."repoId" = ${repoId} AND p."openedAt" >= ${w.from} AND p."openedAt" <= ${w.to}
          AND p."firstHumanReviewAt" IS NOT NULL AND p."firstHumanReviewAt" <= ${w.to}
      ) t`,
    db.$queryRaw<Spread[]>`
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY h)::float8 AS median,
        percentile_cont(0.9) WITHIN GROUP (ORDER BY h)::float8 AS p90, count(*)::int AS n
      FROM (
        SELECT extract(epoch FROM (p."mergedAt" - p."openedAt")) / 3600 AS h
        FROM "PullRequest" p
        WHERE p."repoId" = ${repoId} AND p."mergedAt" >= ${w.from} AND p."mergedAt" <= ${w.to}
      ) t`,
    db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n
      FROM "PullRequest" p
      WHERE p."repoId" = ${repoId} AND p.state = 'open' AND NOT p.draft
        AND p."openedAt" >= ${w.from} AND p."openedAt" <= ${w.to}
        AND (p."firstHumanReviewAt" IS NULL OR p."firstHumanReviewAt" > ${now})`,
    db.$queryRaw<{ lines: number | null }[]>`
      SELECT (p.additions + p.deletions)::int AS lines
      FROM "PullRequest" p
      WHERE p."repoId" = ${repoId} AND p."openedAt" >= ${w.from} AND p."openedAt" <= ${w.to}`,
    db.$queryRaw<{ date: string; opened: number; merged: number }[]>`
      SELECT date, sum(opened)::int AS opened, sum(merged)::int AS merged
      FROM (
        SELECT to_char(date_trunc(${unit}, p."openedAt"), 'YYYY-MM-DD') AS date, 1 AS opened, 0 AS merged
        FROM "PullRequest" p
        WHERE p."repoId" = ${repoId} AND p."openedAt" >= ${w.from} AND p."openedAt" <= ${w.to}
        UNION ALL
        SELECT to_char(date_trunc(${unit}, p."mergedAt"), 'YYYY-MM-DD'), 0, 1
        FROM "PullRequest" p
        WHERE p."repoId" = ${repoId} AND p."mergedAt" >= ${w.from} AND p."mergedAt" <= ${w.to}
      ) t
      GROUP BY date`,
  ]);

  const f = first[0] ?? { median: null, p90: null, n: 0 };
  const m = merge[0] ?? { median: null, p90: null, n: 0 };
  const counts = new Map<string, number>(PR_SIZE_BUCKETS.map((b) => [b.bucket, 0]));
  let unknownSize = 0;
  for (const { lines } of sizes) {
    if (lines === null) {
      unknownSize++;
      continue;
    }
    const bucket = PR_SIZE_BUCKETS.find((b) => lines <= b.max)!.bucket;
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
  }
  const byDate = new Map(perBucket.map((r) => [r.date, r]));
  return {
    firstReview: {
      medianH: roundH(f.median),
      p90H: f.n < FLOW_MIN_P90 ? null : roundH(f.p90),
      n: f.n,
      waiting: waiting[0]?.n ?? 0,
    },
    merge: { medianH: roundH(m.median), p90H: m.n < FLOW_MIN_P90 ? null : roundH(m.p90), n: m.n },
    sizes: PR_SIZE_BUCKETS.map((b) => ({ bucket: b.bucket, label: b.label, prs: counts.get(b.bucket) ?? 0 })),
    unknownSize,
    perBucket: bucketKeys(w.from, w.to, w.bucket).map((date) => ({
      date,
      opened: byDate.get(date)?.opened ?? 0,
      merged: byDate.get(date)?.merged ?? 0,
    })),
  };
}

/**
 * Stale condition (spec 4.2): open, not draft, and neither GitHub activity
 * (`githubUpdatedAt`) nor a Revo review for STALE_PR_DAYS. Never the row's
 * `updatedAt`: Revo writes PR rows on every feedback and reviewers sync.
 */
function staleWhere(repoId: string, now: Date) {
  const cutoff = new Date(now.getTime() - STALE_PR_DAYS * DAY_MS);
  return Prisma.sql`
    p."repoId" = ${repoId} AND p.state = 'open' AND NOT p.draft AND p."openedAt" <= ${now}
    AND greatest(coalesce(p."githubUpdatedAt", p."openedAt"), coalesce(p."lastReviewedAt", p."openedAt")) < ${cutoff}`;
}

/** How many PRs of the repo are stale at `now`. */
export async function stalePrCount(db: Db, repoId: string, now: Date): Promise<number> {
  const rows = await db.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM "PullRequest" p WHERE ${staleWhere(repoId, now)}`;
  return rows[0]?.n ?? 0;
}

/** Stale PRs, oldest activity first, at most `take` (≤ 50), with their latest done review. */
export async function stalePrs(db: Db, repoId: string, now: Date, take: number): Promise<StalePrRow[]> {
  const limit = Math.max(1, Math.min(take, 50));
  const rows = await db.$queryRaw<
    {
      id: string;
      number: number;
      title: string;
      author: string;
      url: string;
      opened_at: Date;
      activity_at: Date;
      review_id: string | null;
      score: number | null;
      passed: boolean | null;
      checks_failed: number | null;
    }[]
  >`
    SELECT p.id, p.number, p.title, p.author, p.url, p."openedAt" AS opened_at,
      greatest(coalesce(p."githubUpdatedAt", p."openedAt"), coalesce(p."lastReviewedAt", p."openedAt")) AS activity_at,
      lr.id AS review_id, lr.score, lr.passed, lr."checksFailed" AS checks_failed
    FROM "PullRequest" p
      LEFT JOIN LATERAL (
        SELECT r.id, r.score, r.passed, r."checksFailed"
        FROM "Review" r
        WHERE r."pullRequestId" = p.id AND r.status = 'done'
        ORDER BY r."createdAt" DESC
        LIMIT 1
      ) lr ON true
    WHERE ${staleWhere(repoId, now)}
    ORDER BY activity_at, p.number
    LIMIT ${limit}`;
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    title: r.title,
    author: r.author,
    url: r.url,
    openedAt: r.opened_at,
    lastActivityAt: r.activity_at,
    idleDays: Math.floor((now.getTime() - r.activity_at.getTime()) / DAY_MS),
    latestReview: r.review_id
      ? { id: r.review_id, score: r.score, passed: r.passed, checksFailed: r.checks_failed ?? 0 }
      : null,
  }));
}

/**
 * Who reviews whom (spec 4.4), for PRs opened in the window (Code health uses
 * `resolveWindow('30d', now)`): `given` = PRs where the login is among the
 * human reviewers, `received` = PRs the login authored that got at least one
 * human review. Every non-bot author and reviewer, alphabetical; no ranking.
 */
export async function reviewBalance(db: Db, repoId: string, w: ResolvedWindow): Promise<ReviewBalanceRow[]> {
  const prs = await db.pullRequest.findMany({
    where: { repoId, openedAt: { gte: w.from, lte: w.to } },
    select: { author: true, humanReviewers: true },
  });
  const rows = new Map<string, ReviewBalanceRow>();
  const row = (login: string) => {
    let r = rows.get(login);
    if (!r) {
      r = { login, given: 0, received: 0 };
      rows.set(login, r);
    }
    return r;
  };
  for (const pr of prs) {
    const reviewers = [...new Set(pr.humanReviewers)].filter((login) => !isBotLogin(login));
    if (!isBotLogin(pr.author)) {
      const author = row(pr.author);
      if (reviewers.length > 0) author.received++;
    }
    for (const login of reviewers) row(login).given++;
  }
  return [...rows.values()].sort((a, b) => a.login.localeCompare(b.login));
}
