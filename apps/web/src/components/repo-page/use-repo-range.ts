'use client';

import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { INSIGHT_RANGES } from '@revo/shared';
import { REPO_DEFAULT_RANGE } from './tabs';

/** `?range=7d|30d|90d` (default 30 days, left out of the URL), replaced in history like any filter. */
const repoRange = parseAsStringLiteral(INSIGHT_RANGES)
  .withDefault(REPO_DEFAULT_RANGE)
  .withOptions({ history: 'replace', scroll: false, clearOnDefault: true });

/** The repo page window (spec N3): Summary, Review quality and Flow follow it; it survives tab changes. */
export function useRepoRange() {
  return useQueryState('range', repoRange);
}
