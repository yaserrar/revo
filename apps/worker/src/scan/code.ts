/**
 * Code scan of a cloned repo (spec 4.3, 4.4): the 90-day history, the source
 * files changed in it that still exist at HEAD, their complexity, the hotspot
 * ranking and folder ownership.
 */
import { join } from 'node:path';
import { createIgnoreMatcher, looksBinary, looksGenerated, looksMinified } from '@revo/review';
import { CodeScanDataSchema, HOTSPOT_WINDOW_DAYS, languageForPath, type CodeScanData } from '@revo/shared';
import { complexityOf } from './complexity';
import { MAX_SOURCE_BYTES, readRepoText, repoRoot } from './files';
import { GIT_COMMAND_TIMEOUT_MS, gitEnv, runGit, safeGitArgs, type GitRunner } from './git';
import { fileHistories, historyArgs, parseHistory, readShallowHashes } from './history';
import { rankHotspots, type ScannedFile } from './hotspots';
import { buildOwnership } from './ownership';

/** Source files read at most (the most changed first). */
export const MAX_SCANNED_FILES = 20_000;
const DAY_MS = 86_400_000;

export type CodeScanInput = {
  dir: string;
  headSha: string;
  defaultBranch: string;
  now: Date;
  /** The repo's own ignore globs (settings), on top of the built-in ones. */
  ignoreGlobs: readonly string[];
  /** PR author logins of the repo, to map commit author names to GitHub logins. */
  prAuthorLogins: readonly string[];
  signal?: AbortSignal;
  git?: GitRunner;
};

/** Start of the history a scan reads: 90 days before `now`. */
export function historySince(now: Date): Date {
  return new Date(now.getTime() - HOTSPOT_WINDOW_DAYS * DAY_MS);
}

/** Considered: a language Revo recognises, not ignored, not binary, generated or minified. */
async function readSourceFile(
  root: string,
  path: string,
  isIgnored: (path: string) => boolean,
): Promise<string | null> {
  if (languageForPath(path) === 'text' || isIgnored(path)) return null;
  const content = await readRepoText(root, path, MAX_SOURCE_BYTES);
  if (content === null) return null;
  const file = { path, status: 'modified' as const, additions: 0, deletions: 0, newContent: content };
  return looksBinary(file) || looksGenerated(file) || looksMinified(file) ? null : content;
}

export async function scanCode(input: CodeScanInput): Promise<CodeScanData> {
  const git = input.git ?? runGit;
  const since = historySince(input.now);
  const { stdout } = await git(safeGitArgs(historyArgs(since)), {
    cwd: input.dir,
    // This clone's repository only: git never looks for one in the folders above.
    env: { ...gitEnv(), GIT_DIR: join(input.dir, '.git') },
    timeoutMs: GIT_COMMAND_TIMEOUT_MS,
    signal: input.signal,
  });
  const history = parseHistory(stdout, await readShallowHashes(input.dir));
  const histories = [...fileHistories(history.commits).values()].sort(
    (a, b) => b.commits - a.commits || b.lines - a.lines || a.path.localeCompare(b.path),
  );

  const root = await repoRoot(input.dir);
  const isIgnored = createIgnoreMatcher(input.ignoreGlobs);
  const scanned: ScannedFile[] = [];
  for (const h of histories) {
    if (scanned.length >= MAX_SCANNED_FILES) break;
    const content = await readSourceFile(root, h.path, isIgnored);
    if (content === null) continue;
    scanned.push({
      path: h.path,
      commits: h.commits,
      lines: h.lines,
      authors: h.authors.size,
      lastChanged: h.lastChanged,
      complexity: complexityOf(content),
    });
  }

  const hotspots = rankHotspots(scanned);
  const ownership = buildOwnership(
    history.commits,
    new Set(scanned.map((f) => f.path)),
    input.prAuthorLogins,
  );
  return CodeScanDataSchema.parse({
    version: 1,
    headSha: input.headSha,
    defaultBranch: input.defaultBranch,
    since: since.toISOString(),
    commits: history.commits.length,
    truncated: history.truncated,
    thresholds: hotspots.thresholds,
    files: hotspots.files,
    folders: ownership.folders,
    people: ownership.people,
  });
}
