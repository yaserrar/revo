/**
 * Repo insights schemas (docs/specs/repo-insights.md §4, §5.4): the JSON stored
 * in RepoSnapshot.data and RepoScan.data (validated on write and on read), and
 * the request bodies and queries of the wave 2 routes. Browser-safe.
 */
import { z } from 'zod';
import {
  CHECK_INSTRUCTIONS_MAX,
  CHECK_MODES,
  CHECK_NAME_MAX,
  DIGEST_CHANNELS,
  DIGEST_MAX_RECIPIENTS,
  RULE_TEXT_MAX,
} from '../constants';
import { globError } from '../glob';
import { INSIGHT_RANGES } from '../windows';
import { CategorySchema } from './finding';

// ── Queries ─────────────────────────────────────────────────────────────────

/** `?range=` of every windowed repo-page route (default 30 days, like the repo page). */
export const RangeQuerySchema = z.object({ range: z.enum(INSIGHT_RANGES).default('30d') });
export type RangeQuery = z.infer<typeof RangeQuerySchema>;

/** Lists of the impact equation (`GET /api/repos/[id]/findings?kind=`). */
export const IMPACT_KINDS = ['fixed', 'dismissed', 'open'] as const;
export type ImpactKind = (typeof IMPACT_KINDS)[number];

/** `GET /api/repos/[id]/findings`: one page of a list of the equation, newest first. */
export const ImpactFindingsQuerySchema = RangeQuerySchema.extend({
  kind: z.enum(IMPACT_KINDS),
  /** `nextCursor` of the previous page. */
  cursor: z.string().max(64).optional(),
  take: z.coerce.number().int().min(1).max(20).default(10),
});
export type ImpactFindingsQuery = z.infer<typeof ImpactFindingsQuerySchema>;

/** Ownership folder depths (`?depth=` of `GET /api/repos/[id]/health`). */
export const OWNERSHIP_DEPTHS = [1, 2, 3] as const;
export type OwnershipDepth = (typeof OWNERSHIP_DEPTHS)[number];
export const HealthQuerySchema = z.object({
  depth: z.coerce
    .number()
    .int()
    .min(1)
    .max(3)
    .default(2)
    .transform((d) => d as OwnershipDepth),
});

// ── Code scan (hotspots + ownership, spec 4.3 and 4.4) ──────────────────────

/** Split at the medians of the considered files: churn (commits) × complexity. */
export const HOTSPOT_QUADRANTS = ['hotspot', 'busy', 'complex', 'calm'] as const;
export type HotspotQuadrant = (typeof HOTSPOT_QUADRANTS)[number];
export const HOTSPOT_QUADRANT_LABELS: Record<HotspotQuadrant, string> = {
  hotspot: 'Hotspot',
  busy: 'Busy',
  complex: 'Complex',
  calm: 'Calm',
};
export const HOTSPOT_QUADRANT_DESCRIPTIONS: Record<HotspotQuadrant, string> = {
  hotspot: 'Changes often and hard to read',
  busy: 'Changes often, easy to read',
  complex: 'Hard to read, rarely changes',
  calm: 'Rarely changes, easy to read',
};
/** Files kept in a code scan, by hotspot score. */
export const MAX_HOTSPOT_FILES = 200;

export const HotspotFileSchema = z.object({
  path: z.string().min(1),
  /** Commits that touched the file in the scanned history (90 days). */
  commits: z.number().int().min(0),
  /** Lines added + deleted in those commits. */
  lines: z.number().int().min(0),
  /** Distinct authors of those commits. */
  authors: z.number().int().min(0),
  /** ISO time of the newest of those commits. */
  lastChanged: z.string(),
  /** Indentation + branching measure, one decimal (spec 4.3). */
  complexity: z.number().min(0),
  /** Percentile of churn × percentile of complexity, 0–1. */
  score: z.number().min(0).max(1),
  quadrant: z.enum(HOTSPOT_QUADRANTS),
});
export type HotspotFile = z.infer<typeof HotspotFileSchema>;

/** One author of a scanned history: `key` is opaque (a digest, never the email), `login` when it maps to GitHub. */
export const ScanPersonSchema = z.object({
  key: z.string().min(1),
  login: z.string().nullable(),
  name: z.string(),
});
export type ScanPerson = z.infer<typeof ScanPersonSchema>;

export const FolderOwnerSchema = ScanPersonSchema.extend({
  /** Share of the folder's changed lines, 0–1. */
  share: z.number().min(0).max(1),
});
export type FolderOwner = z.infer<typeof FolderOwnerSchema>;

export const OwnershipFolderSchema = z.object({
  /** `src/lib`; files at the repo root count under `/`. */
  path: z.string().min(1),
  depth: z.number().int().min(1).max(3),
  files: z.number().int().min(0),
  commits: z.number().int().min(0),
  lines: z.number().int().min(0),
  /** Authors with ≥ 20% of the folder's changed lines or ≥ 3 commits in it. */
  knownBy: z.number().int().min(0),
  /** Top 5 by share. */
  owners: z.array(FolderOwnerSchema).max(5),
  /** ISO time of the newest commit in the folder. */
  lastTouched: z.string(),
});
export type OwnershipFolder = z.infer<typeof OwnershipFolderSchema>;

export const CodeScanDataSchema = z.object({
  version: z.literal(1),
  headSha: z.string(),
  defaultBranch: z.string(),
  /** ISO start of the history read (90 days before the scan). */
  since: z.string(),
  /** Commits read (boundary commits of a shallow clone excluded). */
  commits: z.number().int().min(0),
  /** True when the 10,000-commit cap was reached. */
  truncated: z.boolean(),
  /** Medians that split the quadrants. */
  thresholds: z.object({ commits: z.number().min(0), complexity: z.number().min(0) }),
  files: z.array(HotspotFileSchema).max(MAX_HOTSPOT_FILES),
  /** Depths 1–3, risk order (knownBy ascending, then churn descending). */
  folders: z.array(OwnershipFolderSchema),
  people: z.array(ScanPersonSchema),
});
export type CodeScanData = z.infer<typeof CodeScanDataSchema>;

// ── Dependency scan (spec 4.8) ──────────────────────────────────────────────

export const DEPENDENCY_ECOSYSTEMS = ['npm', 'PyPI'] as const;
export type DependencyEcosystem = (typeof DEPENDENCY_ECOSYSTEMS)[number];

/** Advisory severities (OSV `database_specific.severity`); not the finding severities. */
export const ADVISORY_SEVERITIES = ['critical', 'high', 'moderate', 'low', 'unknown'] as const;
export type AdvisorySeverity = (typeof ADVISORY_SEVERITIES)[number];
export const ADVISORY_SEVERITY_LABELS: Record<AdvisorySeverity, string> = {
  critical: 'Critical',
  high: 'High',
  moderate: 'Moderate',
  low: 'Low',
  unknown: 'Unknown',
};

export const OUTDATED_LEVELS = ['major', 'minor', 'patch'] as const;
export type OutdatedLevel = (typeof OUTDATED_LEVELS)[number];

export const VulnerabilitySchema = z.object({
  /** OSV id, e.g. GHSA-35jh-r3h4-6jhm. */
  id: z.string().min(1),
  /** CVE ids and other aliases. */
  aliases: z.array(z.string()),
  summary: z.string(),
  severity: z.enum(ADVISORY_SEVERITIES),
  /** First fixed version for this package, when OSV gives one. */
  fixed: z.string().nullable(),
  /** https://osv.dev/vulnerability/<id> */
  url: z.string(),
});
export type Vulnerability = z.infer<typeof VulnerabilitySchema>;

export const DependencyPackageSchema = z.object({
  name: z.string().min(1),
  ecosystem: z.enum(DEPENDENCY_ECOSYSTEMS),
  /** Manifest path relative to the repo root (`package.json`, `apps/web/package.json`, `requirements.txt`). */
  manifest: z.string(),
  /** From devDependencies. */
  dev: z.boolean(),
  /** The range or pin written in the manifest. */
  declared: z.string(),
  /** From the lockfile (or the `==` pin); null = not pinned, no vulnerability lookup. */
  installed: z.string().nullable(),
  latest: z.string().nullable(),
  outdated: z.enum(OUTDATED_LEVELS).nullable(),
  vulnerabilities: z.array(VulnerabilitySchema),
});
export type DependencyPackage = z.infer<typeof DependencyPackageSchema>;

export const DependencyScanDataSchema = z.object({
  version: z.literal(1),
  headSha: z.string(),
  defaultBranch: z.string(),
  /** ISO time OSV and the registries were asked. */
  checkedAt: z.string(),
  /** Manifests read; empty = "No package.json or requirements.txt found." */
  manifests: z.array(z.string()),
  /** Direct dependencies, vulnerable first. */
  packages: z.array(DependencyPackageSchema),
  /** Partial failures, e.g. "npm registry did not answer for 3 packages". The scan still succeeds. */
  errors: z.array(z.string()),
});
export type DependencyScanData = z.infer<typeof DependencyScanDataSchema>;

/** Header counts of a dependency scan: vulnerable, outdated and direct packages. */
export function dependencyCounts(data: DependencyScanData): {
  vulnerable: number;
  outdated: number;
  direct: number;
} {
  return {
    vulnerable: data.packages.filter((p) => p.vulnerabilities.length > 0).length,
    outdated: data.packages.filter((p) => p.outdated !== null).length,
    direct: data.packages.length,
  };
}

// ── Daily snapshots (spec 4.5) ──────────────────────────────────────────────

/** Rolling values of one window (7, 30 or 90 days) ending at the end of the snapshot's day. */
export const WindowValuesSchema = z.object({
  avgScore: z.number().nullable(),
  reviewRuns: z.number().int().min(0),
  prsReviewed: z.number().int().min(0),
  precision: z.object({
    useful: z.number().int().min(0),
    wrong: z.number().int().min(0),
    rate: z.number().min(0).max(1).nullable(),
  }),
  impact: z.object({
    found: z.number().int().min(0),
    fixed: z.number().int().min(0),
    dismissed: z.number().int().min(0),
    open: z.number().int().min(0),
    fixRate: z.number().min(0).max(1).nullable(),
  }),
  costUsd: z.number().min(0),
  costPerMergedPrUsd: z.number().min(0).nullable(),
  mergedPrs: z.number().int().min(0),
  flow: z.object({
    firstReviewMedianH: z.number().min(0).nullable(),
    mergeMedianH: z.number().min(0).nullable(),
    opened: z.number().int().min(0),
  }),
  checks: z.object({ failed: z.number().int().min(0), warned: z.number().int().min(0) }),
});
export type WindowValues = z.infer<typeof WindowValuesSchema>;

export const RepoSnapshotDataSchema = z.object({
  version: z.literal(1),
  /** UTC day, YYYY-MM-DD. */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  byRange: z.object({ '7d': WindowValuesSchema, '30d': WindowValuesSchema, '90d': WindowValuesSchema }),
  // Point-in-time values (no window), as of the end of the day:
  stale: z.number().int().min(0),
  rules: z.object({ enabled: z.number().int().min(0), suppressed: z.number().int().min(0) }),
  deps: z.object({ vulnerable: z.number().int().min(0), outdated: z.number().int().min(0) }).nullable(),
  hotspots: z.object({ count: z.number().int().min(0) }).nullable(),
});
export type RepoSnapshotData = z.infer<typeof RepoSnapshotDataSchema>;

// ── Learned rules and custom checks (spec 4.6, 4.7) ─────────────────────────

const optionalGlob = z
  .string()
  .trim()
  .max(200)
  .superRefine((glob, ctx) => {
    const error = glob === '' ? null : globError(glob);
    if (error) ctx.addIssue({ code: 'custom', message: error });
  })
  .transform((glob) => (glob === '' ? null : glob));

export const RepoRuleBodySchema = z.object({
  text: z.string().trim().min(1, 'Write the rule.').max(RULE_TEXT_MAX, `At most ${RULE_TEXT_MAX} characters`),
  /** Folder or file glob the rule applies to; empty or null = every file. */
  pathGlob: optionalGlob.nullable().optional(),
  /** null = every category. */
  category: CategorySchema.nullable().optional(),
  enabled: z.boolean().optional(),
});
export type RepoRuleBody = z.infer<typeof RepoRuleBodySchema>;
export const RepoRulePatchSchema = RepoRuleBodySchema.partial();
export type RepoRulePatch = z.infer<typeof RepoRulePatchSchema>;

export const RepoCheckBodySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name the check.')
    .max(CHECK_NAME_MAX, `At most ${CHECK_NAME_MAX} characters`),
  instructions: z
    .string()
    .trim()
    .min(1, 'Say what to check.')
    .max(CHECK_INSTRUCTIONS_MAX, 'At most 2,000 characters'),
  mode: z.enum(CHECK_MODES),
});
export type RepoCheckBody = z.infer<typeof RepoCheckBodySchema>;
export const RepoCheckPatchSchema = RepoCheckBodySchema.partial();
export type RepoCheckPatch = z.infer<typeof RepoCheckPatchSchema>;
/** `PATCH /api/repos/[id]/checks/[checkId]` with a move instead of a patch. */
export const RepoCheckMoveSchema = z.object({ direction: z.enum(['up', 'down']) });
export type RepoCheckMove = z.infer<typeof RepoCheckMoveSchema>;

// ── Weekly digest (spec 4.9) ────────────────────────────────────────────────

/** ISO weekdays, 1 = Monday. */
export const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

/** Production Slack incoming webhooks. Test mode also accepts any http://localhost URL (the mock). */
export const SLACK_WEBHOOK_PATTERN = /^https:\/\/hooks\.slack\.com\/services\//;
const LOCAL_URL_PATTERN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//;

/** Whether a Slack webhook URL may be saved (`allowLocalhost` = test mode). */
export function slackWebhookAllowed(url: string, allowLocalhost: boolean): boolean {
  return SLACK_WEBHOOK_PATTERN.test(url) || (allowLocalhost && LOCAL_URL_PATTERN.test(url));
}

export const DIGEST_SLACK_MISSING = 'Add a Slack webhook URL.';
export const DIGEST_RECIPIENTS_MISSING = 'Add at least one email address.';

/**
 * `PUT /api/repos/[id]/digest`. `slackWebhookUrl`: a new URL, null to remove
 * the saved one, absent to keep it. The schema cannot see a URL saved earlier:
 * the server also refuses Slack without one (`digestSlackMissing`).
 */
export const DigestSettingsBodySchema = z
  .object({
    enabled: z.boolean(),
    channel: z.enum(DIGEST_CHANNELS),
    recipients: z
      .array(z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.')))
      .max(DIGEST_MAX_RECIPIENTS, `At most ${DIGEST_MAX_RECIPIENTS} addresses`)
      .refine((list) => new Set(list).size === list.length, 'Each address only once.'),
    weekday: z.number().int().min(1).max(7),
    slackWebhookUrl: z.url().max(500).nullable().optional(),
  })
  .superRefine((body, ctx) => {
    if (body.enabled && body.channel === 'email' && body.recipients.length === 0)
      ctx.addIssue({ code: 'custom', path: ['recipients'], message: DIGEST_RECIPIENTS_MISSING });
    if (body.enabled && body.channel === 'slack' && body.slackWebhookUrl === null)
      ctx.addIssue({ code: 'custom', path: ['slackWebhookUrl'], message: DIGEST_SLACK_MISSING });
  });
export type DigestSettingsBody = z.infer<typeof DigestSettingsBodySchema>;

/** True when an enabled Slack digest would have no webhook (none given, none saved). */
export function digestSlackMissing(body: DigestSettingsBody, slackSaved: boolean): boolean {
  if (!body.enabled || body.channel !== 'slack') return false;
  return body.slackWebhookUrl === null || (body.slackWebhookUrl === undefined && !slackSaved);
}

/** `POST /api/repos/[id]/digest/test`: the address for an email test (Slack tests post to the saved webhook). */
export const DigestTestBodySchema = z.object({ email: z.email('Enter a valid email address.').optional() });
export type DigestTestBody = z.infer<typeof DigestTestBodySchema>;

/** `POST /api/digest/unsubscribe` (public): repo id, base64url email, signature. */
export const UnsubscribeBodySchema = z.object({
  r: z.string().min(1).max(64),
  e: z.string().min(1).max(400),
  t: z.string().min(1).max(64),
});
export type UnsubscribeBody = z.infer<typeof UnsubscribeBodySchema>;
