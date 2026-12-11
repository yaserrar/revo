/**
 * Latest versions (spec 4.8): npm `GET <registry>/<name>/latest` and PyPI
 * `GET <pypi>/pypi/<name>/json`, 5 at a time, 10 s each, at most 300 packages.
 * Failures become lines in `errors`; the scan still succeeds.
 */
import type { DependencyEcosystem } from '@revo/shared';
import { packageKey, requestSignal, type HttpDeps } from './osv';
import { mapWithConcurrency } from './pool';

export const MAX_LATEST_LOOKUPS = 300;
const CONCURRENCY = 5;

export type RegistryUrls = { npmRegistryUrl: string; pypiUrl: string };
type PackageRef = { name: string; ecosystem: DependencyEcosystem };

const REGISTRY_NAMES: Record<DependencyEcosystem, string> = { npm: 'npm registry', PyPI: 'PyPI' };

/** npm encodes the scope's slash: `@scope/name` → `@scope%2Fname`. */
export function npmLatestUrl(base: string, name: string): string {
  return `${base}/${name.startsWith('@') ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name)}/latest`;
}

export function pypiJsonUrl(base: string, name: string): string {
  return `${base}/pypi/${encodeURIComponent(name)}/json`;
}

const plural = (n: number) => `${n} ${n === 1 ? 'package' : 'packages'}`;

/** Latest version per `ecosystem:name` (null when unknown or not asked). */
export async function lookupLatest(
  packages: readonly PackageRef[],
  urls: RegistryUrls,
  deps: HttpDeps,
  errors: string[],
): Promise<Map<string, string | null>> {
  const unique = [...new Map(packages.map((p) => [packageKey(p), p])).values()];
  const asked = unique.slice(0, MAX_LATEST_LOOKUPS);
  if (unique.length > asked.length)
    errors.push(
      `Latest versions were not checked for ${plural(unique.length - asked.length)} (limit ${MAX_LATEST_LOOKUPS})`,
    );

  const unanswered: Record<DependencyEcosystem, number> = { npm: 0, PyPI: 0 };
  const unknown: Record<DependencyEcosystem, number> = { npm: 0, PyPI: 0 };
  const out = new Map<string, string | null>();
  await mapWithConcurrency(asked, CONCURRENCY, async (pkg) => {
    const url =
      pkg.ecosystem === 'npm'
        ? npmLatestUrl(urls.npmRegistryUrl, pkg.name)
        : pypiJsonUrl(urls.pypiUrl, pkg.name);
    try {
      const res = await deps.http(url, {
        headers: { accept: 'application/json' },
        signal: requestSignal(deps.signal),
      });
      if (res.status === 404) {
        unknown[pkg.ecosystem] += 1;
        out.set(packageKey(pkg), null);
        return;
      }
      if (!res.ok) throw new Error(`registry answered ${res.status}`);
      const body = (await res.json()) as { version?: unknown; info?: { version?: unknown } };
      const version = pkg.ecosystem === 'npm' ? body.version : body.info?.version;
      out.set(packageKey(pkg), typeof version === 'string' ? version : null);
    } catch {
      unanswered[pkg.ecosystem] += 1;
      out.set(packageKey(pkg), null);
    }
  });
  for (const ecosystem of ['npm', 'PyPI'] as const) {
    if (unanswered[ecosystem] > 0)
      errors.push(`${REGISTRY_NAMES[ecosystem]} did not answer for ${plural(unanswered[ecosystem])}`);
    if (unknown[ecosystem] > 0)
      errors.push(`${REGISTRY_NAMES[ecosystem]} does not list ${plural(unknown[ecosystem])}`);
  }
  return out;
}
