/**
 * Ownership (spec 4.4): who knows each folder, from the same history as the
 * hotspots. Folder risk only: no per-person totals. Pure.
 */
import { createHash } from 'node:crypto';
import { isBotLogin, type FolderOwner, type OwnershipFolder, type ScanPerson } from '@revo/shared';
import type { Commit } from './history';

/** `12345+maya-chen@users.noreply.github.com` or `maya-chen@users.noreply.github.com`. */
const NOREPLY_EMAIL = /^(\d+\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/i;

/** An author knows a folder with this share of its changed lines… */
const KNOWN_SHARE = 0.2;
/** …or this many commits in it. */
const KNOWN_COMMITS = 3;
const MAX_OWNERS = 5;
const MAX_DEPTH = 3;
/** Files at the repo root count under this folder. */
export const ROOT_FOLDER = '/';

/**
 * The stored key of a person: an opaque digest of the email they were first
 * seen with, so commit emails never leave the worker (the dashboard keys
 * avatars by it; spec 4.4 shows names and logins only).
 */
export function personKey(identity: string): string {
  return `p${createHash('sha256').update(`revo-person:${identity}`).digest('hex').slice(0, 16)}`;
}

/** Bots: `[bot]` names and emails, known bot logins, and GitHub's own web-flow address. */
export function isBotAuthor(name: string, email: string): boolean {
  const lowerEmail = email.toLowerCase();
  return (
    lowerEmail === 'noreply@github.com' ||
    lowerEmail.includes('[bot]') ||
    isBotLogin(name.trim()) ||
    (NOREPLY_EMAIL.test(lowerEmail) && isBotLogin(NOREPLY_EMAIL.exec(lowerEmail)![2]!))
  );
}

/** The GitHub login behind a commit author: noreply email, else a PR author of the repo with the same name. */
export function loginOf(
  name: string,
  email: string,
  knownLogins: ReadonlyMap<string, string>,
): string | null {
  const noreply = NOREPLY_EMAIL.exec(email.trim());
  if (noreply) return noreply[2]!;
  return knownLogins.get(name.trim().toLowerCase()) ?? null;
}

/** Folders a file counts in: its first 1, 2 and 3 directories, or `/` for a root file. */
export function foldersOf(path: string): { path: string; depth: number }[] {
  const dirs = path.split('/').slice(0, -1);
  if (dirs.length === 0) return [{ path: ROOT_FOLDER, depth: 1 }];
  const out: { path: string; depth: number }[] = [];
  for (let depth = 1; depth <= Math.min(MAX_DEPTH, dirs.length); depth++)
    out.push({ path: dirs.slice(0, depth).join('/'), depth });
  return out;
}

type FolderStats = {
  depth: number;
  files: Set<string>;
  commits: Set<string>;
  lines: number;
  lastTouched: Date;
  authors: Map<string, { lines: number; commits: Set<string> }>;
};

export type OwnershipResult = { folders: OwnershipFolder[]; people: ScanPerson[] };

/**
 * Folders at depths 1–3 over the human commits that touched `paths` (the
 * considered source files), in risk order: fewest people who know it first
 * (a folder nobody clearly knows, with many small contributors, comes last),
 * then most changed lines.
 */
export function buildOwnership(
  commits: readonly Commit[],
  paths: ReadonlySet<string>,
  prAuthorLogins: readonly string[],
): OwnershipResult {
  const knownLogins = new Map(prAuthorLogins.filter((l) => !isBotLogin(l)).map((l) => [l.toLowerCase(), l]));
  const people = new Map<string, ScanPerson>();
  /** One person per login across emails; otherwise per lowercased email. */
  const keyByLogin = new Map<string, string>();
  const folders = new Map<string, FolderStats>();

  // Commits arrive newest first: the first name seen for a person is the current one.
  for (const commit of commits) {
    if (isBotAuthor(commit.name, commit.email)) continue;
    const files = commit.files.filter((f) => paths.has(f.path));
    if (files.length === 0) continue;
    const login = loginOf(commit.name, commit.email, knownLogins);
    const email = commit.email || commit.name.toLowerCase();
    const key = login ? (keyByLogin.get(login.toLowerCase()) ?? email) : email;
    if (login) keyByLogin.set(login.toLowerCase(), key);
    if (!people.has(key))
      people.set(key, { key: personKey(key), login, name: commit.name || login || email });

    for (const file of files) {
      for (const folder of foldersOf(file.path)) {
        const stats = folders.get(folder.path) ?? {
          depth: folder.depth,
          files: new Set<string>(),
          commits: new Set<string>(),
          lines: 0,
          lastTouched: commit.date,
          authors: new Map(),
        };
        stats.files.add(file.path);
        stats.commits.add(commit.hash);
        stats.lines += file.added + file.deleted;
        if (commit.date > stats.lastTouched) stats.lastTouched = commit.date;
        const author = stats.authors.get(key) ?? { lines: 0, commits: new Set<string>() };
        author.lines += file.added + file.deleted;
        author.commits.add(commit.hash);
        stats.authors.set(key, author);
        folders.set(folder.path, stats);
      }
    }
  }

  const result: OwnershipFolder[] = [...folders.entries()].map(([path, stats]) => {
    const totalLines = [...stats.authors.values()].reduce((s, a) => s + a.lines, 0);
    const shares = [...stats.authors.entries()].map(([key, a]) => ({
      key,
      commits: a.commits.size,
      share: totalLines > 0 ? a.lines / totalLines : a.commits.size / stats.commits.size,
    }));
    shares.sort(
      (a, b) =>
        b.share - a.share ||
        b.commits - a.commits ||
        people.get(a.key)!.name.localeCompare(people.get(b.key)!.name),
    );
    const owners: FolderOwner[] = shares.slice(0, MAX_OWNERS).map((s) => ({
      ...people.get(s.key)!,
      share: Math.round(s.share * 100) / 100,
    }));
    return {
      path,
      depth: stats.depth,
      files: stats.files.size,
      commits: stats.commits.size,
      lines: stats.lines,
      knownBy: shares.filter((s) => s.share >= KNOWN_SHARE || s.commits >= KNOWN_COMMITS).length,
      owners,
      lastTouched: stats.lastTouched.toISOString(),
    };
  });
  const riskRank = (knownBy: number) => (knownBy === 0 ? Number.MAX_SAFE_INTEGER : knownBy);
  result.sort(
    (a, b) => riskRank(a.knownBy) - riskRank(b.knownBy) || b.lines - a.lines || a.path.localeCompare(b.path),
  );

  return { folders: result, people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}
