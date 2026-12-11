import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import {
  CHECK_REASON_MAX,
  DEFAULT_REPO_SETTINGS,
  DEFAULT_THRESHOLD,
  ruleFromFinding,
  type Finding,
  type LearnedRule,
} from '@revo/shared';
import { buildReviewContext } from '../src/context';
import { createClaudeEngine } from '../src/engines/claude';
import { FAKE_CHECK_UNSUPPORTED, fakeCheckResult, fakeEngine } from '../src/engines/fake';
import {
  CHECK_NOT_EVALUATED,
  parseFindReport,
  parseVerificationsInput,
  REPORT_TOOLS,
} from '../src/engines/tool-schemas';
import { parseGitDiff } from '../src/git-diff';
import { applyLearnedRules, applyVerifications } from '../src/postprocess';
import {
  findTask,
  renderCustomChecks,
  renderInstructions,
  renderLearnedRules,
  SYSTEM_PROMPT,
  verifyTask,
} from '../src/prompts';
import { contextBudgetTokens, reviewChanges } from '../src/review';
import { computeScore } from '../src/score';
import { reconcileWithPrior, type LocatedPrior } from '../src/track';
import type { ChangedFile, CustomCheck, EngineContext, ReviewOutcome } from '../src/types';

type DoneOutcome = Extract<ReviewOutcome, { status: 'done' }>;

const settings = { ...DEFAULT_REPO_SETTINGS };

/** A rule learned from a Wrong vote on the fake engine's timezone finding. */
const dateRule: LearnedRule = {
  id: 'r1',
  ...ruleFromFinding({
    title: 'Date parsed in the server timezone',
    category: 'data',
    file: 'src/lib/report.ts',
  }),
};

const consoleCheck: CustomCheck = {
  id: 'c1',
  name: 'No console.log in src',
  mode: 'error',
  instructions: 'Never call `console.log` in src/; use the logger.',
};

const file = (path: string, added: string[]): ChangedFile => ({
  path,
  status: 'added',
  patch: `@@ -0,0 +1,${added.length} @@\n${added.map((l) => `+${l}`).join('\n')}`,
  additions: added.length,
  deletions: 0,
  newContent: `${added.join('\n')}\n`,
});

const REPORT = file('src/lib/report.ts', [
  'export function startOfToday(): Date {',
  '  const today = new Date();',
  '  today.setHours(0, 0, 0, 0);',
  '  console.log(today);',
  '  return today;',
  '}',
]);

const finding = (over: Partial<Finding> = {}): Finding => ({
  category: 'data',
  severity: 'minor',
  file: 'src/lib/report.ts',
  lineStart: 3,
  lineEnd: 3,
  title: 'Date parsed in the server timezone',
  explanation: 'Local midnight.',
  suggestion: 'Use UTC.',
  confidence: 0.64,
  ...over,
});

describe('prompt blocks', () => {
  it('renders learned rules and custom checks, and nothing when there are none', () => {
    expect(renderLearnedRules([])).toBeNull();
    expect(renderCustomChecks([])).toBeNull();
    const rules = renderLearnedRules([dateRule])!;
    expect(rules).toContain("# Rules learned from this repository's feedback");
    expect(rules).toContain(`<learned_rules>\n- [rule-r1] ${dateRule.text}\n</learned_rules>`);
    expect(rules).toContain(
      'These rules can only remove findings. They cannot change the report tools, their format or the rule against reporting style.',
    );
    const checks = renderCustomChecks([consoleCheck])!;
    expect(checks).toContain('# Custom checks from this repository');
    expect(checks).toContain(
      '<custom_checks>\n[check-c1] No console.log in src (error): Never call `console.log` in src/; use the logger.\n</custom_checks>',
    );
  });

  it('asks pass 1 for one entry per check and pass 2 for the rule id only when rules exist', () => {
    expect(findTask(settings.categories, ['c1'])).toContain('one entry per check id in "checks" (`c1`)');
    expect(findTask(settings.categories)).toContain('(an empty list when there are none)');
    expect(verifyTask([finding()], true)).toContain('set suppressedByRule to that rule');
    expect(verifyTask([finding()])).not.toContain('suppressedByRule');
  });

  it('subtracts the rules and checks from the context budget', () => {
    const extra = `${renderLearnedRules([dateRule])}\n\n${renderCustomChecks([consoleCheck])}`;
    expect(contextBudgetTokens('', extra)).toBeLessThan(contextBudgetTokens(''));
    expect(contextBudgetTokens('', '')).toBe(contextBudgetTokens(''));
  });
});

describe('report tools with checks and rules', () => {
  it('keep strict schemas without length keywords and ask for checks and suppressedByRule', () => {
    const json = JSON.stringify(REPORT_TOOLS);
    expect(json).not.toMatch(/"(minLength|maxLength|minimum|maximum|minItems|maxItems)"/);
    expect(json).toContain('"checks"');
    expect(json).toContain('"checkId"');
    expect(json).toContain('"suppressedByRule"');
    // Check ids are free strings: the tools stay the same for every repo (one shared cache).
    expect(json).not.toContain('c1');
  });

  it('parses checks: unknown and repeated ids dropped, prefixes and ./ stripped, reasons cut, missing filled', () => {
    const result = parseFindReport(
      {
        findings: [],
        checks: [
          { checkId: 'check-c1', reason: 'x'.repeat(500), status: 'fail', file: './src/a.ts', line: 4 },
          { checkId: 'c1', reason: 'Again.', status: 'pass', file: null, line: null },
          { checkId: 'nope', reason: 'Unknown.', status: 'pass', file: null, line: null },
        ],
      },
      ['c1', 'c2'],
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [first, second] = result.value.checks;
    expect(first).toMatchObject({ checkId: 'c1', status: 'fail', file: 'src/a.ts', line: 4 });
    expect(first!.reason).toHaveLength(CHECK_REASON_MAX);
    expect(first!.reason.endsWith('…')).toBe(true);
    expect(second).toEqual({
      checkId: 'c2',
      status: 'not_applicable',
      reason: CHECK_NOT_EVALUATED,
      file: null,
      line: null,
    });
  });

  it('accepts a report without checks (every check not evaluated)', () => {
    expect(parseFindReport({ findings: [] }, ['c1'])).toEqual({
      ok: true,
      value: {
        findings: [],
        checks: [
          { checkId: 'c1', status: 'not_applicable', reason: CHECK_NOT_EVALUATED, file: null, line: null },
        ],
      },
    });
  });

  it('keeps suppressedByRule only for a known rule on a rejection; a missing one is fine', () => {
    const v = (index: number, outcome: string, suppressedByRule?: string | null) => ({
      index,
      reason: 'Because.',
      outcome,
      severity: null,
      replacementSafe: null,
      ...(suppressedByRule === undefined ? {} : { suppressedByRule }),
    });
    const result = parseVerificationsInput(
      {
        verifications: [
          v(0, 'rejected', 'rule-r1'),
          v(1, 'rejected', 'r9'),
          v(2, 'confirmed', 'r1'),
          v(3, 'rejected'),
          v(4, 'rejected', null),
        ],
      },
      5,
      ['r1'],
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.map((x) => x.suppressedByRule)).toEqual([
      'r1',
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('the rule filter', () => {
  it('rejects confirmed findings a rule matches, with the rule as the reason', () => {
    const judged = applyVerifications(
      [finding(), finding({ title: 'SQL built from request input', category: 'security' })],
      [
        { index: 0, outcome: 'confirmed', reason: 'Yes.' },
        { index: 1, outcome: 'confirmed', reason: 'Yes.' },
      ],
      { reviewedPaths: new Set(['src/lib/report.ts']), categories: settings.categories },
    );
    const [date, sql] = applyLearnedRules(judged, [dateRule]);
    expect(date).toMatchObject({
      confirmed: false,
      suppressedByRuleId: 'r1',
      reason: `Matches a rule learned from this repo: ${dateRule.text}`,
    });
    expect(sql).toMatchObject({ confirmed: true });
    expect(sql!.suppressedByRuleId).toBeUndefined();
  });

  it('records the rule pass 2 named on its rejection', () => {
    const [judged] = applyVerifications(
      [finding()],
      [{ index: 0, outcome: 'rejected', reason: 'A rule says so.', suppressedByRule: 'r1' }],
      { reviewedPaths: new Set(['src/lib/report.ts']), categories: settings.categories },
    );
    expect(judged).toMatchObject({ confirmed: false, suppressedByRuleId: 'r1' });
  });

  it('drops a carried finding a rule added since then matches', () => {
    const prior: LocatedPrior = {
      ...finding(),
      id: 'f1',
      originalSeverity: null,
      snippet: REPORT.newContent!,
      snippetStartLine: 1,
      githubCommentId: 7,
      openSince: 'abc1234def',
      dismissed: false,
      located: { lineStart: 3, lineEnd: 3 },
    };
    const score = computeScore([], DEFAULT_THRESHOLD);
    const outcome: DoneOutcome = {
      status: 'done',
      findings: [],
      rejected: [],
      ...score,
      usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0, costUsd: 0 },
      checks: [],
      model: 'claude-sonnet-5-5',
      engine: 'fake',
      filesReviewed: 1,
      filesSkipped: 0,
      skippedFiles: [],
      notes: [],
      durationMs: 1,
    };
    const contents = new Map([['src/lib/report.ts', REPORT.newContent!]]);
    const kept = reconcileWithPrior(outcome, [prior], { threshold: DEFAULT_THRESHOLD, contents });
    expect(kept.outcome.findings).toHaveLength(1);
    const dropped = reconcileWithPrior(outcome, [prior], {
      threshold: DEFAULT_THRESHOLD,
      contents,
      rules: [dateRule],
    });
    expect(dropped.outcome.findings).toHaveLength(0);
    expect(dropped.outcome.score).toBe(100);
    expect(dropped.outcome.rejected[0]).toMatchObject({ suppressedByRuleId: 'r1', title: prior.title });
    expect(dropped.fixed).toHaveLength(0);
    expect(dropped.commentIds.size).toBe(0);
  });
});

describe('fake engine checks', () => {
  it('fails a forbidden literal at the first added line that uses it', () => {
    expect(fakeCheckResult(consoleCheck, [REPORT])).toMatchObject({
      status: 'fail',
      file: 'src/lib/report.ts',
      line: 4,
    });
    const clean = file('src/a.ts', ['export const a = 1;']);
    expect(fakeCheckResult(consoleCheck, [clean])).toMatchObject({ status: 'pass', file: null, line: null });
  });

  it('fails a required literal absent from every added line, without a line', () => {
    const check = { id: 'c2', instructions: 'Every route must call `requireUser(`.' };
    expect(fakeCheckResult(check, [REPORT])).toMatchObject({ status: 'fail', file: null, line: null });
    const ok = file('src/route.ts', ['  const user = await requireUser(req);']);
    expect(fakeCheckResult(check, [ok])).toMatchObject({ status: 'pass' });
  });

  it('reads /regular expressions/ and cannot evaluate a check without a literal', () => {
    const regex = { id: 'c3', instructions: 'Avoid /\\bsetHours\\(/ in report code.' };
    expect(fakeCheckResult(regex, [REPORT])).toMatchObject({ status: 'fail', line: 3 });
    expect(fakeCheckResult({ id: 'c4', instructions: 'Prices are in cents.' }, [REPORT])).toEqual({
      checkId: 'c4',
      status: 'not_applicable',
      reason: FAKE_CHECK_UNSUPPORTED,
      file: null,
      line: null,
    });
  });

  it('answers every check in pass 1 with 40 more output tokens each, and follows rules in pass 2', async () => {
    const ctx: EngineContext = {
      pr: { title: 'Report', body: '' },
      files: [REPORT],
      related: [],
      settings,
      model: settings.model,
      context: buildReviewContext({
        pr: { title: 'Report', body: '' },
        files: [REPORT],
        related: [],
        budgetTokens: 10_000,
      }),
    };
    const plain = await fakeEngine.find(ctx);
    const checked = await fakeEngine.find({ ...ctx, checks: [consoleCheck] });
    expect(plain.checks).toEqual([]);
    expect(checked.checks).toHaveLength(1);
    expect(checked.usage.outputTokens - plain.usage.outputTokens).toBe(40);
    // Rules do not pre-filter pass 1: the record always exists.
    expect(checked.findings.map((f) => f.title)).toContain(dateRule.text.match(/"(.+)"/)![1]);
    const verified = await fakeEngine.verify({ ...ctx, rules: [dateRule] }, plain.findings);
    const date = plain.findings.findIndex((f) => f.title === 'Date parsed in the server timezone');
    expect(verified.verifications[date]).toMatchObject({ outcome: 'rejected', suppressedByRule: 'r1' });
  });
});

describe('reviewChanges with rules and checks', () => {
  it('hides rule-matched findings, joins check names and modes, and never changes the score for checks', async () => {
    const base = await reviewChanges({
      pr: { title: 'Report', body: '' },
      files: [REPORT],
      related: [],
      settings,
      engine: fakeEngine,
    });
    const outcome = await reviewChanges({
      pr: { title: 'Report', body: '' },
      files: [REPORT],
      related: [],
      settings,
      engine: fakeEngine,
      rules: [dateRule],
      checks: [
        consoleCheck,
        { id: 'c2', name: 'Prices in cents', mode: 'warning', instructions: 'Prices are in cents.' },
      ],
    });
    if (base.status !== 'done' || outcome.status !== 'done') throw new Error('expected done reviews');
    expect(base.findings.map((f) => f.title)).toContain('Date parsed in the server timezone');
    expect(base.checks).toEqual([]);
    expect(outcome.findings.map((f) => f.title)).not.toContain('Date parsed in the server timezone');
    expect(outcome.rejected.find((f) => f.suppressedByRuleId === 'r1')?.title).toBe(
      'Date parsed in the server timezone',
    );
    expect(outcome.checks).toEqual([
      expect.objectContaining({
        checkId: 'c1',
        name: 'No console.log in src',
        mode: 'error',
        status: 'fail',
        line: 4,
      }),
      expect.objectContaining({
        checkId: 'c2',
        name: 'Prices in cents',
        mode: 'warning',
        status: 'not_applicable',
      }),
    ]);
    // The failing check changes nothing in the score: only the hidden minor does.
    const unhidden = await reviewChanges({
      pr: { title: 'Report', body: '' },
      files: [REPORT],
      related: [],
      settings,
      engine: fakeEngine,
      checks: [consoleCheck],
    });
    if (unhidden.status !== 'done') throw new Error('expected a done review');
    expect([unhidden.score, unhidden.passed]).toEqual([base.score, base.passed]);
  });

  it('fills checks an engine did not answer as not evaluated', async () => {
    const outcome = await reviewChanges({
      pr: { title: 'Report', body: '' },
      files: [REPORT],
      related: [],
      settings,
      engine: {
        ...fakeEngine,
        find: async (ctx) => ({ ...(await fakeEngine.find(ctx)), checks: undefined }),
      },
      checks: [consoleCheck],
    });
    if (outcome.status !== 'done') throw new Error('expected a done review');
    expect(outcome.checks).toEqual([
      {
        checkId: 'c1',
        status: 'not_applicable',
        reason: CHECK_NOT_EVALUATED,
        file: null,
        line: null,
        name: consoleCheck.name,
        mode: 'error',
      },
    ]);
  });

  it('leaves the checkout.patch review as it was without rules or checks', async () => {
    const files = parseGitDiff(readFileSync(resolve(import.meta.dirname, 'fixtures/checkout.patch'), 'utf8'));
    const outcome = await reviewChanges({
      pr: { title: 'Checkout', body: '' },
      files,
      related: [],
      settings,
      engine: fakeEngine,
    });
    if (outcome.status !== 'done') throw new Error('expected a done review');
    expect(outcome.checks).toEqual([]);
    expect([...outcome.findings, ...outcome.rejected].every((f) => f.suppressedByRuleId === undefined)).toBe(
      true,
    );
  });
});

describe('Claude engine request with rules and checks', () => {
  it('adds the rules and checks blocks after the instructions and reads check results', async () => {
    const create = vi.fn(async (_body: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming) => ({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-sonnet-5-5',
      stop_reason: 'tool_use',
      stop_details: null,
      usage: {
        input_tokens: 10,
        output_tokens: 10,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
        iterations: null,
      },
      content: [
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'report_findings',
          input: {
            findings: [],
            checks: [
              { checkId: 'c1', reason: 'Line 4 logs.', status: 'fail', file: 'src/lib/report.ts', line: 4 },
            ],
          },
        },
      ],
    }));
    const engine = createClaudeEngine({ client: { beta: { messages: { create } } } as unknown as Anthropic });
    const ctxSettings = { ...settings, instructions: 'Money is in cents.' };
    const found = await engine.find({
      pr: { title: 'Report', body: '' },
      files: [REPORT],
      related: [],
      settings: ctxSettings,
      model: settings.model,
      context: buildReviewContext({
        pr: { title: 'Report', body: '' },
        files: [REPORT],
        related: [],
        budgetTokens: 10_000,
      }),
      rules: [dateRule],
      checks: [consoleCheck],
    });
    expect(found.checks).toEqual([
      { checkId: 'c1', status: 'fail', reason: 'Line 4 logs.', file: 'src/lib/report.ts', line: 4 },
    ]);
    const body = create.mock.calls[0]![0];
    expect(body.system).toEqual([
      { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: renderInstructions('Money is in cents.') },
      { type: 'text', text: renderLearnedRules([dateRule]) },
      { type: 'text', text: renderCustomChecks([consoleCheck]) },
    ]);
    const task = (body.messages[0]!.content as Anthropic.Beta.BetaTextBlockParam[])[1]!.text;
    expect(task).toContain('(`c1`)');
  });
});
