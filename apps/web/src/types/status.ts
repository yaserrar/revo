/** A repo whose spend this UTC month reached its monthly budget. */
export type BlockedBudgetRepoDto = { id: string; fullName: string; spentUsd: number; budgetUsd: number };

/** Why new pull requests are not reviewed somewhere the user can see (one entry per cause). */
export type BlockedReasonDto =
  | {
      kind: 'free_limit';
      accountLogin: string;
      /** When the account's free reviews start again (1st of next month, UTC). */
      resetsAt: string;
      /** Admin on one of the account's repos: may add an API key. */
      canEdit: boolean;
    }
  | { kind: 'free_paused'; canEdit: boolean }
  | { kind: 'budget'; repos: BlockedBudgetRepoDto[] }
  | { kind: 'suspended'; accountLogin: string };

/** GET /api/status: what the reviews-blocked banner shows on every app page. */
export type AppStatusDto = { blocked: BlockedReasonDto[] };
