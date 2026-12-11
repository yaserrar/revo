/** Words and order of the Dependencies section. Pure (dependency-text.test.ts). */
import {
  ADVISORY_SEVERITIES,
  dependencyCounts,
  type AdvisorySeverity,
  type DependencyPackage,
  type DependencyScanData,
  type Vulnerability,
} from '@revo/shared';
import { formatRelative } from '~/lib/format';

export type VulnerableRow = { pkg: DependencyPackage; vuln: Vulnerability };

/** One row per advisory of a package, most severe first. */
export function vulnerableRows(packages: DependencyPackage[]): VulnerableRow[] {
  const rank = (s: AdvisorySeverity) => ADVISORY_SEVERITIES.indexOf(s);
  return packages
    .flatMap((pkg) => pkg.vulnerabilities.map((vuln) => ({ pkg, vuln })))
    .sort(
      (a, b) =>
        rank(a.vuln.severity) - rank(b.vuln.severity) ||
        a.pkg.name.localeCompare(b.pkg.name) ||
        a.vuln.id.localeCompare(b.vuln.id),
    );
}

/** "4.17.20 → fixed in 4.17.21", "8.5.1 · no fix yet", "not pinned". */
export function versionText(pkg: DependencyPackage, vuln: Vulnerability): string {
  if (pkg.installed === null) return 'not pinned';
  return vuln.fixed ? `${pkg.installed} → fixed in ${vuln.fixed}` : `${pkg.installed} · no fix yet`;
}

/** The advisory's CVE when it has one, else its OSV id. */
export function advisoryName(vuln: Vulnerability): string {
  return vuln.aliases.find((a) => a.startsWith('CVE-')) ?? vuln.id;
}

/** "3 vulnerable · 12 outdated · 84 direct dependencies · checked 3 hours ago" */
export function dependencyHeadline(data: DependencyScanData, now: Date): string {
  const c = dependencyCounts(data);
  return `${c.vulnerable} vulnerable · ${c.outdated} outdated · ${c.direct} direct ${
    c.direct === 1 ? 'dependency' : 'dependencies'
  } · checked ${formatRelative(data.checkedAt, now)}`;
}
