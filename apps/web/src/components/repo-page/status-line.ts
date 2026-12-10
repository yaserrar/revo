import { MODELS, type ModelId } from '@revo/shared';
import { formatMoney } from '~/lib/format';
import type { RepoPageDto } from '~/types/repo-page';

/** Short model name ("Sonnet 5.5"); an id Revo no longer offers shows as stored. */
export function modelShortName(id: string): string {
  return (MODELS as Partial<Record<string, (typeof MODELS)[ModelId]>>)[id]?.shortName ?? id;
}

/**
 * The repo page's one status line:
 * "Reviews on · Sonnet 5.5 · fails below 70 · $4.12 of $20.00 this month".
 */
export function repoStatusLine({ repo, installation, threshold }: RepoPageDto): string {
  const state = installation.suspended
    ? 'Reviews suspended on GitHub'
    : repo.enabled
      ? 'Reviews on'
      : 'Reviews paused';
  return [
    state,
    modelShortName(repo.model),
    `fails below ${threshold}`,
    `${formatMoney(repo.budget.spentUsd)} of ${formatMoney(repo.budget.budgetUsd)} this month`,
  ].join(' · ');
}
