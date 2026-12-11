'use client';

import { Box, ExportSquare, ShieldTick } from 'iconsax-react';
import {
  ADVISORY_SEVERITY_LABELS,
  OUTDATED_LEVELS,
  type AdvisorySeverity,
  type DependencyPackage,
  type DependencyScanData,
  type OutdatedLevel,
  type Vulnerability,
} from '@revo/shared';
import { EmptyState } from '~/components/shared/empty-state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { cn } from '~/lib/utils';
import {
  advisoryName,
  dependencyHeadline,
  versionText,
  vulnerableRows,
  type VulnerableRow,
} from './dependency-text';
import { Disclosure } from './disclosure';

/** Advisory severities on their own scale (not the finding severities). */
const SEVERITY_CLASSES: Record<AdvisorySeverity, string> = {
  critical: 'border-bad/30 bg-bad-soft text-bad-ink',
  high: 'border-bad/30 bg-bad-soft text-bad-ink',
  moderate: 'border-warn/30 bg-warn-soft text-warn-ink',
  low: 'border-border bg-muted text-ink-soft',
  unknown: 'border-border bg-muted text-ink-soft',
};

const OUTDATED_LABELS: Record<OutdatedLevel, string> = { major: 'Major', minor: 'Minor', patch: 'Patch' };

function SeverityChip({ severity }: { severity: AdvisorySeverity }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center rounded-full border px-2.5 text-xs font-medium whitespace-nowrap',
        SEVERITY_CLASSES[severity],
      )}
    >
      {ADVISORY_SEVERITY_LABELS[severity]}
    </span>
  );
}

function AdvisoryLink({ vuln }: { vuln: Vulnerability }) {
  return (
    <a
      href={vuln.url}
      target="_blank"
      rel="noreferrer"
      title={vuln.summary}
      className="hit-area inline-flex items-center gap-1 font-mono text-xs text-accent-brand-ink underline-offset-4 hover:underline"
    >
      {advisoryName(vuln)}
      <ExportSquare className="size-3.5" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

function PackageName({ pkg }: { pkg: DependencyPackage }) {
  return (
    <span className="inline-flex min-w-0 items-baseline gap-2">
      <span className="truncate font-mono text-[13px] font-medium">{pkg.name}</span>
      {pkg.dev ? <span className="font-mono text-[11px] text-muted-foreground">dev</span> : null}
    </span>
  );
}

/** Vulnerable packages: a table from 900 px, cards below. */
function VulnerableList({ rows }: { rows: VulnerableRow[] }) {
  return (
    <>
      <div className="hidden tablet:block">
        <Table fade label="Vulnerable packages">
          <TableHeader>
            <TableRow>
              <TableHead>Severity</TableHead>
              <TableHead>Package</TableHead>
              <TableHead>Version</TableHead>
              <TableHead>Advisory</TableHead>
              <TableHead>Manifest</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ pkg, vuln }) => (
              <TableRow key={`${pkg.manifest}:${pkg.name}:${vuln.id}`}>
                <TableCell>
                  <SeverityChip severity={vuln.severity} />
                </TableCell>
                <TableCell>
                  <PackageName pkg={pkg} />
                </TableCell>
                <TableCell className="tabular font-mono text-xs">{versionText(pkg, vuln)}</TableCell>
                <TableCell>
                  <AdvisoryLink vuln={vuln} />
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">{pkg.manifest}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul aria-label="Vulnerable packages" className="space-y-3 tablet:hidden">
        {rows.map(({ pkg, vuln }) => (
          <li
            key={`${pkg.manifest}:${pkg.name}:${vuln.id}`}
            className="space-y-2 rounded-2xl border border-border p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <PackageName pkg={pkg} />
              <SeverityChip severity={vuln.severity} />
            </div>
            <p className="tabular font-mono text-xs">{versionText(pkg, vuln)}</p>
            <p className="flex flex-wrap items-center justify-between gap-2">
              <AdvisoryLink vuln={vuln} />
              <span className="font-mono text-xs text-muted-foreground">{pkg.manifest}</span>
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Outdated packages, collapsed, grouped by major, minor and patch. */
function OutdatedList({ packages }: { packages: DependencyPackage[] }) {
  const outdated = packages.filter((p) => p.outdated !== null);
  if (outdated.length === 0) return null;
  return (
    <Disclosure summary={`${outdated.length} outdated`}>
      {OUTDATED_LEVELS.map((level) => {
        const group = outdated
          .filter((p) => p.outdated === level)
          .sort((a, b) => a.name.localeCompare(b.name));
        if (group.length === 0) return null;
        return (
          <section key={level} aria-label={`${OUTDATED_LABELS[level]} updates`}>
            <p className="text-xs font-medium text-ink-soft">
              {OUTDATED_LABELS[level]} · {group.length}
            </p>
            <ul className="mt-1.5 divide-y divide-border">
              {group.map((p) => (
                <li
                  key={`${p.manifest}:${p.name}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2"
                >
                  <PackageName pkg={p} />
                  <span className="tabular font-mono text-xs text-muted-foreground">
                    {p.installed ?? p.declared} → {p.latest} · {p.manifest}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </Disclosure>
  );
}

/** Dependency health of the last scan (spec 4.8): vulnerable first, outdated collapsed, errors quietly. */
export function DependenciesView({ data }: { data: DependencyScanData }) {
  if (data.manifests.length === 0)
    return (
      <EmptyState
        icon={Box}
        title="No dependencies found"
        description="No package.json or requirements.txt found."
        headingLevel={3}
      />
    );
  const rows = vulnerableRows(data.packages);
  const unpinned = data.packages.filter((p) => p.installed === null).length;
  return (
    <div className="space-y-5">
      <p className="tabular font-mono text-xs text-ink-soft">{dependencyHeadline(data, new Date())}</p>
      {rows.length > 0 ? (
        <VulnerableList rows={rows} />
      ) : (
        <p className="flex items-center gap-2 rounded-2xl bg-good-soft px-4 py-3 text-sm text-good-ink">
          <ShieldTick className="size-5 shrink-0" />
          No known vulnerabilities in {data.packages.length} direct dependencies.
        </p>
      )}
      <OutdatedList packages={data.packages} />
      {unpinned > 0 || data.errors.length > 0 ? (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {unpinned > 0 ? (
            <li>
              {unpinned} {unpinned === 1 ? 'package is' : 'packages are'} not pinned by a lockfile, so{' '}
              {unpinned === 1 ? 'it was' : 'they were'} not checked for vulnerabilities.
            </li>
          ) : null}
          {data.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
