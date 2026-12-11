import type { EffectiveAiAccess, InstallationDto, ModelId, RepoDto, RepoSettingsDto } from '@revo/shared';

/** Spend of one repo this UTC month against its monthly budget. */
export type BudgetDto = {
  repoId: string;
  repoFullName: string;
  spentUsd: number;
  budgetUsd: number;
  reached: boolean;
};

/** A row of the Repos table. */
export type RepoRowDto = RepoDto & {
  model: string;
  /** PRs with at least one finished review in `resolveWindow('30d')` (METRICS.prsReviewed). */
  prsReviewed: number;
  /** Mean score of finished reviews in the same 30-day window, rounded; null without one. */
  avgScore: number | null;
  /** Newest review of any status and age; null until the first PR is reviewed. */
  lastReviewAt: string | null;
  budget: BudgetDto;
};

export type ReposDto = { items: RepoRowDto[]; installations: InstallationDto[] };

/** A model the settings form offers, with its prices in USD per million tokens. */
export type ModelOptionDto = {
  id: ModelId;
  name: string;
  description: string;
  inputPerMTok: number;
  outputPerMTok: number;
};

export type RepoSettingsPageDto = {
  repo: RepoDto;
  settings: RepoSettingsDto;
  budget: BudgetDto;
  models: ModelOptionDto[];
  builtInIgnoreGlobs: string[];
  /** The user may change these settings (Maintain or Admin on GitHub). */
  canEdit: boolean;
  /** Who pays for this repo's reviews: on the free tier, only `freeTierModels` run. */
  aiAccess: { accountLogin: string; effective: EffectiveAiAccess; freeTierModels: ModelId[] };
};
