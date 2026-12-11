import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMockGithubServer } from '../src/server';

let base = '';
const { server } = createMockGithubServer({ baseUrl: 'http://localhost' });

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const post = (path: string, body: unknown) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('mock OSV.dev', () => {
  it('answers a batch in query order with the fixture advisories', async () => {
    const res = await post('/osv/v1/querybatch', {
      queries: [
        { package: { name: 'lodash', ecosystem: 'npm' }, version: '4.17.20' },
        { package: { name: 'lodash', ecosystem: 'npm' }, version: '4.17.21' },
        { package: { name: 'jsonwebtoken', ecosystem: 'npm' }, version: '8.5.1' },
        { package: { name: 'lodash', ecosystem: 'PyPI' }, version: '4.17.20' },
      ],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { vulns?: { id: string }[] }[] };
    expect(body.results.map((r) => r.vulns?.map((v) => v.id) ?? [])).toEqual([
      ['GHSA-35jh-r3h4-6jhm'],
      [],
      ['GHSA-27h2-hvpr-p74q'],
      [],
    ]);
  });

  it('serves advisory details with severity and the fixed version', async () => {
    const lodash = await (await fetch(`${base}/osv/v1/vulns/GHSA-35jh-r3h4-6jhm`)).json();
    expect(lodash).toMatchObject({
      id: 'GHSA-35jh-r3h4-6jhm',
      aliases: ['CVE-2021-23337'],
      database_specific: { severity: 'HIGH' },
      affected: [
        {
          package: { name: 'lodash', ecosystem: 'npm' },
          ranges: [{ events: [{ introduced: '0' }, { fixed: '4.17.21' }] }],
        },
      ],
    });
    const jwt = await (await fetch(`${base}/osv/v1/vulns/GHSA-27h2-hvpr-p74q`)).json();
    expect(jwt).toMatchObject({ database_specific: { severity: 'CRITICAL' } });
    expect((await fetch(`${base}/osv/v1/vulns/GHSA-none`)).status).toBe(404);
  });

  it('refuses a malformed batch', async () => {
    expect((await post('/osv/v1/querybatch', {})).status).toBe(400);
  });
});

describe('mock package registries', () => {
  it('serves npm latest versions, scoped names included, and 404 for unknown packages', async () => {
    expect(await (await fetch(`${base}/npm/lodash/latest`)).json()).toMatchObject({ version: '4.17.21' });
    expect(await (await fetch(`${base}/npm/@types%2Fnode/latest`)).json()).toMatchObject({
      name: '@types/node',
      version: '24.19.2',
    });
    expect((await fetch(`${base}/npm/left-pad/latest`)).status).toBe(404);
  });

  it('serves PyPI info.version with normalised names', async () => {
    expect(await (await fetch(`${base}/pypi/pypi/requests/json`)).json()).toMatchObject({
      info: { version: '2.32.5' },
    });
    expect(await (await fetch(`${base}/pypi/pypi/Flask/json`)).json()).toMatchObject({
      info: { version: '3.1.2' },
    });
    expect((await fetch(`${base}/pypi/pypi/nothing-here/json`)).status).toBe(404);
  });

  it('changes and resets answers with POST /__mock/registry', async () => {
    const changed = await post('/__mock/registry', {
      latest: { lodash: '5.0.0', 'left-pad': '1.3.0', react: null },
      pypi: { Requests: '3.0.0' },
    });
    expect(changed.status).toBe(200);
    expect(await (await fetch(`${base}/npm/lodash/latest`)).json()).toMatchObject({ version: '5.0.0' });
    expect(await (await fetch(`${base}/npm/left-pad/latest`)).json()).toMatchObject({ version: '1.3.0' });
    expect((await fetch(`${base}/npm/react/latest`)).status).toBe(404);
    expect(await (await fetch(`${base}/pypi/pypi/requests/json`)).json()).toMatchObject({
      info: { version: '3.0.0' },
    });

    expect((await post('/__mock/registry', { latest: { lodash: 5 } })).status).toBe(422);

    await post('/__mock/registry', { reset: true });
    expect(await (await fetch(`${base}/npm/lodash/latest`)).json()).toMatchObject({ version: '4.17.21' });
    expect((await fetch(`${base}/npm/left-pad/latest`)).status).toBe(404);
    expect(await (await fetch(`${base}/npm/react/latest`)).json()).toMatchObject({ version: '19.2.8' });
  });
});
