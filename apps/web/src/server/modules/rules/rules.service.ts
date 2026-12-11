import 'server-only';
import { z } from 'zod';
import { ruleStats } from '@revo/db/insights';
import {
  canEditRepoSettings,
  IdSchema,
  type RepoPermission,
  type RepoRuleBody,
  type RepoRuleDto,
  type RepoRulePatch,
} from '@revo/shared';
import type { RulesListDto } from '~/types/rules-checks';
import { prisma } from '../../config/prisma';
import { forbidden, notFound, unprocessable } from '../../http/errors';
import { presentRule, RULE_INCLUDE } from '../../presenters/rule.presenter';

/** `/api/repos/[id]/rules/[ruleId]`. */
export const RuleParamsSchema = z.object({ id: IdSchema, ruleId: IdSchema });

/** The creator of a rule may take it back for this long without Maintain (the "Undo" of a Wrong vote). */
const RULE_UNDO_WINDOW_MS = 24 * 3600_000;

const EDIT_RULES_FORBIDDEN = 'Changing rules needs the Maintain or Admin role on GitHub.';
const CATCH_ALL_RULE =
  'Give a folder or a category: a rule with neither would hide every finding in this repo.';

type Actor = { id: string; login: string };

/**
 * A rule with no matcher at all would make the deterministic rule filter drop
 * every finding of the repo, so it needs a folder, a category or a title key.
 */
function assertNotCatchAll(rule: {
  pathGlob: string | null;
  category: string | null;
  titleKey: string | null;
}) {
  if (rule.pathGlob === null && rule.category === null && rule.titleKey === null)
    throw unprocessable(CATCH_ALL_RULE);
}

async function findRule(repoId: string, ruleId: string) {
  const rule = await prisma.repoRule.findFirst({ where: { id: ruleId, repoId }, include: RULE_INCLUDE });
  if (!rule) throw notFound('Rule');
  return rule;
}

/** One rule with its suppression counts (`ruleStats` counts every rule of the repo in one query). */
export async function presentOneRule(ruleId: string, repoId: string): Promise<RepoRuleDto> {
  const [rule, stats] = await Promise.all([findRule(repoId, ruleId), ruleStats(prisma, repoId, new Date())]);
  return presentRule(rule, stats.get(rule.id));
}

export const rulesService = {
  /** Every rule of the repo, newest first (the panel groups suggestions above the list). */
  async list(repoId: string, permission: RepoPermission): Promise<RulesListDto> {
    const [rules, stats] = await Promise.all([
      prisma.repoRule.findMany({
        where: { repoId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: RULE_INCLUDE,
      }),
      ruleStats(prisma, repoId, new Date()),
    ]);
    return {
      items: rules.map((r) => presentRule(r, stats.get(r.id))),
      canEdit: canEditRepoSettings(permission),
    };
  },

  /** A rule written by hand (`source: manual`). */
  async create(repoId: string, permission: RepoPermission, user: Actor, body: RepoRuleBody) {
    if (!canEditRepoSettings(permission)) throw forbidden(EDIT_RULES_FORBIDDEN);
    const fields = { pathGlob: body.pathGlob ?? null, category: body.category ?? null, titleKey: null };
    assertNotCatchAll(fields);
    const rule = await prisma.repoRule.create({
      data: {
        repoId,
        text: body.text,
        pathGlob: fields.pathGlob,
        category: fields.category,
        enabled: body.enabled ?? true,
        source: 'manual',
        createdByUserId: user.id,
        createdByLogin: user.login,
      },
    });
    return presentOneRule(rule.id, repoId);
  },

  /**
   * A person's edit: text, folder, category or on/off. Sets `editedAt` and
   * `editedBy`, so taking back the Wrong vote no longer deletes the rule.
   */
  async update(
    repoId: string,
    ruleId: string,
    permission: RepoPermission,
    user: Actor,
    patch: RepoRulePatch,
  ) {
    if (!canEditRepoSettings(permission)) throw forbidden(EDIT_RULES_FORBIDDEN);
    const rule = await findRule(repoId, ruleId);
    const next = {
      pathGlob: patch.pathGlob === undefined ? rule.pathGlob : patch.pathGlob,
      category: patch.category === undefined ? rule.category : patch.category,
      titleKey: rule.titleKey,
    };
    assertNotCatchAll(next);
    await prisma.repoRule.update({
      where: { id: rule.id },
      data: {
        ...(patch.text !== undefined ? { text: patch.text } : {}),
        ...(patch.pathGlob !== undefined ? { pathGlob: next.pathGlob } : {}),
        ...(patch.category !== undefined ? { category: next.category } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        editedAt: new Date(),
        editedBy: user.login,
      },
    });
    return presentOneRule(rule.id, repoId);
  },

  /** Maintain or Admin, or the person who created it in the last 24 hours (Undo after a vote). */
  async remove(repoId: string, ruleId: string, permission: RepoPermission, user: Actor, now = new Date()) {
    const rule = await findRule(repoId, ruleId);
    const undo =
      rule.createdByUserId === user.id && now.getTime() - rule.createdAt.getTime() <= RULE_UNDO_WINDOW_MS;
    if (!undo && !canEditRepoSettings(permission)) throw forbidden(EDIT_RULES_FORBIDDEN);
    await prisma.repoRule.delete({ where: { id: rule.id } });
  },
};
