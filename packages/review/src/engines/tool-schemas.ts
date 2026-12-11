/**
 * The two report tools the model answers through (spec 7.5: "a tool with a
 * strict JSON schema"). The model-facing schemas are lenient on lengths and
 * ranges (strict tool schemas cannot express them); answers are normalised
 * (trimmed, clamped, cut to the spec's limits) and then validated with the
 * shared Zod schemas. Field order matters: explanations and reasons come
 * before the severity, confidence and outcome they justify.
 */
import { transformJSONSchema } from '@anthropic-ai/sdk/lib/transform-json-schema';
import { z } from 'zod';
import {
  CategorySchema,
  CHECK_REASON_MAX,
  CHECK_STATUSES,
  FindingSchema,
  REPLACEMENT_MAX_CHARS,
  REVIEW_LIMITS,
  SeveritySchema,
  VERIFICATION_OUTCOMES,
  VerificationSchema,
  type Finding,
} from '@revo/shared';
import type Anthropic from '@anthropic-ai/sdk';
import type { CheckResult, RuleVerification } from '../types';

export const FINDINGS_TOOL_NAME = 'report_findings';
export const VERIFICATIONS_TOOL_NAME = 'report_verifications';

const ModelFindingSchema = z.object({
  file: z.string().describe('Path of the changed file, exactly as in the context.'),
  lineStart: z.number().int().describe('First line of the problem, in the NEW file.'),
  lineEnd: z
    .number()
    .int()
    .describe('Last line of the problem, in the NEW file (same as lineStart for one line).'),
  category: CategorySchema,
  title: z.string().describe('Names the defect plainly, under 100 characters.'),
  explanation: z
    .string()
    .describe(
      'What is wrong, the concrete scenario that triggers it and its consequence. Under 800 characters.',
    ),
  suggestion: z
    .string()
    .describe('How to fix it, with a short code example when it helps. Under 800 characters.'),
  replacement: z
    .string()
    .nullable()
    .describe(
      'The exact new code for lines lineStart..lineEnd (all of them, with their indentation), when the fix is a local edit of those lines; null otherwise.',
    ),
  severity: SeveritySchema,
  confidence: z.number().describe('0 to 1: how sure you are this is a real defect.'),
});

const ModelCheckSchema = z.object({
  checkId: z.string().describe('Id of the custom check, as in the context.'),
  reason: z
    .string()
    .describe(
      'Why it passes, fails or does not apply, naming the code that decides it. Under 400 characters.',
    ),
  status: z.enum(CHECK_STATUSES),
  file: z.string().nullable().describe('Changed file that breaks the check; null otherwise.'),
  line: z.number().int().nullable().describe('Line in the NEW file that breaks the check; null otherwise.'),
});

const ModelFindingsSchema = z.object({
  findings: z
    .array(ModelFindingSchema)
    .describe('At most 10 findings, most important first. Empty when nothing meets the bar.'),
  checks: z
    .array(ModelCheckSchema)
    .describe('One entry per custom check id of the repository; empty when it has none.'),
});

const ModelVerificationSchema = z.object({
  index: z.number().int().describe('Index of the finding from pass 1.'),
  reason: z.string().describe('Why, naming the line or code that decides it. Under 400 characters.'),
  outcome: z.enum(VERIFICATION_OUTCOMES),
  severity: SeveritySchema.nullable().describe(
    'A LOWER severity when a confirmed finding is overstated; null to keep it.',
  ),
  replacementSafe: z
    .boolean()
    .nullable()
    .describe(
      'For a finding with a replacement: true only if applying it exactly fixes the problem and breaks nothing; null when there is none.',
    ),
  suppressedByRule: z
    .string()
    .nullable()
    .describe('Id of the learned rule a rejected finding falls under; null otherwise.'),
});

const ModelVerificationsSchema = z.object({
  verifications: z.array(ModelVerificationSchema).describe('Exactly one answer per finding index.'),
});

/**
 * What the parsers accept: the tool schemas above, with the one-click fix
 * fields optional (an answer without them simply has no one-click fix).
 */
const ParsedFindingsSchema = z.object({
  findings: z.array(ModelFindingSchema.partial({ replacement: true })),
  checks: z.array(ModelCheckSchema.partial({ file: true, line: true })).optional(),
});
const ParsedVerificationsSchema = z.object({
  verifications: z.array(ModelVerificationSchema.partial({ replacementSafe: true, suppressedByRule: true })),
});

/** Drops the safe-integer bounds Zod adds to every `.int()`: they say nothing to the model. */
function withoutIntBounds(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutIntBounds);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    const bound =
      (key === 'minimum' || key === 'maximum') && Math.abs(Number(value)) === Number.MAX_SAFE_INTEGER;
    if (!bound) out[key] = withoutIntBounds(value);
  }
  return out;
}

function toolSchema(schema: z.ZodType): Anthropic.Beta.BetaTool.InputSchema {
  const json = withoutIntBounds(z.toJSONSchema(schema)) as Record<string, unknown>;
  return transformJSONSchema(json) as Anthropic.Beta.BetaTool.InputSchema;
}

/** JSON schemas of the two report tools' input (also the subscription engine's structured output). */
export const REPORT_INPUT_SCHEMAS = {
  [FINDINGS_TOOL_NAME]: toolSchema(ModelFindingsSchema),
  [VERIFICATIONS_TOOL_NAME]: toolSchema(ModelVerificationsSchema),
} as const;

/** Both tools go in both passes: an identical tool list keeps the prompt cache shared. */
export const REPORT_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: FINDINGS_TOOL_NAME,
    description:
      'Pass 1 only. Report the real problems found in the change, most important first. Call once; an empty list means the change is clean.',
    strict: true,
    input_schema: REPORT_INPUT_SCHEMAS[FINDINGS_TOOL_NAME],
  },
  {
    name: VERIFICATIONS_TOOL_NAME,
    description:
      'Pass 2 only. Confirm or reject each finding from pass 1, with one answer per index. Call once.',
    strict: true,
    input_schema: REPORT_INPUT_SCHEMAS[VERIFICATIONS_TOOL_NAME],
  },
];

export type ParseResult<T> = { ok: true; value: T } | { ok: false; problem: string };

const cut = (text: string, max: number) => {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
};

const issues = (error: z.ZodError) =>
  error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
    .join('; ');

/**
 * A replacement is kept only when it fits (never cut: half a fix is worse than
 * none). Line endings are normalised and one final newline is dropped, since
 * it replaces whole lines.
 */
function replacementField(value: string | null | undefined): { replacement?: string } {
  if (typeof value !== 'string') return {};
  const code = value.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  return code.length <= REPLACEMENT_MAX_CHARS ? { replacement: code } : {};
}

/** Reason of a check the answer left out: filled in, never retried (no extra spend). */
export const CHECK_NOT_EVALUATED = 'Not evaluated in this review.';

/** An id as the context shows it (`check-<id>`, `rule-<id>`) or bare, back to the bare id. */
const bareId = (value: string, prefix: string) => {
  const id = value.trim();
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
};

/**
 * One result per check id, in the order given: unknown and repeated ids are
 * dropped, reasons cut, `./` stripped from paths, and a check the answer left
 * out is `not_applicable` with {@link CHECK_NOT_EVALUATED}.
 */
function checkResults(
  answers: readonly {
    checkId: string;
    reason: string;
    status: CheckResult['status'];
    file?: string | null;
    line?: number | null;
  }[],
  checkIds: readonly string[],
): CheckResult[] {
  const known = new Set(checkIds);
  const byId = new Map<string, CheckResult>();
  for (const a of answers) {
    const checkId = bareId(a.checkId, 'check-');
    if (!known.has(checkId) || byId.has(checkId)) continue;
    const file = typeof a.file === 'string' ? a.file.trim().replace(/^\.?\//, '') : '';
    const line = typeof a.line === 'number' && a.line >= 1 ? a.line : null;
    byId.set(checkId, {
      checkId,
      status: a.status,
      reason: cut(a.reason, CHECK_REASON_MAX) || CHECK_NOT_EVALUATED,
      file: file || null,
      line: file ? line : null,
    });
  }
  return checkIds.map(
    (checkId) =>
      byId.get(checkId) ?? {
        checkId,
        status: 'not_applicable',
        reason: CHECK_NOT_EVALUATED,
        file: null,
        line: null,
      },
  );
}

/** Normalises and validates pass 1's tool input: the findings, and one result per custom check id. */
export function parseFindReport(
  input: unknown,
  checkIds: readonly string[] = [],
): ParseResult<{ findings: Finding[]; checks: CheckResult[] }> {
  const raw = ParsedFindingsSchema.safeParse(input);
  if (!raw.success)
    return { ok: false, problem: `the input does not match the schema (${issues(raw.error)})` };
  const findings: Finding[] = [];
  for (const [i, f] of raw.data.findings.slice(0, REVIEW_LIMITS.maxFindingsPass1).entries()) {
    const start = Math.max(1, Math.min(f.lineStart, f.lineEnd));
    const candidate = {
      category: f.category,
      severity: f.severity,
      file: f.file.trim().replace(/^\.?\//, ''),
      lineStart: start,
      lineEnd: Math.max(start, f.lineStart, f.lineEnd),
      title: cut(f.title, 100),
      explanation: cut(f.explanation, 800),
      suggestion: cut(f.suggestion, 800),
      confidence: Math.min(1, Math.max(0, f.confidence)),
      ...replacementField(f.replacement),
    };
    const parsed = FindingSchema.safeParse(candidate);
    if (!parsed.success) return { ok: false, problem: `finding ${i} is invalid (${issues(parsed.error)})` };
    findings.push(parsed.data);
  }
  return { ok: true, value: { findings, checks: checkResults(raw.data.checks ?? [], checkIds) } };
}

/** Pass 1's findings alone (a report without custom checks). */
export function parseFindingsInput(input: unknown): ParseResult<Finding[]> {
  const result = parseFindReport(input);
  return result.ok ? { ok: true, value: result.value.findings } : result;
}

/**
 * Normalises and validates pass 2's tool input: one answer per finding index.
 * `suppressedByRule` is kept on a rejection only when it names one of `ruleIds`.
 */
export function parseVerificationsInput(
  input: unknown,
  findingCount: number,
  ruleIds: readonly string[] = [],
): ParseResult<RuleVerification[]> {
  const raw = ParsedVerificationsSchema.safeParse(input);
  if (!raw.success)
    return { ok: false, problem: `the input does not match the schema (${issues(raw.error)})` };
  const rules = new Set(ruleIds);
  const byIndex = new Map<number, RuleVerification>();
  for (const v of raw.data.verifications) {
    if (v.index < 0 || v.index >= findingCount || byIndex.has(v.index)) continue;
    const parsed = VerificationSchema.safeParse({
      index: v.index,
      outcome: v.outcome,
      reason: cut(v.reason, 400),
      ...(v.severity ? { severity: v.severity } : {}),
      ...(typeof v.replacementSafe === 'boolean' ? { replacementSafe: v.replacementSafe } : {}),
    });
    if (!parsed.success)
      return { ok: false, problem: `answer ${v.index} is invalid (${issues(parsed.error)})` };
    const rule = typeof v.suppressedByRule === 'string' ? bareId(v.suppressedByRule, 'rule-') : null;
    byIndex.set(
      v.index,
      rule !== null && rules.has(rule) && parsed.data.outcome === 'rejected'
        ? { ...parsed.data, suppressedByRule: rule }
        : parsed.data,
    );
  }
  const missing = Array.from({ length: findingCount }, (_, i) => i).filter((i) => !byIndex.has(i));
  if (missing.length > 0) return { ok: false, problem: `there is no answer for index ${missing.join(', ')}` };
  return { ok: true, value: [...byIndex.values()].sort((a, b) => a.index - b.index) };
}
