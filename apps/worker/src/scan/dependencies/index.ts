/**
 * Dependency health of a cloned repo (spec 4.8): direct dependencies of the
 * manifests, installed versions from the nearest lockfile, OSV advisories for
 * pinned versions and the latest version of each package.
 */
import { posix } from 'node:path';
import {
  ADVISORY_SEVERITIES,
  DependencyScanDataSchema,
  type DependencyPackage,
  type DependencyScanData,
  type Vulnerability,
} from '@revo/shared';
import { readRepoText, repoRoot } from '../files';
import { LOCKFILE_NAMES, parseLockfile, type Lockfile } from './lockfiles';
import { findManifests, parsePackageJson, parseRequirements, type Manifest } from './manifests';
import { lookupVulnerabilities, packageKey, vulnerabilityKey, type HttpDeps } from './osv';
import { lookupLatest, type RegistryUrls } from './registry';
import { outdatedLevel } from './semver';

const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_LOCKFILE_BYTES = 64 * 1024 * 1024;

export type DependencyScanInput = {
  dir: string;
  headSha: string;
  defaultBranch: string;
  now: Date;
  urls: RegistryUrls & { osvApiUrl: string };
} & HttpDeps;

/** The lockfile that covers a manifest folder: the nearest one at or above it. */
async function lockfileFor(
  root: string,
  manifestDir: string,
  cache: Map<string, { lock: Lockfile | null; dir: string } | null>,
  errors: string[],
): Promise<{ lock: Lockfile | null; dir: string } | null> {
  for (let dir = manifestDir; ; dir = posix.dirname(dir)) {
    const key = dir === '.' ? '' : dir;
    if (!cache.has(key)) {
      let found: { lock: Lockfile | null; dir: string } | null = null;
      for (const name of LOCKFILE_NAMES) {
        const path = key ? `${key}/${name}` : name;
        const text = await readRepoText(root, path, MAX_LOCKFILE_BYTES);
        if (text === null) continue;
        try {
          found = { lock: parseLockfile(name, text), dir: key };
        } catch {
          errors.push(`${path} could not be read, so its versions are unknown`);
          found = { lock: null, dir: key };
        }
        break;
      }
      cache.set(key, found);
    }
    const hit = cache.get(key);
    if (hit) return hit;
    if (dir === '.' || dir === '') return null;
  }
}

const SEVERITY_RANK = Object.fromEntries(ADVISORY_SEVERITIES.map((s, i) => [s, i])) as Record<
  Vulnerability['severity'],
  number
>;

/** Worst advisory first; packages without one last. */
function worstSeverity(p: DependencyPackage): number {
  return p.vulnerabilities.length === 0
    ? ADVISORY_SEVERITIES.length
    : Math.min(...p.vulnerabilities.map((v) => SEVERITY_RANK[v.severity]));
}

export async function scanDependencies(input: DependencyScanInput): Promise<DependencyScanData> {
  const root = await repoRoot(input.dir);
  const errors: string[] = [];
  const found = await findManifests(root);
  const manifests: Manifest[] = [];
  for (const path of found.packageJsons) {
    const text = await readRepoText(root, path, MAX_MANIFEST_BYTES);
    const dependencies = text === null ? null : parsePackageJson(text);
    if (dependencies === null) errors.push(`${path} could not be read`);
    else manifests.push({ path, ecosystem: 'npm', dependencies });
  }
  for (const path of found.requirements) {
    const text = await readRepoText(root, path, MAX_MANIFEST_BYTES);
    if (text === null) errors.push(`${path} could not be read`);
    else manifests.push({ path, ecosystem: 'PyPI', dependencies: parseRequirements(text) });
  }

  const locks = new Map<string, { lock: Lockfile | null; dir: string } | null>();
  const packages: Omit<DependencyPackage, 'latest' | 'outdated' | 'vulnerabilities'>[] = [];
  for (const manifest of manifests) {
    const manifestDir = posix.dirname(manifest.path);
    const covering =
      manifest.ecosystem === 'npm' ? await lockfileFor(root, manifestDir, locks, errors) : null;
    const importer = covering ? posix.relative(covering.dir || '.', manifestDir) : '';
    for (const dep of manifest.dependencies) {
      const installed =
        manifest.ecosystem === 'PyPI'
          ? dep.declared.slice(2)
          : (covering?.lock?.versionOf(importer, dep.name, dep.declared) ?? null);
      packages.push({ ...dep, ecosystem: manifest.ecosystem, manifest: manifest.path, installed });
    }
  }

  const http: HttpDeps = { http: input.http, signal: input.signal };
  const vulnerabilities = await lookupVulnerabilities(
    packages.flatMap((p) =>
      p.installed ? [{ name: p.name, ecosystem: p.ecosystem, version: p.installed }] : [],
    ),
    input.urls.osvApiUrl,
    http,
    errors,
  );
  const latest = await lookupLatest(packages, input.urls, http, errors);

  const result: DependencyPackage[] = packages.map((p) => {
    const newest = latest.get(packageKey(p)) ?? null;
    return {
      ...p,
      latest: newest,
      outdated: outdatedLevel(p.installed, newest),
      vulnerabilities: p.installed
        ? (vulnerabilities.get(
            vulnerabilityKey({ name: p.name, ecosystem: p.ecosystem, version: p.installed }),
          ) ?? [])
        : [],
    };
  });
  result.sort(
    (a, b) =>
      worstSeverity(a) - worstSeverity(b) ||
      a.name.localeCompare(b.name) ||
      a.manifest.localeCompare(b.manifest),
  );

  return DependencyScanDataSchema.parse({
    version: 1,
    headSha: input.headSha,
    defaultBranch: input.defaultBranch,
    checkedAt: input.now.toISOString(),
    manifests: manifests.map((m) => m.path),
    packages: result,
    errors,
  });
}
