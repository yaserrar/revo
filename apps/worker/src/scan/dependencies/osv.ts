/**
 * Known vulnerabilities from OSV.dev (spec 4.8): one `querybatch` call per
 * 1,000 packages, then the details of each distinct advisory (at most 50, 5 at
 * a time). Only package names and versions leave the server. Failures become
 * lines in `errors`; the scan still succeeds.
 */
import type { AdvisorySeverity, DependencyEcosystem, Vulnerability } from '@revo/shared';
import { mapWithConcurrency } from './pool';

const BATCH_SIZE = 1000;
export const MAX_ADVISORIES = 50;
const CONCURRENCY = 5;
const TIMEOUT_MS = 10_000;

export type PackageQuery = { name: string; ecosystem: DependencyEcosystem; version: string };

export const packageKey = (p: { name: string; ecosystem: DependencyEcosystem }) => `${p.ecosystem}:${p.name}`;
/** Key of one package version in the result map. */
export const vulnerabilityKey = (p: PackageQuery) => `${packageKey(p)}@${p.version}`;

const SEVERITIES: Record<string, AdvisorySeverity> = {
  CRITICAL: 'critical',
  HIGH: 'high',
  MODERATE: 'moderate',
  MEDIUM: 'moderate',
  LOW: 'low',
};

type OsvVuln = {
  id?: unknown;
  summary?: unknown;
  details?: unknown;
  aliases?: unknown;
  database_specific?: { severity?: unknown };
  affected?: {
    package?: { name?: unknown; ecosystem?: unknown };
    ranges?: { events?: Record<string, unknown>[] }[];
  }[];
};

export type HttpDeps = { http: typeof fetch; signal?: AbortSignal };

/** A request with the per-call timeout, tied to the scan's own signal. */
export function requestSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** The advisory as stored for one package (its own first fixed version). */
export function toVulnerability(vuln: OsvVuln, pkg: { name: string; ecosystem: string }): Vulnerability {
  const id = String(vuln.id);
  const summary =
    typeof vuln.summary === 'string' && vuln.summary.trim()
      ? vuln.summary.trim()
      : typeof vuln.details === 'string'
        ? (vuln.details.trim().split('\n')[0] ?? '').slice(0, 200)
        : '';
  const rawSeverity = vuln.database_specific?.severity;
  let fixed: string | null = null;
  for (const affected of vuln.affected ?? []) {
    if (affected.package?.name !== pkg.name || affected.package?.ecosystem !== pkg.ecosystem) continue;
    for (const range of affected.ranges ?? [])
      for (const event of range.events ?? [])
        if (fixed === null && typeof event.fixed === 'string') fixed = event.fixed;
  }
  return {
    id,
    aliases: Array.isArray(vuln.aliases)
      ? vuln.aliases.filter((a): a is string => typeof a === 'string')
      : [],
    summary,
    severity: (typeof rawSeverity === 'string' && SEVERITIES[rawSeverity.toUpperCase()]) || 'unknown',
    fixed,
    url: `https://osv.dev/vulnerability/${encodeURIComponent(id)}`,
  };
}

/** Vulnerabilities per `ecosystem:name@version` (packages without any are absent). */
export async function lookupVulnerabilities(
  queries: readonly PackageQuery[],
  baseUrl: string,
  deps: HttpDeps,
  errors: string[],
): Promise<Map<string, Vulnerability[]>> {
  const unique = [...new Map(queries.map((q) => [vulnerabilityKey(q), q])).values()];
  const idsByQuery = new Map<string, string[]>();
  let failedBatches = 0;
  for (let start = 0; start < unique.length; start += BATCH_SIZE) {
    const batch = unique.slice(start, start + BATCH_SIZE);
    try {
      const res = await deps.http(`${baseUrl}/v1/querybatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          queries: batch.map((q) => ({
            package: { name: q.name, ecosystem: q.ecosystem },
            version: q.version,
          })),
        }),
        signal: requestSignal(deps.signal),
      });
      if (!res.ok) throw new Error(`OSV answered ${res.status}`);
      const body = (await res.json()) as { results?: { vulns?: { id?: unknown }[] }[] };
      batch.forEach((q, i) => {
        const ids = [
          ...new Set(
            (body.results?.[i]?.vulns ?? [])
              .map((v) => v.id)
              .filter((id): id is string => typeof id === 'string'),
          ),
        ];
        if (ids.length > 0) idsByQuery.set(vulnerabilityKey(q), ids);
      });
    } catch {
      failedBatches += 1;
    }
  }
  if (failedBatches > 0)
    errors.push('OSV.dev did not answer, so some packages were not checked for vulnerabilities');

  const allIds = [...new Set([...idsByQuery.values()].flat())].sort();
  const detailed = allIds.slice(0, MAX_ADVISORIES);
  if (allIds.length > detailed.length)
    errors.push(`${allIds.length - detailed.length} advisories were not looked up (limit ${MAX_ADVISORIES})`);
  let missing = 0;
  const details = new Map<string, OsvVuln>();
  await mapWithConcurrency(detailed, CONCURRENCY, async (id) => {
    try {
      const res = await deps.http(`${baseUrl}/v1/vulns/${encodeURIComponent(id)}`, {
        signal: requestSignal(deps.signal),
      });
      if (!res.ok) throw new Error(`OSV answered ${res.status}`);
      details.set(id, (await res.json()) as OsvVuln);
    } catch {
      missing += 1;
    }
  });
  if (missing > 0)
    errors.push(`OSV.dev did not answer for ${missing} ${missing === 1 ? 'advisory' : 'advisories'}`);

  const out = new Map<string, Vulnerability[]>();
  for (const q of unique) {
    const ids = idsByQuery.get(vulnerabilityKey(q));
    if (!ids) continue;
    // An advisory without details still shows, by id, with an unknown severity.
    out.set(
      vulnerabilityKey(q),
      ids.map((id) => toVulnerability(details.get(id) ?? { id }, q)),
    );
  }
  return out;
}
