import type { InsightRange, PullRequestListQueryInput } from '@revo/shared';

/**
 * Every React Query key lives here. `all` keys are prefixes for invalidation.
 * Add keys for new resources in this file (additive changes only).
 */
export const qk = {
  me: () => ['me'] as const,
  /** No argument: the prefix every invalidation uses. */
  overview: (range?: InsightRange) => (range ? (['overview', range] as const) : (['overview'] as const)),
  /** Reviews-blocked banner (GET /api/status). */
  status: () => ['status'] as const,
  prs: {
    all: () => ['prs'] as const,
    list: (q: PullRequestListQueryInput) => ['prs', 'list', q] as const,
    detail: (id: string) => ['prs', 'detail', id] as const,
    reviews: (id: string) => ['prs', 'detail', id, 'reviews'] as const,
    filters: () => ['prs', 'filters'] as const,
  },
  reviews: {
    detail: (id: string) => ['reviews', id] as const,
  },
  repos: {
    all: () => ['repos'] as const,
    list: () => ['repos', 'list'] as const,
    settings: (id: string) => ['repos', id, 'settings'] as const,
    /** Repo page (GET /api/repos/[id]); `['repos', id]` invalidates it with the settings. */
    detail: (id: string) => ['repos', id, 'detail'] as const,
  },
  accounts: () => ['accounts'] as const,
  trends: (range: string, repo?: string) => ['trends', range, repo ?? 'all'] as const,
};
