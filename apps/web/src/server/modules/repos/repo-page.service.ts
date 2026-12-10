import 'server-only';
import {
  canEditRepoSettings,
  DEFAULT_REPO_SETTINGS,
  EFFECTIVE_AI_ACCESS_LABELS,
  splitFullName,
  type RepoPermission,
} from '@revo/shared';
import type { RepoHead, RepoPageDto } from '~/types/repo-page';
import { prisma } from '../../config/prisma';
import { notFound } from '../../http/errors';
import { presentInstallation } from '../../presenters/repo.presenter';
import { accountAccess } from '../accounts/accounts.service';
import { reposService } from './repos.service';

export const repoPageService = {
  /**
   * The repo when the user can see it, else null (the page answers 404).
   * One light query: the server page and its metadata call it before anything renders.
   */
  async head(repoId: string, repoIds: readonly string[]): Promise<RepoHead | null> {
    if (!repoIds.includes(repoId)) return null;
    const repo = await prisma.repo.findUnique({
      where: { id: repoId },
      select: { id: true, fullName: true },
    });
    return repo ? { ...repo, ...splitFullName(repo.fullName) } : null;
  },

  /** The repo page header and Summary: the /repos row of this repo plus who pays and who may edit. */
  async get(
    repoId: string,
    repoIds: readonly string[],
    permission: RepoPermission,
    now = new Date(),
  ): Promise<RepoPageDto> {
    if (!repoIds.includes(repoId)) throw notFound('Repo');
    const [list, repo] = await Promise.all([
      reposService.list([repoId], now),
      prisma.repo.findUnique({
        where: { id: repoId },
        select: { installation: true, settings: { select: { threshold: true } } },
      }),
    ]);
    const row = list.items[0];
    if (!row || !repo) throw notFound('Repo');
    return {
      repo: row,
      installation: presentInstallation(repo.installation),
      permission,
      canEdit: canEditRepoSettings(permission),
      threshold: repo.settings?.threshold ?? DEFAULT_REPO_SETTINGS.threshold,
      paidBy: EFFECTIVE_AI_ACCESS_LABELS[accountAccess(repo.installation)],
    };
  },
};
