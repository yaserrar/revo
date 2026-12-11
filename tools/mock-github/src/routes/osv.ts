/**
 * Mock OSV.dev (spec 4.8), served under `/osv`: point the worker at it with
 * `OSV_API_URL=http://localhost:4830/osv`. A fixed fixture: lodash 4.17.20
 * (GHSA-35jh-r3h4-6jhm, HIGH, fixed in 4.17.21) and jsonwebtoken 8.5.1
 * (GHSA-27h2-hvpr-p74q, CRITICAL, fixed in 9.0.0), the advisories of the seed.
 * Every other package version has none.
 */
import type { MockRoute } from '../router';

type Advisory = {
  id: string;
  summary: string;
  aliases: string[];
  severity: 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW';
  ecosystem: 'npm' | 'PyPI';
  name: string;
  versions: string[];
  fixed: string;
};

export const OSV_ADVISORIES: readonly Advisory[] = [
  {
    id: 'GHSA-35jh-r3h4-6jhm',
    summary: 'Command injection in lodash',
    aliases: ['CVE-2021-23337'],
    severity: 'HIGH',
    ecosystem: 'npm',
    name: 'lodash',
    versions: ['4.17.20'],
    fixed: '4.17.21',
  },
  {
    id: 'GHSA-27h2-hvpr-p74q',
    summary: 'jsonwebtoken unrestricted key type could lead to legacy keys usage',
    aliases: ['CVE-2022-23529'],
    severity: 'CRITICAL',
    ecosystem: 'npm',
    name: 'jsonwebtoken',
    versions: ['8.5.1'],
    fixed: '9.0.0',
  },
];

const MAX_QUERIES = 1000;

function osvRecord(a: Advisory) {
  return {
    id: a.id,
    summary: a.summary,
    aliases: a.aliases,
    modified: '2026-01-01T00:00:00Z',
    database_specific: { severity: a.severity },
    affected: [
      {
        package: { name: a.name, ecosystem: a.ecosystem },
        ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: a.fixed }] }],
        versions: a.versions,
      },
    ],
  };
}

type Query = { package?: { name?: unknown; ecosystem?: unknown }; version?: unknown };

export function osvRoutes(): MockRoute[] {
  return [
    {
      method: 'POST',
      path: '/osv/v1/querybatch',
      handler: ({ body }) => {
        const queries = (body as unknown as { queries?: unknown }).queries;
        if (!Array.isArray(queries)) return { status: 400, json: { message: 'queries must be an array' } };
        if (queries.length > MAX_QUERIES)
          return { status: 400, json: { message: `at most ${MAX_QUERIES} queries per batch` } };
        return {
          json: {
            results: (queries as Query[]).map((q) => {
              const vulns = OSV_ADVISORIES.filter(
                (a) =>
                  a.name === q.package?.name &&
                  a.ecosystem === q.package?.ecosystem &&
                  typeof q.version === 'string' &&
                  a.versions.includes(q.version),
              ).map((a) => ({ id: a.id, modified: '2026-01-01T00:00:00Z' }));
              return vulns.length > 0 ? { vulns } : {};
            }),
          },
        };
      },
    },
    {
      method: 'GET',
      path: '/osv/v1/vulns/:id',
      handler: ({ params }) => {
        const advisory = OSV_ADVISORIES.find((a) => a.id === params.id);
        return advisory
          ? { json: osvRecord(advisory) }
          : { status: 404, json: { code: 5, message: 'Bug not found.' } };
      },
    },
  ];
}
