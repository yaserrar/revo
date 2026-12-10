import { formatMoney, formatUtcDate, splitFullName, startOfNextUtcMonth } from '@revo/shared';
import type { AppStatusDto, BlockedReasonDto } from '~/types/status';

/** Plain text, or a link (repo names go to their repo page). */
export type BlockedPart = string | { text: string; href: string };

/** One line of the reviews-blocked banner, with at most one action. */
export type BlockedLine = {
  key: string;
  parts: BlockedPart[];
  action?: { label: string; href: string; ariaLabel?: string };
};

const AI_ACCESS_HREF = '/repos#ai-access';
const NOT_REVIEWED = 'New pull requests are not reviewed.';

/** Settings tab of a repo, scrolled to its budget section. */
export const budgetHref = (repoId: string) => `/repos/${repoId}?tab=settings#budget`;

const ORDER: Record<BlockedReasonDto['kind'], number> = {
  suspended: 0,
  free_paused: 1,
  free_limit: 2,
  budget: 3,
};

function linesOf(reason: BlockedReasonDto, now: Date): BlockedLine[] {
  switch (reason.kind) {
    case 'suspended':
      return [
        {
          key: `suspended:${reason.accountLogin}`,
          parts: [
            `The Revo app is suspended on ${reason.accountLogin}. New pull requests are not reviewed until it is unsuspended on GitHub.`,
          ],
        },
      ];
    case 'free_paused':
      return [
        {
          key: 'free_paused',
          parts: [
            `Revo's free reviews are paused for everyone until ${formatUtcDate(startOfNextUtcMonth(now))}. ${NOT_REVIEWED}`,
          ],
          action: reason.canEdit ? { label: 'Add an API key', href: AI_ACCESS_HREF } : undefined,
        },
      ];
    case 'free_limit':
      return [
        {
          key: `free_limit:${reason.accountLogin}`,
          parts: [
            `Free reviews for ${reason.accountLogin} are used up until ${formatUtcDate(new Date(reason.resetsAt))}. ${NOT_REVIEWED}`,
          ],
          action: reason.canEdit ? { label: 'Add an API key', href: AI_ACCESS_HREF } : undefined,
        },
      ];
    case 'budget':
      return reason.repos.map((repo) => {
        const { name } = splitFullName(repo.fullName);
        return {
          key: `budget:${repo.id}`,
          parts: [
            { text: name, href: `/repos/${repo.id}` },
            ` reached its monthly budget (${formatMoney(repo.budgetUsd)}).`,
          ],
          action: {
            label: 'Raise the budget',
            href: budgetHref(repo.id),
            ariaLabel: `Raise the budget of ${name}`,
          },
        };
      });
  }
}

/** The banner's lines, most severe cause first (a suspended App, then the free tier, then budgets). */
export function blockedLines(status: AppStatusDto, now = new Date()): BlockedLine[] {
  return [...status.blocked]
    .sort((a, b) => ORDER[a.kind] - ORDER[b.kind])
    .flatMap((reason) => linesOf(reason, now));
}

/**
 * What a dismissal hides: the causes, not their numbers. Dismissed for the
 * session, the banner comes back only when a new cause appears.
 */
export function blockedSignature(lines: BlockedLine[]): string {
  return lines.map((l) => l.key).join('|');
}
