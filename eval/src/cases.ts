import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { applyPatch, parseGitDiff, type ChangedFile, type CustomCheck, type FileReader } from '@revo/review';
import { createDirectoryReader } from '@revo/review/node';
import { CategorySchema, CHECK_STATUSES, type LearnedRule } from '@revo/shared';

/**
 * One eval case per folder in eval/cases (and eval/cases-rules), a pull
 * request against eval/demo-repo:
 *   case.json     { id, title, body, note, expected: [{ file, lineStart, lineEnd, category }] }
 *                 expected = [] for a clean PR; several entries = acceptable locations of one bug
 *                 eval/cases-rules also give the repo's learned `rules` and custom `checks`,
 *                 with `expectedSuppressed` (findings a rule must hide) and `expectedChecks`
 *   change.patch  `git diff` against the demo repo
 */
export const ExpectedSchema = z.object({
  file: z.string(),
  lineStart: z.number().int(),
  lineEnd: z.number().int(),
  category: CategorySchema,
});
export type Expected = z.infer<typeof ExpectedSchema>;

/** A learned rule the case's repo has (what reviews receive). */
export const EvalRuleSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  category: CategorySchema.nullable().default(null),
  pathGlob: z.string().nullable().default(null),
  titleKey: z.string().nullable().default(null),
}) satisfies z.ZodType<LearnedRule>;

/** A custom check the case's repo has. */
export const EvalCheckSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  mode: z.enum(['warning', 'error']),
  instructions: z.string().min(1),
}) satisfies z.ZodType<CustomCheck>;

const CheckStatusSchema = z.enum(CHECK_STATUSES);

/** A check result the review must give: one status or any of several; file and line when they matter. */
export const ExpectedCheckSchema = z.object({
  checkId: z.string(),
  status: z.union([CheckStatusSchema, z.array(CheckStatusSchema).min(1)]),
  file: z.string().optional(),
  line: z.number().int().optional(),
});
export type ExpectedCheck = z.infer<typeof ExpectedCheckSchema>;

/** A finding the rule `rule` must hide (rejected with that rule's id), at these lines (± tolerance). */
export const ExpectedSuppressedSchema = z.object({
  rule: z.string(),
  file: z.string(),
  lineStart: z.number().int(),
  lineEnd: z.number().int(),
});
export type ExpectedSuppressed = z.infer<typeof ExpectedSuppressedSchema>;

export const EvalCaseSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string().default(''),
  /** What the bug is (or why the PR is clean), for people reading the results. */
  note: z.string().default(''),
  expected: z.array(ExpectedSchema),
  rules: z.array(EvalRuleSchema).optional(),
  checks: z.array(EvalCheckSchema).optional(),
  expectedChecks: z.array(ExpectedCheckSchema).optional(),
  expectedSuppressed: z.array(ExpectedSuppressedSchema).optional(),
});

export type EvalCase = z.infer<typeof EvalCaseSchema> & {
  files: ChangedFile[];
  /** Reads the demo repo as it is after this PR (for related files). */
  readFile: FileReader;
};

/** Applies a case's patch to the demo repo in memory: new contents for every changed file. */
export function applyCase(
  demoRepo: string,
  files: ChangedFile[],
  caseId: string,
): Map<string, string | null> {
  const overlay = new Map<string, string | null>();
  for (const file of files) {
    if (file.status === 'removed') {
      overlay.set(file.path, null);
      continue;
    }
    const basePath = join(demoRepo, file.previousPath ?? file.path);
    const base = file.status === 'added' || !existsSync(basePath) ? '' : readFileSync(basePath, 'utf8');
    const next = file.patch ? applyPatch(base, file.patch) : base;
    if (next === null)
      throw new Error(`Case ${caseId}: the patch for ${file.path} does not apply to the demo repo`);
    file.newContent = next;
    overlay.set(file.path, next);
  }
  return overlay;
}

export function loadCases(casesDir: string, demoRepo: string): EvalCase[] {
  return readdirSync(casesDir)
    .filter((name) => existsSync(join(casesDir, name, 'case.json')))
    .sort()
    .map((name) => {
      const dir = join(casesDir, name);
      const meta = EvalCaseSchema.parse(JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8')));
      const files = parseGitDiff(readFileSync(join(dir, 'change.patch'), 'utf8'));
      const overlay = applyCase(demoRepo, files, meta.id);
      return { ...meta, files, readFile: createDirectoryReader(demoRepo, overlay) };
    });
}
