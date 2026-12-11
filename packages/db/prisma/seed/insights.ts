/**
 * Repo insights demo data (docs/specs/repo-insights.md §7), written after the
 * PR loop with its own PRNG so the 42 PRs, their reviews and votes stay
 * exactly as before: PR sizes and first human reviews, GitHub activity,
 * fixes and dismissals across pushes, learned rules, custom checks and their
 * results, code and dependency scans, daily snapshots and digest settings.
 */
import { createHash } from 'node:crypto';
import {
  CHECK_REASON_MAX,
  isoWeek,
  normaliseTitle,
  resolveWindow,
  ruleFromFinding,
  type Category,
  type CodeScanData,
  type DependencyPackage,
  type DependencyScanData,
  type HotspotFile,
  type HotspotQuadrant,
  type OwnershipFolder,
  type ScanPerson,
} from '@revo/shared';
import { createSecretBox, hasSecretKeyMaterial, secretHint } from '@revo/shared/secret-box';
import type { Prisma, PrismaClient } from '../../src/generated/prisma/client';
import { computeRepoSnapshot, impact, lastDependencyScan, stalePrs } from '../../src/insights';
import { dependencyCounts } from '@revo/shared';
import { DEMO_AUTHORS, DEMO_REPOS, DEMO_USER, DEMO_USER_LIMITED } from './fixtures';
import { mulberry32 } from './random';
import {
  ADVISORIES,
  CHECKS,
  DEPENDENCIES,
  FINDINGS,
  RULE_HIDDEN,
  SCAN_CONTRACTOR,
  SCAN_FILES,
  SOLO_FOLDERS,
  type RepoKey,
} from './templates';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const rand = mulberry32(20261210);
const between = (min: number, max: number) => Math.round(min + rand() * (max - min));
const chance = (p: number) => rand() < p;
const sha = () => Array.from({ length: 40 }, () => '0123456789abcdef'[Math.floor(rand() * 16)]).join('');
function shuffle<T>(list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

type Ctx = {
  prisma: PrismaClient;
  now: number;
  repoIds: Record<RepoKey, string>;
  maya: { id: string; login: string };
};

// ── PRs: sizes, first human reviews, GitHub activity ────────────────────────

/** A stable order (ids are random per run): the PRNG must meet the rows in the same order every time. */
const PR_ORDER: Prisma.PullRequestOrderByWithRelationInput[] = [
  { repo: { fullName: 'asc' } },
  { number: 'asc' },
];

const SIZE_RANGES = { XS: [2, 10], S: [11, 50], M: [51, 250], L: [251, 1000], XL: [1001, 2600] } as const;
type SizeBucket = keyof typeof SIZE_RANGES;

async function seedPullRequests({ prisma, now }: Ctx) {
  const prs = await prisma.pullRequest.findMany({ orderBy: PR_ORDER });
  const bots = prs.filter((p) => p.author.endsWith('[bot]'));
  // About 6 XS, 12 S, 14 M, 7 L, 3 XL; bot bumps are XS.
  const pool: SizeBucket[] = [
    ...Array<SizeBucket>(Math.max(0, 6 - bots.length)).fill('XS'),
    ...Array<SizeBucket>(12).fill('S'),
    ...Array<SizeBucket>(14).fill('M'),
    ...Array<SizeBucket>(7).fill('L'),
    ...Array<SizeBucket>(3).fill('XL'),
  ];
  shuffle(pool);
  for (const pr of prs) {
    const isBot = bots.includes(pr);
    const bucket: SizeBucket = isBot ? 'XS' : (pool.pop() ?? 'M');
    const [lo, hi] = SIZE_RANGES[bucket];
    const lines = between(lo, hi);
    const additions = isBot ? Math.ceil(lines / 2) : Math.round(lines * (0.55 + rand() * 0.35));
    const changedFiles = isBot ? 2 : Math.max(1, Math.min(60, Math.round(lines / between(15, 45))));

    // ~80% of non-draft, non-bot PRs got a human review, 0.5–30 h after opening (mostly quick).
    let firstHumanReviewAt: Date | null = null;
    let humanReviewers: string[] = [];
    if (!pr.draft && !isBot && chance(0.8)) {
      const hours = 0.5 + 29.5 * rand() ** 2.5;
      const end = Math.min(pr.mergedAt?.getTime() ?? now, pr.closedAt?.getTime() ?? now, now) - 10 * 60_000;
      const at = pr.openedAt.getTime() + hours * HOUR;
      if (at < end) {
        firstHumanReviewAt = new Date(at);
        const others = DEMO_AUTHORS.filter((a) => a !== pr.author);
        humanReviewers = shuffle([...others]).slice(0, chance(0.35) ? 2 : 1);
      }
    }
    // GitHub's updated_at: the newest of opened, last reviewed, merged and closed.
    const githubUpdatedAt = new Date(
      Math.max(
        pr.openedAt.getTime(),
        pr.lastReviewedAt?.getTime() ?? 0,
        pr.mergedAt?.getTime() ?? 0,
        pr.closedAt?.getTime() ?? 0,
      ),
    );
    await prisma.pullRequest.update({
      where: { id: pr.id },
      data: {
        additions,
        deletions: lines - additions,
        changedFiles,
        githubUpdatedAt,
        firstHumanReviewAt,
        humanReviewers,
        reviewsSyncedAt: new Date(now),
      },
    });
  }
}

// ── Findings: fixed by a later push, or dismissed ───────────────────────────

async function seedResolutions({ prisma }: Ctx) {
  const prs = await prisma.pullRequest.findMany({
    orderBy: PR_ORDER,
    select: {
      reviews: {
        where: { status: 'done' },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          headSha: true,
          createdAt: true,
          findings: { where: { verified: true }, orderBy: { index: 'asc' } },
        },
      },
    },
  });
  for (const pr of prs) {
    for (const [i, review] of pr.reviews.entries()) {
      const next = pr.reviews[i + 1];
      if (!next) break;
      const carried = new Set(next.findings.map((f) => f.title));
      for (const finding of review.findings) {
        // A carried template is the same problem, still open.
        if (carried.has(finding.title)) continue;
        const dismissed = chance(0.1);
        await prisma.finding.update({
          where: { id: finding.id },
          data: dismissed
            ? { resolution: 'dismissed', resolvedAt: next.createdAt }
            : { resolution: 'fixed', resolvedAt: next.createdAt, resolvedSha: next.headSha },
        });
      }
    }
  }
}

// ── Learned rules ───────────────────────────────────────────────────────────

/** Done reviews of a repo created after `after`, oldest first. */
function reviewsAfter(prisma: PrismaClient, repoId: string, after: Date) {
  return prisma.review.findMany({
    where: { repoId, status: 'done', createdAt: { gt: after } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, createdAt: true, _count: { select: { findings: true } } },
  });
}

/** The fields a hidden copy of a finding keeps. */
type HiddenFinding = Pick<
  Prisma.FindingCreateManyInput,
  | 'category'
  | 'severity'
  | 'file'
  | 'lineStart'
  | 'lineEnd'
  | 'title'
  | 'explanation'
  | 'suggestion'
  | 'snippet'
  | 'snippetStartLine'
  | 'confidence'
>;

/** Rejected rows a rule hid, one per review from the given ones. */
async function hideFindings(
  prisma: PrismaClient,
  rule: { id: string; text: string },
  finding: HiddenFinding,
  reviews: { id: string; createdAt: Date; _count: { findings: number } }[],
) {
  for (const review of reviews) {
    await prisma.finding.create({
      data: {
        ...finding,
        reviewId: review.id,
        index: review._count.findings,
        verified: false,
        rejectReason: `Matches a rule learned from this repo: ${rule.text}`,
        suppressedByRuleId: rule.id,
        createdAt: review.createdAt,
      },
    });
  }
}

async function seedRules({ prisma, now, repoIds, maya }: Ctx) {
  const storefront = repoIds.storefront;
  const applied = async (repoId: string, since: Date) => (await reviewsAfter(prisma, repoId, since)).length;

  // Maya's Wrong votes on storefront become rules (the oldest first).
  const wrongVotes = await prisma.feedback.findMany({
    where: { userId: maya.id, outcome: 'wrong', finding: { verified: true, review: { repoId: storefront } } },
    orderBy: [{ createdAt: 'asc' }, { finding: { title: 'asc' } }],
    include: { finding: { include: { review: { select: { pullRequestId: true } } } } },
  });
  const voteRules = [];
  for (const [i, vote] of wrongVotes.slice(0, 3).entries()) {
    const f = vote.finding;
    const learned = ruleFromFinding({
      title: f.title,
      category: f.category as Category,
      file: f.file,
      note: vote.note,
    });
    // The newest vote rule (not the noisy oldest one) was widened by hand.
    const edited = i > 0 && i === Math.min(2, wrongVotes.length - 1);
    const rule = await prisma.repoRule.create({
      data: {
        repoId: storefront,
        ...learned,
        ...(edited
          ? {
              text: learned.text.replace(` in ${learned.pathGlob}.`, ' in src/**.'),
              pathGlob: 'src/**',
              editedAt: new Date(vote.createdAt.getTime() + 2 * HOUR),
              editedBy: maya.login,
            }
          : {}),
        note: vote.note,
        source: 'vote',
        sourceFindingId: f.id,
        sourcePullRequestId: f.review.pullRequestId,
        sourceTitle: f.title,
        createdByUserId: maya.id,
        createdByLogin: maya.login,
        appliedCount: await applied(storefront, vote.createdAt),
        createdAt: vote.createdAt,
      },
    });
    voteRules.push({ rule, finding: f });
  }

  // The oldest vote rule hides the same problem again on later reviews: 5+ in 30 days, a noisy rule.
  const noisy = voteRules[0];
  if (noisy) {
    const since = new Date(Math.max(noisy.rule.createdAt.getTime(), now - 29 * DAY));
    const later = (await reviewsAfter(prisma, storefront, since)).slice(0, 6);
    const {
      category,
      severity,
      file,
      lineStart,
      lineEnd,
      title,
      explanation,
      suggestion,
      snippet,
      snippetStartLine,
      confidence,
    } = noisy.finding;
    await hideFindings(
      prisma,
      noisy.rule,
      {
        category,
        severity,
        file,
        lineStart,
        lineEnd,
        title,
        explanation,
        suggestion,
        snippet,
        snippetStartLine,
        confidence,
      },
      later,
    );
  }

  // A thread jonas-weber resolved on someone else's PR: a disabled suggestion, its finding dismissed.
  const resolvedCandidate = await prisma.finding.findFirst({
    where: {
      verified: true,
      resolution: null,
      review: { repoId: storefront, pullRequest: { author: { not: DEMO_USER_LIMITED.login } } },
      id: { notIn: voteRules.map((v) => v.finding.id) },
      feedbacks: { none: {} },
    },
    orderBy: [{ createdAt: 'desc' }, { index: 'asc' }],
    include: { review: { select: { pullRequestId: true, createdAt: true } } },
  });
  if (resolvedCandidate) {
    const resolvedAt = new Date(
      Math.min(resolvedCandidate.review.createdAt.getTime() + 5 * HOUR, now - HOUR),
    );
    await prisma.finding.update({
      where: { id: resolvedCandidate.id },
      data: { resolution: 'dismissed', resolvedAt },
    });
    await prisma.repoRule.create({
      data: {
        repoId: storefront,
        ...ruleFromFinding({
          title: resolvedCandidate.title,
          category: resolvedCandidate.category as Category,
          file: resolvedCandidate.file,
        }),
        enabled: false,
        source: 'github_resolved',
        sourceFindingId: resolvedCandidate.id,
        sourcePullRequestId: resolvedCandidate.review.pullRequestId,
        sourceTitle: resolvedCandidate.title,
        createdByLogin: DEMO_USER_LIMITED.login,
        createdAt: resolvedAt,
      },
    });
  }

  // Written by hand: parseInt (hides 3 rejected rows), and one turned off.
  const parseIntAt = new Date(now - 20 * DAY);
  const parseInt = await prisma.repoRule.create({
    data: {
      repoId: storefront,
      text: 'Do not report "parseInt without a radix" (Bug) in src/**.',
      category: 'bug',
      pathGlob: 'src/**',
      titleKey: normaliseTitle(RULE_HIDDEN.title),
      source: 'manual',
      createdByUserId: maya.id,
      createdByLogin: maya.login,
      appliedCount: await applied(storefront, parseIntAt),
      createdAt: parseIntAt,
    },
  });
  const afterParseInt = await reviewsAfter(prisma, storefront, parseIntAt);
  const hiddenLine = RULE_HIDDEN.startLine + RULE_HIDDEN.line;
  await hideFindings(
    prisma,
    parseInt,
    {
      category: RULE_HIDDEN.category,
      severity: RULE_HIDDEN.severity,
      file: RULE_HIDDEN.file,
      lineStart: hiddenLine,
      lineEnd: hiddenLine + RULE_HIDDEN.span - 1,
      title: RULE_HIDDEN.title,
      explanation: RULE_HIDDEN.explanation,
      suggestion: RULE_HIDDEN.suggestion,
      snippet: RULE_HIDDEN.snippet,
      snippetStartLine: RULE_HIDDEN.startLine,
      confidence: RULE_HIDDEN.confidence,
    },
    [0.2, 0.5, 0.8].map((at) => afterParseInt[Math.floor(at * afterParseInt.length)]!).filter(Boolean),
  );
  await prisma.repoRule.create({
    data: {
      repoId: storefront,
      text: 'Do not ask for unit tests of route handlers in src/app/api/**: the e2e suite covers them.',
      category: 'missing-test',
      pathGlob: 'src/app/api/**',
      enabled: false,
      source: 'manual',
      createdByUserId: maya.id,
      createdByLogin: maya.login,
      appliedCount: await applied(storefront, new Date(now - 26 * DAY)),
      createdAt: new Date(now - 26 * DAY),
      editedAt: new Date(now - 12 * DAY),
      editedBy: maya.login,
    },
  });

  // api: one rule by hand.
  const apiAt = new Date(now - 15 * DAY);
  await prisma.repoRule.create({
    data: {
      repoId: repoIds.api,
      text: 'Do not report "Product may be undefined" (Bug) in src/jobs/**. The sync skips missing products.',
      category: 'bug',
      pathGlob: 'src/jobs/**',
      titleKey: normaliseTitle('Product may be undefined'),
      source: 'manual',
      createdByUserId: maya.id,
      createdByLogin: maya.login,
      appliedCount: await applied(repoIds.api, apiAt),
      createdAt: apiAt,
    },
  });
}

// ── Custom checks and their results ─────────────────────────────────────────

async function seedChecks({ prisma, now, repoIds }: Ctx) {
  for (const key of ['storefront', 'api'] as const) {
    const repoId = repoIds[key];
    const checks = [];
    for (const [position, c] of CHECKS[key].entries())
      checks.push(
        await prisma.repoCheck.create({
          data: { repoId, ...c, position, createdBy: DEMO_USER.login, createdAt: new Date(now - 20 * DAY) },
        }),
      );
    const active = checks.filter((c) => c.mode !== 'off');
    const reviews = await prisma.review.findMany({
      where: { repoId, status: 'done', createdAt: { gte: new Date(now - 14 * DAY) } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, createdAt: true, passed: true, finishedAt: true },
    });
    // storefront: the error check fails once on a passing review (score passes, check fails) and the
    // warning fails 3 times; api: the error check fails once. A few reviews touch no relevant file.
    const errorFail =
      key === 'storefront'
        ? (reviews.find((r) => r.passed) ?? reviews[0])
        : reviews[Math.floor(reviews.length / 2)];
    const warnFails = new Set(
      key === 'storefront'
        ? shuffle(reviews.filter((r) => r !== errorFail).map((r) => r.id)).slice(0, 3)
        : [],
    );
    for (const review of reviews) {
      let failed = 0;
      let warned = 0;
      for (const check of active) {
        const failing = check.mode === 'error' ? review === errorFail : warnFails.has(review.id);
        const notApplicable = !failing && chance(0.15);
        const status = failing ? 'fail' : notApplicable ? 'not_applicable' : 'pass';
        if (failing && check.mode === 'error') failed++;
        if (failing && check.mode === 'warning') warned++;
        const reason = failing
          ? check.mode === 'error'
            ? key === 'storefront'
              ? '`console.log(cart)` was added to the checkout handler.'
              : 'The new refund route reads `req.body.amount` without parsing it with a Zod schema.'
            : 'The shipping fee is computed as `subtotal * 0.08` in dollars instead of cents.'
          : notApplicable
            ? 'No changed file is concerned by this check.'
            : 'Every changed file follows this rule.';
        await prisma.reviewCheckResult.create({
          data: {
            reviewId: review.id,
            repoId,
            checkId: check.id,
            name: check.name,
            mode: check.mode,
            status,
            reason: reason.slice(0, CHECK_REASON_MAX),
            ...(failing
              ? key === 'storefront'
                ? check.mode === 'error'
                  ? { file: 'src/app/api/checkout/route.ts', line: 34 }
                  : { file: 'src/lib/shipping.ts', line: 18 }
                : { file: 'src/routes/orders.ts', line: 52 }
              : {}),
            createdAt: review.finishedAt ?? review.createdAt,
          },
        });
      }
      if (failed || warned)
        await prisma.review.update({
          where: { id: review.id },
          data: { checksFailed: failed, checksWarned: warned },
        });
    }
  }
}

// ── Code scans: hotspots and ownership ──────────────────────────────────────

const RANGES = {
  commits: { high: [14, 30], mid: [5, 13], low: [1, 4] },
  complexity: { high: [18, 45], mid: [7, 17.9], low: [1, 6.9] },
} as const;

const nameOf = (login: string) =>
  login
    .split('-')
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(' ');

/** An opaque person key, like the worker's (a digest of the commit email, never the email itself). */
const personKey = (email: string) =>
  `p${createHash('sha256').update(`revo-person:${email}`).digest('hex').slice(0, 16)}`;

function person(author: string): ScanPerson {
  if (author === SCAN_CONTRACTOR.name)
    return { key: personKey(SCAN_CONTRACTOR.email), login: null, name: SCAN_CONTRACTOR.name };
  return { key: personKey(`${author}@users.noreply.github.com`), login: author, name: nameOf(author) };
}

/** Rank of each value among the values, 0–1 (ties share the lower rank). */
function percentiles(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const n = Math.max(1, values.length - 1);
  return values.map((v) => sorted.indexOf(v) / n);
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function codeScan(key: 'storefront' | 'api', now: number, headSha: string): CodeScanData {
  const solo = SOLO_FOLDERS[key];
  const files = SCAN_FILES[key].map((t) => {
    const [cLo, cHi] = RANGES.commits[t.churn];
    const [xLo, xHi] = RANGES.complexity[t.complexity];
    const commits = between(cLo, cHi);
    const owner = Object.entries(solo).find(([folder]) => t.path.startsWith(`${folder}/`))?.[1];
    const authors = owner
      ? [owner]
      : shuffle([...DEMO_AUTHORS, ...(chance(0.1) ? [SCAN_CONTRACTOR.name] : [])]).slice(0, between(2, 4));
    // Lines per author: the first author wrote most of it.
    const lines = commits * between(6, 38);
    const weights = authors.map((_, i) => (i === 0 ? 3 + rand() * 3 : 0.4 + rand()));
    const total = weights.reduce((s, w) => s + w, 0);
    const byAuthor = authors.map((a, i) => ({
      author: a,
      lines: Math.max(1, Math.round((lines * weights[i]!) / total)),
      commits: Math.max(1, Math.round((commits * weights[i]!) / total)),
    }));
    const daysAgo = t.churn === 'high' ? between(0, 6) : t.churn === 'mid' ? between(2, 25) : between(10, 80);
    return {
      path: t.path,
      commits,
      lines,
      complexity: Math.round((xLo + rand() * (xHi - xLo)) * 10) / 10,
      lastChanged: new Date(now - daysAgo * DAY - between(1, 20) * HOUR),
      byAuthor,
    };
  });

  const churnRank = percentiles(files.map((f) => f.commits * 100_000 + f.lines));
  const complexityRank = percentiles(files.map((f) => f.complexity));
  const thresholds = {
    commits: median(files.map((f) => f.commits)),
    complexity: median(files.map((f) => f.complexity)),
  };
  const quadrantOf = (f: (typeof files)[number]): HotspotQuadrant => {
    const busy = f.commits > thresholds.commits;
    const complex = f.complexity > thresholds.complexity;
    return busy && complex ? 'hotspot' : busy ? 'busy' : complex ? 'complex' : 'calm';
  };
  const hotspots: HotspotFile[] = files
    .map((f, i) => ({
      path: f.path,
      commits: f.commits,
      lines: f.lines,
      authors: f.byAuthor.length,
      lastChanged: f.lastChanged.toISOString(),
      complexity: f.complexity,
      score: Math.round(churnRank[i]! * complexityRank[i]! * 1000) / 1000,
      quadrant: quadrantOf(f),
    }))
    .sort((a, b) => b.score - a.score || b.commits - a.commits);

  // Folders at depths 1–3 (root files under "/").
  const folders = new Map<string, { depth: number; files: typeof files }>();
  for (const file of files) {
    const dirs = file.path.split('/').slice(0, -1);
    if (dirs.length === 0) {
      const root = folders.get('/') ?? { depth: 1, files: [] };
      root.files.push(file);
      folders.set('/', root);
    }
    for (let depth = 1; depth <= Math.min(3, dirs.length); depth++) {
      const path = dirs.slice(0, depth).join('/');
      const folder = folders.get(path) ?? { depth, files: [] };
      folder.files.push(file);
      folders.set(path, folder);
    }
  }
  const ownership: OwnershipFolder[] = [...folders.entries()].map(([path, folder]) => {
    const lines = folder.files.reduce((s, f) => s + f.lines, 0);
    const commits = folder.files.reduce((s, f) => s + f.commits, 0);
    const per = new Map<string, { lines: number; commits: number }>();
    for (const f of folder.files)
      for (const a of f.byAuthor) {
        const p = per.get(a.author) ?? { lines: 0, commits: 0 };
        p.lines += a.lines;
        p.commits += a.commits;
        per.set(a.author, p);
      }
    const authorLines = [...per.values()].reduce((s, p) => s + p.lines, 0);
    const owners = [...per.entries()]
      .map(([author, p]) => ({
        ...person(author),
        share: Math.round((p.lines / authorLines) * 100) / 100,
        p,
      }))
      .sort((a, b) => b.share - a.share);
    return {
      path,
      depth: folder.depth,
      files: folder.files.length,
      commits,
      lines,
      knownBy: owners.filter((o) => o.share >= 0.2 || o.p.commits >= 3).length,
      owners: owners.slice(0, 5).map(({ p: _p, ...o }) => o),
      lastTouched: new Date(Math.max(...folder.files.map((f) => f.lastChanged.getTime()))).toISOString(),
    };
  });
  ownership.sort((a, b) => a.knownBy - b.knownBy || b.lines - a.lines);

  const people = new Map<string, ScanPerson>();
  for (const f of files) for (const a of f.byAuthor) people.set(a.author, person(a.author));
  return {
    version: 1,
    headSha,
    defaultBranch: 'main',
    since: new Date(now - 90 * DAY).toISOString(),
    commits: Math.round(files.reduce((s, f) => s + f.commits, 0) / 2.4),
    truncated: false,
    thresholds,
    files: hotspots.slice(0, 200),
    folders: ownership,
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ── Dependency scans ────────────────────────────────────────────────────────

function outdatedLevel(installed: string, latest: string | null): 'major' | 'minor' | 'patch' | null {
  if (!latest) return null;
  const a = installed.split('.').map(Number);
  const b = latest.split('.').map(Number);
  for (const [i, level] of (['major', 'minor', 'patch'] as const).entries()) {
    if ((b[i] ?? 0) > (a[i] ?? 0)) return level;
    if ((b[i] ?? 0) < (a[i] ?? 0)) return null;
  }
  return null;
}

function dependencyScan(key: 'storefront' | 'api', checkedAt: Date, headSha: string): DependencyScanData {
  const packages: DependencyPackage[] = DEPENDENCIES[key].map(([name, installed, latest, dev]) => {
    const advisory = ADVISORIES[`${name}@${installed}`];
    return {
      name,
      ecosystem: 'npm',
      manifest: 'package.json',
      dev,
      declared: `^${installed}`,
      installed,
      latest,
      outdated: outdatedLevel(installed, latest),
      vulnerabilities: advisory ? [{ ...advisory, url: `https://osv.dev/vulnerability/${advisory.id}` }] : [],
    };
  });
  packages.sort(
    (a, b) => b.vulnerabilities.length - a.vulnerabilities.length || a.name.localeCompare(b.name),
  );
  const unanswered = packages.filter((p) => p.latest === null).length;
  return {
    version: 1,
    headSha,
    defaultBranch: 'main',
    checkedAt: checkedAt.toISOString(),
    manifests: ['package.json'],
    packages,
    errors: unanswered
      ? [`npm registry did not answer for ${unanswered} package${unanswered === 1 ? '' : 's'}`]
      : [],
  };
}

async function seedScans({ prisma, now, repoIds }: Ctx) {
  const finishedAt = new Date(now - 3 * HOUR);
  const startedAt = new Date(finishedAt.getTime() - between(40, 90) * 1000);
  for (const key of ['storefront', 'api'] as const) {
    const headSha = sha();
    const scans: ['code' | 'dependencies', Prisma.InputJsonValue][] = [
      ['code', codeScan(key, now, headSha)],
      ['dependencies', dependencyScan(key, finishedAt, headSha)],
    ];
    for (const [kind, data] of scans)
      await prisma.repoScan.create({
        data: {
          repoId: repoIds[key],
          kind,
          status: 'done',
          trigger: 'schedule',
          headSha,
          defaultBranch: 'main',
          data,
          dataAt: finishedAt,
          startedAt,
          finishedAt,
          createdAt: new Date(now - 21 * DAY),
        },
      });
  }
}

// ── Snapshots and digests ───────────────────────────────────────────────────

async function seedSnapshots({ prisma, now, repoIds }: Ctx) {
  const today = Date.UTC(
    new Date(now).getUTCFullYear(),
    new Date(now).getUTCMonth(),
    new Date(now).getUTCDate(),
  );
  const days: Record<RepoKey, number> = { storefront: 21, api: 21, mobile: 5 };
  for (const key of Object.keys(days) as RepoKey[]) {
    for (let back = days[key]; back >= 1; back--) {
      const day = new Date(today - back * DAY);
      const data = await computeRepoSnapshot(prisma, repoIds[key], day);
      await prisma.repoSnapshot.create({ data: { repoId: repoIds[key], day, data } });
    }
  }
}

async function seedDigests({ prisma, now, repoIds }: Ctx) {
  const date = new Date(now);
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  const monday = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - sinceMonday, 8);
  // The last Monday 08:00 UTC that has passed.
  const lastSent = new Date(monday <= now ? monday : monday - 7 * DAY);
  await prisma.repoDigest.create({
    data: {
      repoId: repoIds.storefront,
      enabled: true,
      channel: 'email',
      recipients: ['maya@northwind-labs.example'],
      weekday: 1,
      lastSentAt: lastSent,
      updatedBy: DEMO_USER.login,
    },
  });
  await prisma.digestDelivery.create({
    data: {
      repoId: repoIds.storefront,
      kind: 'weekly',
      week: isoWeek(lastSent),
      channel: 'email',
      status: 'sent',
      createdAt: lastSent,
    },
  });

  const material = { encryptionKey: process.env.TOKEN_ENCRYPTION_KEY, authSecret: process.env.AUTH_SECRET };
  if (!hasSecretKeyMaterial(material)) {
    console.log(
      'Skipped the api Slack digest: set TOKEN_ENCRYPTION_KEY or AUTH_SECRET to encrypt its webhook.',
    );
    return;
  }
  const webhook = 'http://localhost:4830/slack/hooks/T000/B000/demo';
  await prisma.repoDigest.create({
    data: {
      repoId: repoIds.api,
      enabled: true,
      channel: 'slack',
      slackWebhookEnc: createSecretBox(material).encrypt(webhook),
      slackWebhookHint: secretHint(webhook),
      weekday: 1,
      updatedBy: DEMO_USER.login,
    },
  });
}

/** What the hand-off reports: stale PRs and the 30-day impact equation per repo. */
async function report({ prisma, now, repoIds }: Ctx) {
  for (const key of Object.keys(repoIds) as RepoKey[]) {
    const repo = DEMO_REPOS.find((r) => r.name === key)!;
    const stale = await stalePrs(prisma, repoIds[key], new Date(now), 50);
    const i = await impact(prisma, repoIds[key], resolveWindow('30d', new Date(now)));
    const rate = i.fixRate === null ? '—' : `${Math.round(i.fixRate * 100)}% fixed`;
    console.log(
      `${repo.fullName}: ${i.found} raised · ${i.fixed} fixed · ${i.dismissed} dismissed · ${i.open} open (${rate}); ` +
        `stale PRs: ${stale.length ? stale.map((p) => `#${p.number} (idle ${p.idleDays} days)`).join(', ') : 'none'}`,
    );
  }
}

export async function seedInsights(ctx: Ctx) {
  await seedPullRequests(ctx);
  await seedResolutions(ctx);
  await seedRules(ctx);
  await seedChecks(ctx);
  await seedScans(ctx);
  await seedSnapshots(ctx);
  await seedDigests(ctx);
  const counts = await Promise.all([
    ctx.prisma.repoRule.count(),
    ctx.prisma.repoCheck.count(),
    ctx.prisma.reviewCheckResult.count(),
    ctx.prisma.repoSnapshot.count(),
  ]);
  const scan = await lastDependencyScan(ctx.prisma, ctx.repoIds.storefront);
  const deps = scan ? dependencyCounts(scan) : { direct: 0, vulnerable: 0, outdated: 0 };
  console.log(
    `Insights: ${counts[0]} rules, ${counts[1]} custom checks, ${counts[2]} check results, ${counts[3]} snapshots, ` +
      `storefront dependencies ${deps.direct} (${deps.vulnerable} vulnerable, ${deps.outdated} outdated).`,
  );
  await report(ctx);
}

/** Every FINDINGS file is part of its repo's code scan (checked when the seed module loads). */
for (const t of FINDINGS)
  if (t.repo !== 'mobile' && !SCAN_FILES[t.repo].some((s) => s.path === t.file))
    throw new Error(`SCAN_FILES.${t.repo} misses ${t.file}`);
