import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockGithubServer } from '@revo/mock-github';
import { scanDependencies } from '../../src/scan/dependencies';
import { findManifests } from '../../src/scan/dependencies/manifests';
import { npmLatestUrl } from '../../src/scan/dependencies/registry';
import { buildGitFixture } from '../support/git-fixture';

const { server, app } = createMockGithubServer({ baseUrl: 'http://localhost' });
let base = '';
let root = '';
let repo = '';

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  root = await mkdtemp(join(tmpdir(), 'revo-deps-test-'));
  repo = await buildGitFixture(join(root, 'repo'));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const urls = () => ({ osvApiUrl: `${base}/osv`, npmRegistryUrl: `${base}/npm`, pypiUrl: `${base}/pypi` });
const scan = (http: typeof fetch = fetch) =>
  scanDependencies({
    dir: repo,
    headSha: 'abc123',
    defaultBranch: 'main',
    now: new Date('2026-12-10T03:00:00Z'),
    urls: urls(),
    http,
  });

describe('scanDependencies', () => {
  it('finds the manifests, never under node_modules', async () => {
    expect(await findManifests(repo)).toEqual({
      packageJsons: ['package.json'],
      requirements: ['services/ml/requirements.txt'],
    });
  });

  it('lists direct dependencies with installed, latest, outdated and advisories, vulnerable first', async () => {
    const data = await scan();
    expect(data).toMatchObject({
      version: 1,
      headSha: 'abc123',
      defaultBranch: 'main',
      checkedAt: '2026-12-10T03:00:00.000Z',
      manifests: ['package.json', 'services/ml/requirements.txt'],
    });
    expect(data.packages.slice(0, 2).map((p) => p.name)).toEqual(['jsonwebtoken', 'lodash']);
    const byName = Object.fromEntries(data.packages.map((p) => [p.name, p]));
    expect(byName.lodash).toMatchObject({
      ecosystem: 'npm',
      manifest: 'package.json',
      dev: false,
      declared: '^4.17.20',
      installed: '4.17.20',
      latest: '4.17.21',
      outdated: 'patch',
      vulnerabilities: [
        {
          id: 'GHSA-35jh-r3h4-6jhm',
          aliases: ['CVE-2021-23337'],
          severity: 'high',
          fixed: '4.17.21',
          url: 'https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm',
        },
      ],
    });
    expect(byName.jsonwebtoken).toMatchObject({
      outdated: 'major',
      vulnerabilities: [{ severity: 'critical', fixed: '9.0.0' }],
    });
    expect(byName.react).toMatchObject({
      installed: '19.2.8',
      latest: '19.2.8',
      outdated: null,
      vulnerabilities: [],
    });
    expect(byName.typescript).toMatchObject({ dev: true, installed: null, latest: '5.9.3', outdated: null });
    expect(byName['@types/node']).toMatchObject({ dev: true, installed: '24.19.2', outdated: null });
    expect(byName['@shop/ui']).toBeUndefined();
    expect(byName.requests).toMatchObject({
      ecosystem: 'PyPI',
      manifest: 'services/ml/requirements.txt',
      declared: '==2.31.0',
      installed: '2.31.0',
      latest: '2.32.5',
      outdated: 'minor',
    });
    expect(byName.flask).toMatchObject({ installed: '3.0.0', latest: '3.1.2', outdated: 'minor' });
    expect(data.errors).toEqual(['npm registry does not list 1 package']);
  });

  it('sends only package names and versions out', async () => {
    const sent: { url: string; body?: string }[] = [];
    const recording: typeof fetch = (input, init) => {
      sent.push({ url: String(input), body: typeof init?.body === 'string' ? init.body : undefined });
      return fetch(input, init);
    };
    await scan(recording);
    const batch = JSON.parse(sent.find((s) => s.url.endsWith('/v1/querybatch'))!.body!) as {
      queries: { package: { name: string; ecosystem: string }; version: string }[];
    };
    expect(Object.keys(batch.queries[0]!).sort()).toEqual(['package', 'version']);
    expect(Object.keys(batch.queries[0]!.package).sort()).toEqual(['ecosystem', 'name']);
    expect(batch.queries.map((q) => q.package.name)).not.toContain('typescript');
    for (const s of sent.filter((x) => x.body === undefined))
      expect(s.url).not.toMatch(/fixture-shop|cart|src\//);
  });

  it('keeps going when OSV or a registry does not answer', async () => {
    app.failNext('POST', '/osv/v1/querybatch', 503);
    app.failNext('GET', '/npm/lodash/latest', 500);
    app.failNext('GET', '/pypi/pypi/requests/json', 502);
    const data = await scan();
    expect(data.packages.every((p) => p.vulnerabilities.length === 0)).toBe(true);
    expect(data.packages.find((p) => p.name === 'lodash')).toMatchObject({ latest: null, outdated: null });
    expect(data.errors).toEqual([
      'OSV.dev did not answer, so some packages were not checked for vulnerabilities',
      'npm registry did not answer for 1 package',
      'npm registry does not list 1 package',
      'PyPI did not answer for 1 package',
    ]);
  });

  it('encodes scoped npm names', () => {
    expect(npmLatestUrl('http://r', '@types/node')).toBe('http://r/@types%2Fnode/latest');
    expect(npmLatestUrl('http://r', 'lodash')).toBe('http://r/lodash/latest');
  });
});
