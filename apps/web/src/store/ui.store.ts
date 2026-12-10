import { create } from 'zustand';

/** UI-only state shared across the shell (never server data). */
type UiState = {
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;

  /** Forms with unsaved edits, one key per form (`settings:<repoId>`, `digest:<repoId>`). */
  dirtyForms: Record<string, true>;
  setFormDirty: (key: string, dirty: boolean) => void;
  /** True while any form has unsaved edits. */
  hasUnsavedChanges: () => boolean;
  /** Unsaved form values kept for the session (in memory only), so leaving a form never loses them. */
  formDrafts: Record<string, unknown>;
  /** Stores a form's values, or clears them with `null` (after a save or a discard). */
  setFormDraft: (key: string, values: unknown) => void;
  /** A navigation held back while forms are dirty; the unsaved-changes dialog runs or drops it. */
  pendingNavigation: (() => void) | null;
  setPendingNavigation: (navigate: (() => void) | null) => void;

  /** The last pull request list URL (path + query, always starting with `/prs`), for the PR breadcrumb. */
  lastPrListSearch: string;
  /** Ignores anything that is not a same-origin `/prs` path. */
  setLastPrListSearch: (search: string) => void;
};

/** A same-origin path to the PR list: `/prs`, `/prs?…` (never `//host`, another path or a URL). */
export function isPrListPath(search: string): boolean {
  return search === '/prs' || search.startsWith('/prs?');
}

export const useUiStore = create<UiState>((set, get) => ({
  commandOpen: false,
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  mobileNavOpen: false,
  setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),

  dirtyForms: {},
  setFormDirty: (key, dirty) =>
    set(({ dirtyForms }) => {
      if (dirty === key in dirtyForms) return {};
      if (dirty) return { dirtyForms: { ...dirtyForms, [key]: true } };
      const rest = { ...dirtyForms };
      delete rest[key];
      return { dirtyForms: rest };
    }),
  hasUnsavedChanges: () => Object.keys(get().dirtyForms).length > 0,
  formDrafts: {},
  setFormDraft: (key, values) =>
    set(({ formDrafts }) => {
      if (values !== null) return { formDrafts: { ...formDrafts, [key]: values } };
      if (!(key in formDrafts)) return {};
      const rest = { ...formDrafts };
      delete rest[key];
      return { formDrafts: rest };
    }),
  pendingNavigation: null,
  setPendingNavigation: (pendingNavigation) => set({ pendingNavigation }),

  lastPrListSearch: '/prs',
  setLastPrListSearch: (search) => {
    if (isPrListPath(search)) set({ lastPrListSearch: search });
  },
}));
