import 'server-only';
import type { AppStatusDto, BlockedBudgetRepoDto, BlockedReasonDto } from '~/types/status';
import { prisma } from '../../config/prisma';
import { accountAccess, freeTierPaused, freeTierState } from '../accounts/accounts.service';
import { budgetLimit, monthlySpend } from '../repos/budget';

/** Installations where the user is Admin on at least one repo (GitHub role, from the access snapshot). */
async function adminInstallationIds(userId: string, repoIds: string[]): Promise<Set<string>> {
  const rows = await prisma.repoAccess.findMany({
    where: { userId, permission: 'admin', repoId: { in: repoIds } },
    select: { repo: { select: { installationId: true } } },
  });
  return new Set(rows.map((r) => r.repo.installationId));
}

export const statusService = {
  /**
   * Why new pull requests are not reviewed on the repos the user can see:
   * a suspended App, the account's free reviews used up, Revo's free tier
   * paused for everyone, or a repo's monthly budget reached. Repos with
   * reviews turned off are left out (nothing is expected there).
   */
  async get(userId: string, repoIds: string[], now = new Date()): Promise<AppStatusDto> {
    if (repoIds.length === 0) return { blocked: [] };
    const repos = await prisma.repo.findMany({
      where: { id: { in: repoIds }, enabled: true },
      select: {
        id: true,
        fullName: true,
        settings: { select: { monthlyBudgetUsd: true } },
        installation: true,
      },
      orderBy: { fullName: 'asc' },
    });
    if (repos.length === 0) return { blocked: [] };

    const installations = [...new Map(repos.map((r) => [r.installation.id, r.installation])).values()].sort(
      (a, b) => a.accountLogin.localeCompare(b.accountLogin),
    );
    const admin = await adminInstallationIds(userId, repoIds);
    const suspended = installations.filter((i) => i.suspendedAt !== null);
    const free = installations.filter((i) => i.suspendedAt === null && accountAccess(i) === 'free');
    const paused = free.length > 0 && (await freeTierPaused(now));

    const blocked: BlockedReasonDto[] = suspended.map((i) => ({
      kind: 'suspended',
      accountLogin: i.accountLogin,
    }));
    if (paused) {
      blocked.push({ kind: 'free_paused', canEdit: free.some((i) => admin.has(i.id)) });
    } else {
      for (const installation of free) {
        const state = await freeTierState(installation, now, false);
        if (state.used < state.limit) continue;
        blocked.push({
          kind: 'free_limit',
          accountLogin: installation.accountLogin,
          resetsAt: state.resetsAt,
          canEdit: admin.has(installation.id),
        });
      }
    }

    const active = repos.filter((r) => r.installation.suspendedAt === null);
    const spend = await monthlySpend(
      active.map((r) => r.id),
      now,
    );
    const overBudget: BlockedBudgetRepoDto[] = active.flatMap((r) => {
      const spentUsd = spend.get(r.id) ?? 0;
      const budgetUsd = budgetLimit(r.settings);
      return spentUsd >= budgetUsd
        ? [{ id: r.id, fullName: r.fullName, spentUsd: Math.round(spentUsd * 1e6) / 1e6, budgetUsd }]
        : [];
    });
    if (overBudget.length > 0) blocked.push({ kind: 'budget', repos: overBudget });
    return { blocked };
  },
};
