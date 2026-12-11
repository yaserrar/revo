import 'server-only';
import { randomUUID } from 'node:crypto';
import { bigintToNumber } from '@revo/db';
import { reviewBalance } from '@revo/db/insights';
import {
  canEditRepoSettings,
  HOTSPOT_WINDOW_DAYS,
  resolveWindow,
  utcDayKey,
  type OwnershipDepth,
  type RepoPermission,
} from '@revo/shared';
import type { CodeHealthDto, RefreshQueuedDto } from '~/types/code-health';
import { logger } from '../../config/logger';
import { prisma } from '../../config/prisma';
import { conflict, HttpError, notFound } from '../../http/errors';
import { enqueueInsights } from '../../queue/insights-queue';
import {
  findingsByFile,
  foldersAtDepth,
  NO_FINDINGS,
  parseCodeScan,
  parseDependencyScan,
  scanState,
  type FileProblemRow,
  type ScanRow,
} from './code-health.shape';

const DAY_MS = 86_400_000;

const SCAN_SELECT = {
  kind: true,
  status: true,
  trigger: true,
  headSha: true,
  defaultBranch: true,
  data: true,
  dataAt: true,
  error: true,
  startedAt: true,
  finishedAt: true,
} as const;

/** Confirmed problems on these files in the last 90 days, one row per file, PR and title. */
function fileProblems(repoId: string, files: string[], since: Date): Promise<FileProblemRow[]> {
  if (files.length === 0) return Promise.resolve([]);
  return prisma.$queryRaw<FileProblemRow[]>`
    SELECT f.file, p.id AS "prId", p.number, p.title AS "prTitle", lower(f.title) AS problem,
           MAX(f."createdAt") AS "lastAt"
    FROM "Finding" f
      JOIN "Review" r ON r.id = f."reviewId"
      JOIN "PullRequest" p ON p.id = r."pullRequestId"
    WHERE r."repoId" = ${repoId} AND f.verified = true AND f."createdAt" >= ${since}
      AND f.file = ANY(${files})
    GROUP BY f.file, p.id, p.number, p.title, lower(f.title)`;
}

/** The newest avatar URL of each PR author of the repo (owners are shown with them). */
async function authorAvatars(repoId: string): Promise<Record<string, string>> {
  const rows = await prisma.$queryRaw<{ login: string; url: string }[]>`
    SELECT DISTINCT ON (p.author) p.author AS login, p."authorAvatarUrl" AS url
    FROM "PullRequest" p
    WHERE p."repoId" = ${repoId} AND p."authorAvatarUrl" IS NOT NULL
    ORDER BY p.author, p."openedAt" DESC`;
  return Object.fromEntries(rows.map((r) => [r.login.toLowerCase(), r.url]));
}

export const codeHealthService = {
  /** The Code health tab: both scans, findings per hotspot, ownership at `depth`, the 30-day review balance. */
  async get(
    repoId: string,
    repoIds: readonly string[],
    permission: RepoPermission,
    depth: OwnershipDepth,
    now = new Date(),
  ): Promise<CodeHealthDto> {
    if (!repoIds.includes(repoId)) throw notFound('Repo');
    const [scans, balance, avatars] = await Promise.all([
      prisma.repoScan.findMany({ where: { repoId }, select: SCAN_SELECT }),
      reviewBalance(prisma, repoId, resolveWindow('30d', now)),
      authorAvatars(repoId),
    ]);
    const row = (kind: 'code' | 'dependencies'): ScanRow | null => scans.find((s) => s.kind === kind) ?? null;

    const code = parseCodeScan(row('code')?.data);
    const problems = await fileProblems(
      repoId,
      code?.files.map((f) => f.path) ?? [],
      new Date(now.getTime() - HOTSPOT_WINDOW_DAYS * DAY_MS),
    );
    const findings = findingsByFile(problems);

    return {
      canEdit: canEditRepoSettings(permission),
      code: scanState(row('code'), parseCodeScan, (data) => ({
        thresholds: data.thresholds,
        commits: data.commits,
        truncated: data.truncated,
        since: data.since,
        hotspots: data.files.map((f) => ({ ...f, findings: findings.get(f.path) ?? NO_FINDINGS })),
        folders: foldersAtDepth(data.folders, depth),
        avatars,
      })),
      dependencies: scanState(row('dependencies'), parseDependencyScan, (data) => data),
      reviewBalance: balance,
    };
  },

  /**
   * "Refresh now" (spec 4.5): a snapshot of today (partial, replaced by the
   * night's run) and a scan, each with a fresh nonce. The scan rows are left
   * alone: the worker marks them running when it starts.
   */
  async refresh(repoId: string, now = new Date()): Promise<RefreshQueuedDto> {
    const repo = await prisma.repo.findUnique({
      where: { id: repoId },
      select: {
        githubId: true,
        fullName: true,
        installation: { select: { githubId: true, suspendedAt: true } },
      },
    });
    if (!repo) throw notFound('Repo');
    if (repo.installation.suspendedAt)
      throw conflict('The GitHub App is suspended on this account, so Revo cannot scan this repo.');
    const repoGithubId = bigintToNumber(repo.githubId);
    try {
      const snapshot = await enqueueInsights(
        { kind: 'snapshot', repoId, repoGithubId, day: utcDayKey(now) },
        randomUUID(),
      );
      const scan = await enqueueInsights(
        {
          kind: 'scan',
          repoId,
          repoGithubId,
          installationGithubId: bigintToNumber(repo.installation.githubId),
          repoFullName: repo.fullName,
          trigger: 'manual',
        },
        randomUUID(),
      );
      return {
        queued: [
          { kind: 'snapshot', jobId: snapshot.jobId },
          { kind: 'scan', jobId: scan.jobId },
        ],
        requestedAt: now.toISOString(),
      };
    } catch (err) {
      logger.error({ err, repoId }, 'refresh could not be queued');
      throw new HttpError(503, 'INTERNAL', 'Revo could not queue the refresh. Try again in a minute.');
    }
  },
};
