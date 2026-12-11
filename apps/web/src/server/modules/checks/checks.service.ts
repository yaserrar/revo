import 'server-only';
import { z } from 'zod';
import {
  canEditRepoSettings,
  IdSchema,
  MAX_REPO_CHECKS,
  RepoCheckMoveSchema,
  RepoCheckPatchSchema,
  type RepoCheckBody,
  type RepoCheckDto,
  type RepoCheckMove,
  type RepoCheckPatch,
  type RepoPermission,
} from '@revo/shared';
import type { ChecksListDto } from '~/types/rules-checks';
import { prisma } from '../../config/prisma';
import { forbidden, notFound, unprocessable } from '../../http/errors';
import { presentCheck } from '../../presenters/check.presenter';

/** `/api/repos/[id]/checks/[checkId]`. */
export const CheckParamsSchema = z.object({ id: IdSchema, checkId: IdSchema });

/** `PATCH`: a move (`{ direction }`) or a partial edit. */
export const CheckPatchBodySchema = z.union([RepoCheckMoveSchema, RepoCheckPatchSchema]);

/** "Failed in 2 of the last 20 reviews". */
const RECENT_CHECK_RESULTS = 20;

const EDIT_CHECKS_FORBIDDEN = 'Changing custom checks needs the Maintain or Admin role on GitHub.';
const TOO_MANY_CHECKS = `A repo can have at most ${MAX_REPO_CHECKS} custom checks. Delete one to add another.`;

const ORDER = [{ position: 'asc' as const }, { createdAt: 'asc' as const }, { id: 'asc' as const }];

function assertCanEdit(permission: RepoPermission) {
  if (!canEditRepoSettings(permission)) throw forbidden(EDIT_CHECKS_FORBIDDEN);
}

/**
 * Failed results among each check's last {@link RECENT_CHECK_RESULTS} results
 * (one per review). One bounded lookup per check of the repo (at most 10):
 * newest first on the (repoId, createdAt) index, never older than the check
 * itself, stopping at the 20th result, so the cost does not grow with the
 * repo's review history.
 */
async function recentFailures(repoId: string): Promise<Map<string, { failed: number; of: number }>> {
  const rows = await prisma.$queryRaw<{ check_id: string; failed: number; of: number }[]>`
    SELECT k.id AS check_id,
      count(*) FILTER (WHERE t.status = 'fail')::int AS failed,
      count(*)::int AS of
    FROM "RepoCheck" k
    CROSS JOIN LATERAL (
      SELECT c.status
      FROM "ReviewCheckResult" c
      WHERE c."repoId" = k."repoId" AND c."checkId" = k.id AND c."createdAt" >= k."createdAt"
      ORDER BY c."createdAt" DESC
      LIMIT ${RECENT_CHECK_RESULTS}
    ) t
    WHERE k."repoId" = ${repoId}
    GROUP BY k.id`;
  return new Map(rows.map((r) => [r.check_id, { failed: r.failed, of: r.of }]));
}

async function presentOne(repoId: string, checkId: string): Promise<RepoCheckDto> {
  const [check, recent] = await Promise.all([
    prisma.repoCheck.findFirst({ where: { id: checkId, repoId } }),
    recentFailures(repoId),
  ]);
  if (!check) throw notFound('Check');
  return presentCheck(check, recent.get(check.id) ?? { failed: 0, of: 0 });
}

/** Serialises writes to one repo's checks (the 10-check limit and the positions). */
async function lockRepoChecks(tx: Pick<typeof prisma, '$queryRaw'>, repoId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`repo-checks:${repoId}`}))::text`;
}

export const checksService = {
  async list(repoId: string, permission: RepoPermission): Promise<ChecksListDto> {
    const [checks, recent] = await Promise.all([
      prisma.repoCheck.findMany({ where: { repoId }, orderBy: ORDER }),
      recentFailures(repoId),
    ]);
    return {
      items: checks.map((c) => presentCheck(c, recent.get(c.id) ?? { failed: 0, of: 0 })),
      canEdit: canEditRepoSettings(permission),
      max: MAX_REPO_CHECKS,
    };
  },

  /** A new check at the end of the list; 422 past {@link MAX_REPO_CHECKS}. */
  async create(repoId: string, permission: RepoPermission, login: string, body: RepoCheckBody) {
    assertCanEdit(permission);
    const id = await prisma.$transaction(async (tx) => {
      await lockRepoChecks(tx, repoId);
      const existing = await tx.repoCheck.findMany({ where: { repoId }, select: { position: true } });
      if (existing.length >= MAX_REPO_CHECKS) throw unprocessable(TOO_MANY_CHECKS);
      const position = existing.reduce((max, c) => Math.max(max, c.position + 1), 0);
      const check = await tx.repoCheck.create({
        data: { repoId, ...body, position, createdBy: login },
      });
      return check.id;
    });
    return presentOne(repoId, id);
  },

  async update(
    repoId: string,
    checkId: string,
    permission: RepoPermission,
    body: RepoCheckPatch | RepoCheckMove,
  ) {
    assertCanEdit(permission);
    if ('direction' in body) return this.move(repoId, checkId, body.direction);
    const found = await prisma.repoCheck.updateMany({ where: { id: checkId, repoId }, data: body });
    if (found.count === 0) throw notFound('Check');
    return presentOne(repoId, checkId);
  },

  /** Swaps a check with its neighbour; positions become 0..n-1. The first stays first on "up". */
  async move(repoId: string, checkId: string, direction: RepoCheckMove['direction']) {
    await prisma.$transaction(async (tx) => {
      await lockRepoChecks(tx, repoId);
      const checks = await tx.repoCheck.findMany({ where: { repoId }, orderBy: ORDER, select: { id: true } });
      const from = checks.findIndex((c) => c.id === checkId);
      if (from === -1) throw notFound('Check');
      const to = direction === 'up' ? from - 1 : from + 1;
      const order = checks.map((c) => c.id);
      if (to >= 0 && to < order.length) [order[from], order[to]] = [order[to]!, order[from]!];
      for (const [position, id] of order.entries())
        await tx.repoCheck.update({ where: { id }, data: { position } });
    });
    return presentOne(repoId, checkId);
  },

  /** Its past results keep their copied name and mode (`checkId` becomes null). */
  async remove(repoId: string, checkId: string, permission: RepoPermission) {
    assertCanEdit(permission);
    const found = await prisma.repoCheck.deleteMany({ where: { id: checkId, repoId } });
    if (found.count === 0) throw notFound('Check');
  },
};
