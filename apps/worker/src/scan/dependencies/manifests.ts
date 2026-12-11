/**
 * Direct dependencies from manifests (spec 4.8): `package.json` at the root and
 * up to 20 more at depth ≤ 3 (never under node_modules), `requirements.txt` at
 * depth ≤ 2 (`name==version` pins only). Parsers are pure; the walk only reads
 * directory entries and skips symlinks.
 */
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { DependencyEcosystem } from '@revo/shared';

export const MAX_EXTRA_PACKAGE_JSONS = 20;
const PACKAGE_JSON_DEPTH = 3;
const REQUIREMENTS_DEPTH = 2;
/** Directory entries looked at, at most (a huge tree stops the walk, not the scan). */
const MAX_ENTRIES = 50_000;
const SKIPPED_DIRS = new Set(['node_modules', '.git']);

export type DeclaredDependency = { name: string; declared: string; dev: boolean };
export type Manifest = {
  /** Relative to the repo root, `/`-separated. */
  path: string;
  ecosystem: DependencyEcosystem;
  dependencies: DeclaredDependency[];
};

/** Paths of the manifests to read, root first, then by path. */
export async function findManifests(
  dir: string,
): Promise<{ packageJsons: string[]; requirements: string[] }> {
  const packageJsons: string[] = [];
  const requirements: string[] = [];
  let seen = 0;
  // Breadth first, so shallow manifests win the limit.
  let level: string[] = [''];
  for (let depth = 0; depth <= PACKAGE_JSON_DEPTH && level.length > 0; depth++) {
    const nextLevel: string[] = [];
    for (const rel of level) {
      let entries;
      try {
        entries = await readdir(join(dir, rel), { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (++seen > MAX_ENTRIES) break;
        const path = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory() && !SKIPPED_DIRS.has(entry.name)) nextLevel.push(path);
        else if (entry.isFile() && entry.name === 'package.json') packageJsons.push(path);
        else if (entry.isFile() && entry.name === 'requirements.txt' && depth <= REQUIREMENTS_DEPTH)
          requirements.push(path);
      }
    }
    level = nextLevel;
  }
  const root = packageJsons.filter((p) => p === 'package.json');
  const extra = packageJsons.filter((p) => p !== 'package.json').slice(0, MAX_EXTRA_PACKAGE_JSONS);
  return { packageJsons: [...root, ...extra], requirements };
}

/**
 * A version range or dist-tag from the npm registry. Workspace, file, link,
 * git, URL and alias specs name no registry package (and private names must not
 * leave the server).
 */
export function isRegistrySpec(spec: string): boolean {
  const s = spec.trim();
  if (!s) return false;
  if (
    /^(?:workspace|file|link|portal|git(?:\+[a-z]+)?|github|gitlab|bitbucket|https?|npm|patch|exec):/i.test(s)
  )
    return false;
  return !s.includes('/');
}

/** `dependencies` and `devDependencies` of a package.json (a name in both counts once, as a runtime dependency). */
export function parsePackageJson(text: string): DeclaredDependency[] | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  if (!json || typeof json !== 'object') return null;
  const read = (key: string): [string, string][] => {
    const block = (json as Record<string, unknown>)[key];
    if (!block || typeof block !== 'object') return [];
    return Object.entries(block as Record<string, unknown>).filter(
      (e): e is [string, string] => typeof e[1] === 'string',
    );
  };
  const out = new Map<string, DeclaredDependency>();
  for (const [name, declared] of read('dependencies'))
    if (isRegistrySpec(declared)) out.set(name, { name, declared, dev: false });
  for (const [name, declared] of read('devDependencies'))
    if (!out.has(name) && isRegistrySpec(declared)) out.set(name, { name, declared, dev: true });
  return [...out.values()];
}

const PIN = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*==\s*([^\s;,#*]+)\s*(?:[;#].*)?$/;

/** `name==version` lines of a requirements.txt (other lines, options and comments are skipped). */
export function parseRequirements(text: string): DeclaredDependency[] {
  const out = new Map<string, DeclaredDependency>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('-')) continue;
    const match = PIN.exec(line);
    if (!match || line.includes('===')) continue;
    const name = match[1]!;
    if (!out.has(name.toLowerCase()))
      out.set(name.toLowerCase(), { name, declared: `==${match[2]}`, dev: false });
  }
  return [...out.values()];
}
