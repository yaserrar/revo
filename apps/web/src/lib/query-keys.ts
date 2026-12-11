import type { ImpactKind, InsightRange, OwnershipDepth, PullRequestListQueryInput } from '@revo/shared';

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
  /** Repo page tabs (wave 2). `['repoInsights', repoId]` invalidates every one of a repo. */
  repoInsights: {
    all: (repoId: string) => ['repoInsights', repoId] as const,
    summary: (repoId: string, range: InsightRange) => ['repoInsights', repoId, 'summary', range] as const,
    impact: (repoId: string, range: InsightRange) => ['repoInsights', repoId, 'impact', range] as const,
    findings: (repoId: string, range: InsightRange, kind: ImpactKind) =>
      ['repoInsights', repoId, 'findings', range, kind] as const,
    flow: (repoId: string, range: InsightRange) => ['repoInsights', repoId, 'flow', range] as const,
    snapshots: (repoId: string, range: InsightRange) => ['repoInsights', repoId, 'snapshots', range] as const,
    health: (repoId: string, depth: OwnershipDepth) => ['repoInsights', repoId, 'health', depth] as const,
  },
  /** Learned rules of a repo (GET /api/repos/[id]/rules). */
  rules: (repoId: string) => ['rules', repoId] as const,
  /** Custom checks of a repo (GET /api/repos/[id]/checks). */
  checks: (repoId: string) => ['checks', repoId] as const,
  /** Weekly digest settings (GET /api/repos/[id]/digest). */
  digest: (repoId: string) => ['digest', repoId] as const,
  /** This week's digest preview (GET /api/repos/[id]/digest/preview). */
  digestPreview: (repoId: string) => ['digest', repoId, 'preview'] as const,
};
