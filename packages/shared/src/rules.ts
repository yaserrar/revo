/**
 * Learned rules (docs/specs/repo-insights.md §4.6): the deterministic template
 * that turns a dismissed finding into a rule, and the matcher the review
 * pipeline uses to drop findings a rule covers. No AI, browser-safe.
 */
import { CATEGORIES, CATEGORY_LABELS, RULE_TEXT_MAX, type Category } from './constants';
import { createGlobMatcher } from './glob';

/** Jaccard similarity of the normalised title words at or above which a rule's title matches. */
export const RULE_TITLE_SIMILARITY = 0.6;

/** A rule as the review pipeline receives it (`ReviewInput.rules`): enabled rules only. */
export type LearnedRule = {
  id: string;
  text: string;
  category: Category | null;
  pathGlob: string | null;
  titleKey: string | null;
};

/** The matcher fields of a rule. `enabled` absent = enabled. Null fields match anything. */
export type RuleMatcher = {
  enabled?: boolean;
  category: string | null;
  pathGlob: string | null;
  titleKey: string | null;
};

/** Lowercase, punctuation and numbers removed, spaces collapsed: "Off-by-one drops page 2" → "off by one drops page". */
export function normaliseTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The folder of a file + `/**` as people read it (`src/app/[id]/page.tsx` → `src/app/[id]/**`). */
function ruleFolder(file: string): string {
  const path = file.replace(/^\.\//, '');
  const slash = path.lastIndexOf('/');
  return slash === -1 ? path : `${path.slice(0, slash)}/**`;
}

/**
 * The folder of a file + `/**` as a glob (`src/lib/money.ts` → `src/lib/**`);
 * a root file stays itself. Characters the glob syntax reads (`[ ] { } * ?`)
 * and spaces in the names become `?` (any one character), so folders such as
 * `[id]`, `[...slug]` or `{a,b}` match themselves and the glob stays valid.
 */
export function rulePathGlob(file: string): string {
  const path = file.replace(/^\.\//, '');
  const slash = path.lastIndexOf('/');
  const literal = (part: string) => part.replace(/[[\]{}*?\s]/g, '?');
  return slash === -1 ? literal(path) : `${literal(path.slice(0, slash))}/**`;
}

function categoryLabel(category: string): string {
  return (CATEGORIES as readonly string[]).includes(category)
    ? CATEGORY_LABELS[category as Category]
    : category;
}

/** The matcher fields and text of a rule learned from a finding voted Wrong or resolved. */
export function ruleFromFinding(finding: {
  title: string;
  category: Category;
  file: string;
  note?: string | null;
}): { text: string; category: Category; pathGlob: string; titleKey: string } {
  const pathGlob = rulePathGlob(finding.file);
  const base = `Do not report "${finding.title.trim()}" (${categoryLabel(finding.category)}) in ${ruleFolder(finding.file)}.`;
  const note = finding.note?.trim().replace(/\s+/g, ' ') ?? '';
  let text = base;
  if (note) {
    const prefix = `${base} The team said: "`;
    const room = RULE_TEXT_MAX - prefix.length - 1;
    const quoted = note.length > room ? `${note.slice(0, Math.max(0, room - 1)).trimEnd()}…` : note;
    text = room > 1 ? `${prefix}${quoted}"` : base;
  }
  return {
    text: text.slice(0, RULE_TEXT_MAX),
    category: finding.category,
    pathGlob,
    titleKey: normaliseTitle(finding.title),
  };
}

/** Jaccard similarity of the word sets of two normalised titles (0–1; two empty titles = 0). */
export function titleSimilarity(a: string, b: string): number {
  const left = new Set(a.split(' ').filter(Boolean));
  const right = new Set(b.split(' ').filter(Boolean));
  if (left.size === 0 && right.size === 0) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / (left.size + right.size - shared);
}

const matchers = new Map<string, (path: string) => boolean>();

function globMatches(glob: string, path: string): boolean {
  let match = matchers.get(glob);
  if (!match) {
    if (matchers.size >= 500) matchers.clear();
    match = createGlobMatcher([glob]);
    matchers.set(glob, match);
  }
  return match(path);
}

/**
 * True when an enabled rule covers a finding: same category (when set), the
 * file matches the path glob (when set), and the titles are similar (Jaccard ≥
 * {@link RULE_TITLE_SIMILARITY}, when the rule has a title key).
 */
export function ruleMatches(
  rule: RuleMatcher,
  finding: { title: string; category: string; file: string },
): boolean {
  if (rule.enabled === false) return false;
  if (rule.category !== null && rule.category !== finding.category) return false;
  if (rule.pathGlob !== null && !globMatches(rule.pathGlob, finding.file.replace(/^\.\//, ''))) return false;
  if (
    rule.titleKey !== null &&
    titleSimilarity(normaliseTitle(finding.title), rule.titleKey) < RULE_TITLE_SIMILARITY
  )
    return false;
  return true;
}
