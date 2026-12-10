import { z } from 'zod';
import { globError, RepoSettingsPatchSchema, RepoSettingsSchema } from '@revo/shared';

/**
 * Why a glob pattern is invalid, or null when it is fine. The same rules run in
 * the worker before matching (`@revo/shared` glob engine, linear time).
 */
export { globError };

function refineGlobs(globs: string[], ctx: z.RefinementCtx) {
  const seen = new Set<string>();
  globs.forEach((glob, i) => {
    const error = globError(glob);
    if (error) ctx.addIssue({ code: 'custom', path: [i], message: error });
    else if (seen.has(glob.trim()))
      ctx.addIssue({ code: 'custom', path: [i], message: 'Already in the list.' });
    seen.add(glob.trim());
  });
}

const IgnoreGlobsSchema = RepoSettingsSchema.shape.ignoreGlobs.superRefine(refineGlobs);

/** The settings form (every field, globs validated). */
export const RepoSettingsFormSchema = RepoSettingsSchema.extend({
  ignoreGlobs: IgnoreGlobsSchema,
});
export type RepoSettingsFormValues = z.infer<typeof RepoSettingsFormSchema>;

/** Body of `PATCH /api/repos/[id]/settings`: a partial update with the same rules. */
export const RepoSettingsBodySchema = RepoSettingsPatchSchema.extend({
  ignoreGlobs: IgnoreGlobsSchema.optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });
export type RepoSettingsBody = z.infer<typeof RepoSettingsBodySchema>;

/** UI store key of a repo's settings form (dirty flag and draft, spec F17). */
export function settingsFormKey(repoId: string): string {
  return `settings:${repoId}`;
}

/** JSON with sorted object keys, so two value objects compare by content only. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

/** The fields of `values` that differ from `base`, compared by content. */
export function changedFields(
  values: RepoSettingsFormValues,
  base: RepoSettingsFormValues,
): Partial<RepoSettingsFormValues> {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([key, value]) => canonical(value) !== canonical(base[key as keyof RepoSettingsFormValues]),
    ),
  ) as Partial<RepoSettingsFormValues>;
}

/** A kept settings draft: the form's values and the saved values they were edited from. */
export const SettingsDraftSchema = z.object({ base: RepoSettingsFormSchema, values: RepoSettingsFormSchema });
export type SettingsDraft = z.infer<typeof SettingsDraftSchema>;

/**
 * A kept draft worth restoring into the settings form: only the fields the user
 * edited, laid over the values saved now, so a setting changed elsewhere since
 * (reviews paused from /repos, say) keeps its new value. An invalid draft is
 * dropped, and so is one that no longer changes anything.
 */
export function restorableDraft(
  draft: unknown,
  saved: RepoSettingsFormValues,
): RepoSettingsFormValues | null {
  const parsed = SettingsDraftSchema.safeParse(draft);
  if (!parsed.success) return null;
  const restored = { ...saved, ...changedFields(parsed.data.values, parsed.data.base) };
  return canonical(restored) === canonical(saved) ? null : restored;
}
