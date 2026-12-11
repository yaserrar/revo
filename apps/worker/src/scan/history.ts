/**
 * Commit history of a scan (spec 4.3): the `git log` command and its pure
 * parser. Boundary commits of a shallow clone (listed in `.git/shallow`) have
 * no parents, so git reports every file of the tree as added by them: they are
 * dropped entirely (no commit, no lines, no author).
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Commits read at most; `truncated` when reached. */
export const MAX_HISTORY_COMMITS = 10_000;

const RECORD = '\x1e';
const FIELD = '\x1f';

/** `git log` arguments (after the safe `-c` config) for the history since `since`. */
export function historyArgs(since: Date): string[] {
  return [
    'log',
    `--since=${since.toISOString()}`,
    '--no-merges',
    '--no-renames',
    '--numstat',
    `--max-count=${MAX_HISTORY_COMMITS}`,
    '--format=%x1e%H%x1f%aN%x1f%aE%x1f%aI',
  ];
}

export type CommitFile = { path: string; added: number; deleted: number };
export type Commit = { hash: string; name: string; email: string; date: Date; files: CommitFile[] };
export type History = {
  commits: Commit[];
  /** The commit cap was reached (counted before dropping boundary commits). */
  truncated: boolean;
};

const ESCAPES: Record<string, string> = {
  n: '\n',
  t: '\t',
  '"': '"',
  '\\': '\\',
  a: '\x07',
  b: '\b',
  f: '\f',
  r: '\r',
  v: '\v',
};

/** git's C-style quoted path (`"a\tb.ts"`, octal UTF-8 bytes) back to the path; unquoted paths as is. */
export function unquoteGitPath(raw: string): string {
  if (!(raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2)) return raw;
  const body = raw.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch !== '\\') {
      bytes.push(...Buffer.from(ch, 'utf8'));
      continue;
    }
    const next = body[i + 1] ?? '';
    if (/[0-7]/.test(next)) {
      const octal = body.slice(i + 1, i + 4);
      bytes.push(parseInt(octal, 8));
      i += 3;
    } else {
      bytes.push(...Buffer.from(ESCAPES[next] ?? next, 'utf8'));
      i += 1;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/** Hashes listed in `.git/shallow` (empty for a full clone). */
export async function readShallowHashes(dir: string): Promise<Set<string>> {
  try {
    const text = await readFile(join(dir, '.git', 'shallow'), 'utf8');
    return new Set(
      text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
}

/** Parses `git log` printed with `historyArgs`, without the shallow boundary commits. */
export function parseHistory(log: string, shallowHashes: ReadonlySet<string> = new Set()): History {
  const commits: Commit[] = [];
  let read = 0;
  for (const record of log.split(RECORD)) {
    if (!record.trim()) continue;
    read += 1;
    const [header = '', ...rest] = record.split('\n');
    const [hash = '', name = '', email = '', iso = ''] = header.split(FIELD);
    const date = new Date(iso);
    if (!hash || Number.isNaN(date.getTime())) continue;
    if (shallowHashes.has(hash)) continue;
    const files: CommitFile[] = [];
    for (const line of rest) {
      if (!line) continue;
      const [added = '', deleted = '', ...pathParts] = line.split('\t');
      const path = unquoteGitPath(pathParts.join('\t'));
      if (!path) continue;
      // Binary files print "-" for both counts.
      files.push({ path, added: Number(added) || 0, deleted: Number(deleted) || 0 });
    }
    commits.push({ hash, name: name.trim(), email: email.trim().toLowerCase(), date, files });
  }
  return { commits, truncated: read >= MAX_HISTORY_COMMITS };
}

export type FileHistory = {
  path: string;
  commits: number;
  /** Lines added + deleted. */
  lines: number;
  /** Author keys (lowercased emails). */
  authors: Set<string>;
  lastChanged: Date;
};

/** Per path: commits, lines, authors and the newest change. */
export function fileHistories(commits: readonly Commit[]): Map<string, FileHistory> {
  const byPath = new Map<string, FileHistory>();
  for (const commit of commits) {
    for (const file of commit.files) {
      const h = byPath.get(file.path) ?? {
        path: file.path,
        commits: 0,
        lines: 0,
        authors: new Set<string>(),
        lastChanged: commit.date,
      };
      h.commits += 1;
      h.lines += file.added + file.deleted;
      h.authors.add(commit.email || commit.name.toLowerCase());
      if (commit.date > h.lastChanged) h.lastChanged = commit.date;
      byPath.set(file.path, h);
    }
  }
  return byPath;
}
