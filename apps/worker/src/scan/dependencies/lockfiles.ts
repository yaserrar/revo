/**
 * Installed versions from lockfiles (spec 4.8): package-lock.json v1/v2/v3
 * (and npm-shrinkwrap.json), pnpm-lock.yaml (importers, lockfile v5 to v9) and
 * yarn.lock (v1 text blocks and berry `resolution:`). Pure parsers.
 */
import { parse as parseYaml } from 'yaml';

export const LOCKFILE_NAMES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
] as const;
export type LockfileName = (typeof LOCKFILE_NAMES)[number];

export type Lockfile = {
  /**
   * The installed version of a direct dependency of the package at `importer`
   * (its folder relative to the lockfile's folder, `''` for the same folder),
   * or null when the lockfile does not have it.
   */
  versionOf(importer: string, name: string, declared: string): string | null;
};

/** `4.17.21`, `19.2.8(react@19.2.8)`, `1.0.0_peer@2` → the version; links and paths → null. */
export function cleanVersion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const version = raw.split('(')[0]!.split('_')[0]!.trim();
  return /^\d+\.\d+/.test(version) ? version : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** package-lock.json / npm-shrinkwrap.json. Throws on invalid JSON. */
export function parsePackageLock(text: string): Lockfile {
  const lock = asRecord(JSON.parse(text)) ?? {};
  const packages = asRecord(lock.packages);
  const v1 = asRecord(lock.dependencies);
  return {
    versionOf(importer, name) {
      if (packages) {
        const nested = importer ? asRecord(packages[`${importer}/node_modules/${name}`]) : null;
        const hoisted = asRecord(packages[`node_modules/${name}`]);
        return cleanVersion((nested ?? hoisted)?.version);
      }
      // v1 lists the root project's tree only.
      return importer ? null : cleanVersion(asRecord(v1?.[name])?.version);
    },
  };
}

/** pnpm-lock.yaml. Throws on invalid YAML. */
export function parsePnpmLock(text: string): Lockfile {
  const lock = asRecord(parseYaml(text)) ?? {};
  const importers = asRecord(lock.importers);
  const entry = (block: unknown, name: string): unknown => {
    const value = asRecord(block)?.[name];
    // v6+: { specifier, version }; v5: the version string.
    return asRecord(value)?.version ?? value;
  };
  return {
    versionOf(importer, name) {
      // A single-project lockfile (v5) keeps its dependencies at the top level.
      const project = importers ? asRecord(importers[importer || '.']) : importer ? null : lock;
      if (!project) return null;
      for (const key of ['dependencies', 'devDependencies', 'optionalDependencies']) {
        const version = cleanVersion(entry(project[key], name));
        if (version) return version;
      }
      return null;
    },
  };
}

/** The package name of a yarn descriptor (`@scope/name@npm:^1.0.0` → `@scope/name`). */
function descriptorName(descriptor: string): { name: string; range: string } | null {
  const at = descriptor.indexOf('@', descriptor.startsWith('@') ? 1 : 0);
  if (at <= 0) return null;
  return { name: descriptor.slice(0, at), range: descriptor.slice(at + 1) };
}

/** yarn.lock, v1 or berry. */
export function parseYarnLock(text: string): Lockfile {
  const byDescriptor = new Map<string, string>();
  const byName = new Map<string, Set<string>>();
  let descriptors: string[] = [];
  let version: string | null = null;
  let resolution: string | null = null;

  const flush = () => {
    const found = resolution ?? version;
    if (found)
      for (const d of descriptors) {
        byDescriptor.set(d, found);
        const parsed = descriptorName(d);
        if (parsed) byName.set(parsed.name, (byName.get(parsed.name) ?? new Set()).add(found));
      }
    descriptors = [];
    version = null;
    resolution = null;
  };

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      flush();
      if (!line.endsWith(':') || line.startsWith('__metadata')) continue;
      descriptors = line
        .slice(0, -1)
        .split(',')
        .map((d) => d.trim().replace(/^"|"$/g, ''))
        .filter(Boolean);
      continue;
    }
    if (!/^ {2}\S/.test(line)) continue;
    const field = /^ {2}(version|resolution):?\s+"?([^"]+)"?\s*$/.exec(line);
    if (!field) continue;
    if (field[1] === 'version') version = cleanVersion(field[2]);
    else {
      // berry: resolution "lodash@npm:4.17.21"
      const range = descriptorName(field[2]!)?.range ?? '';
      resolution = cleanVersion(range.replace(/^npm:/, ''));
    }
  }
  flush();

  return {
    versionOf(_importer, name, declared) {
      const exact =
        byDescriptor.get(`${name}@${declared}`) ?? byDescriptor.get(`${name}@npm:${declared}`) ?? null;
      if (exact) return exact;
      const versions = byName.get(name);
      return versions && versions.size === 1 ? [...versions][0]! : null;
    },
  };
}

/** The parser for a lockfile name. */
export function parseLockfile(name: LockfileName, text: string): Lockfile {
  if (name === 'pnpm-lock.yaml') return parsePnpmLock(text);
  if (name === 'yarn.lock') return parseYarnLock(text);
  return parsePackageLock(text);
}
