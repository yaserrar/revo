import { describe, expect, it } from 'vitest';
import type { DependencyPackage, DependencyScanData, Vulnerability } from '@revo/shared';
import { advisoryName, dependencyHeadline, versionText, vulnerableRows } from './dependency-text';

const vuln = (
  id: string,
  severity: Vulnerability['severity'],
  over: Partial<Vulnerability> = {},
): Vulnerability => ({
  id,
  aliases: [],
  summary: 'x',
  severity,
  fixed: null,
  url: `https://osv.dev/vulnerability/${id}`,
  ...over,
});
const pkg = (
  name: string,
  vulnerabilities: Vulnerability[],
  over: Partial<DependencyPackage> = {},
): DependencyPackage => ({
  name,
  ecosystem: 'npm',
  manifest: 'package.json',
  dev: false,
  declared: '^1.0.0',
  installed: '1.0.0',
  latest: '1.0.0',
  outdated: null,
  vulnerabilities,
  ...over,
});

describe('vulnerableRows', () => {
  it('puts one row per advisory, critical first', () => {
    const rows = vulnerableRows([
      pkg('lodash', [vuln('GHSA-1', 'high')]),
      pkg('clean', []),
      pkg('jsonwebtoken', [vuln('GHSA-2', 'moderate'), vuln('GHSA-3', 'critical')]),
    ]);
    expect(rows.map((r) => `${r.pkg.name} ${r.vuln.id}`)).toEqual([
      'jsonwebtoken GHSA-3',
      'lodash GHSA-1',
      'jsonwebtoken GHSA-2',
    ]);
  });
});

describe('versionText and advisoryName', () => {
  it('says what to upgrade to, or why it cannot', () => {
    expect(versionText(pkg('a', [], { installed: '4.17.20' }), vuln('x', 'high', { fixed: '4.17.21' }))).toBe(
      '4.17.20 → fixed in 4.17.21',
    );
    expect(versionText(pkg('a', []), vuln('x', 'high'))).toBe('1.0.0 · no fix yet');
    expect(versionText(pkg('a', [], { installed: null }), vuln('x', 'high'))).toBe('not pinned');
  });

  it('prefers the CVE', () => {
    expect(advisoryName(vuln('GHSA-1', 'low', { aliases: ['CVE-2021-23337'] }))).toBe('CVE-2021-23337');
    expect(advisoryName(vuln('GHSA-1', 'low'))).toBe('GHSA-1');
  });
});

describe('dependencyHeadline', () => {
  it('counts vulnerable, outdated and direct packages', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const data: DependencyScanData = {
      version: 1,
      headSha: 'a',
      defaultBranch: 'main',
      checkedAt: '2026-12-10T09:00:00Z',
      manifests: ['package.json'],
      packages: [pkg('a', [vuln('x', 'high')]), pkg('b', [], { outdated: 'major' }), pkg('c', [])],
      errors: [],
    };
    expect(dependencyHeadline(data, now)).toBe(
      '1 vulnerable · 1 outdated · 3 direct dependencies · checked 3 hours ago',
    );
  });
});
