import type { RepoCheckDto, RepoRuleDto } from '@revo/shared';

/** `GET /api/repos/[id]/rules`: every rule of the repo, newest first. */
export type RulesListDto = {
  items: RepoRuleDto[];
  /** Maintain or Admin on GitHub: may add, edit, switch and delete rules. */
  canEdit: boolean;
};

/** `GET /api/repos/[id]/checks`: the repo's custom checks in their order. */
export type ChecksListDto = {
  items: RepoCheckDto[];
  canEdit: boolean;
  /** MAX_REPO_CHECKS. */
  max: number;
};
