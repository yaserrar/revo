import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MockSlackPost } from '../src/routes/slack';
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

const listed = async () => (await (await fetch(`${base}/__mock/slack`)).json()) as MockSlackPost[];

describe('mock Slack webhooks', () => {
  it('stores each post with its path and answers ok', async () => {
    const message = { text: 'acme/shop: Revo raised 2 problems', blocks: [{ type: 'divider' }] };
    const res = await post('/slack/hooks/T000/B000/demo', message);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');

    const posts = await listed();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ path: '/slack/hooks/T000/B000/demo', body: message });
    expect(Date.parse(posts[0]!.receivedAt)).not.toBeNaN();
  });

  it('fails the next post only, with the status asked for', async () => {
    expect((await post('/__mock/slack', { status: 404 })).status).toBe(200);
    const refused = await post('/slack/hooks/T000/B000/demo', { text: 'lost' });
    expect(refused.status).toBe(404);
    expect(await refused.text()).toBe('no_service');

    const next = await post('/slack/hooks/T000/B000/demo', { text: 'kept' });
    expect(next.status).toBe(200);
    expect((await listed()).map((p) => (p.body as { text: string }).text)).toEqual([
      'acme/shop: Revo raised 2 problems',
      'kept',
    ]);
  });

  it('refuses a status Slack does not send', async () => {
    const res = await post('/__mock/slack', { status: 418 });
    expect(res.status).toBe(422);
    expect((await post('/slack/hooks/T000/B000/demo', { text: 'fine' })).status).toBe(200);
  });
});
