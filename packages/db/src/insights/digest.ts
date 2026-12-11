import {
  endOfUtcDay,
  isoWeek,
  resolveWindow,
  splitFullName,
  type DigestData,
  type DigestMergedPr,
} from '@revo/shared';
import { impact, impactFindings } from './impact';
import { lastCodeScan, topHotspot } from './scans';
import type { Db } from './types';

const DAY_MS = 86_400_000;

/**
 * Input of the weekly digest (spec 4.9) over the 7 complete UTC days ending
 * yesterday (`resolveWindow('7d', endOfUtcDay(yesterday))`): a retry hours
 * later computes the same numbers, and consecutive digests cover adjacent weeks.
 * Throws when the repo does not exist.
 */
export async function digestData(db: Db, repoId: string, now: Date, appUrl: string): Promise<DigestData> {
  const w = resolveWindow('7d', endOfUtcDay(new Date(now.getTime() - DAY_MS)));
  const base = appUrl.replace(/\/$/, '');
  const [repos, problems, fixed, merged, code] = await Promise.all([
    db.$queryRaw<{ id: string; full_name: string }[]>`
      SELECT r.id, r."fullName" AS full_name FROM "Repo" r WHERE r.id = ${repoId}`,
    impact(db, repoId, w),
    impactFindings(db, repoId, w, 'fixed', { take: 3 }),
    db.$queryRaw<
      {
        id: string;
        number: number;
        title: string;
        score: number | null;
        passed: boolean | null;
        checks_failed: number | null;
      }[]
    >`
      SELECT p.id, p.number, p.title, lr.score, lr.passed, lr."checksFailed" AS checks_failed
      FROM "PullRequest" p
        LEFT JOIN LATERAL (
          SELECT r.score, r.passed, r."checksFailed"
          FROM "Review" r
          WHERE r."pullRequestId" = p.id AND r.status = 'done'
          ORDER BY r."createdAt" DESC
          LIMIT 1
        ) lr ON true
      WHERE p."repoId" = ${repoId} AND p."mergedAt" >= ${w.from} AND p."mergedAt" <= ${w.to}
      ORDER BY p."mergedAt" DESC
      LIMIT 3`,
    lastCodeScan(db, repoId),
  ]);
  const repo = repos[0];
  if (!repo) throw new Error(`Repo ${repoId} not found`);
  const hotspot = topHotspot(code);
  return {
    repo: { id: repo.id, fullName: repo.full_name, name: splitFullName(repo.full_name).name },
    week: isoWeek(now),
    from: w.from.toISOString(),
    to: w.to.toISOString(),
    impact: {
      found: problems.found,
      fixed: problems.fixed,
      dismissed: problems.dismissed,
      open: problems.open,
      fixRate: problems.fixRate,
    },
    merged: merged.map((pr): DigestMergedPr => ({
      id: pr.id,
      number: pr.number,
      title: pr.title,
      score: pr.score,
      checkFailed: pr.passed === null ? null : !pr.passed || (pr.checks_failed ?? 0) > 0,
      url: `${base}/prs/${pr.id}`,
    })),
    fixed: fixed.items.map((f) => ({ title: f.title, file: f.file })),
    hotspot: hotspot
      ? { path: hotspot.path, commits: hotspot.commits, complexity: hotspot.complexity }
      : null,
    links: {
      repoPage: `${base}/repos/${repoId}?range=7d`,
      settings: `${base}/repos/${repoId}?tab=settings#digest`,
    },
  };
}
