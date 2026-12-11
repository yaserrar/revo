import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_INSTALLATION, DEMO_REPOS, DEMO_USER, DEMO_USER_LIMITED } from '@revo/db/fixtures';
import { createMockGithubServer, mockUserId } from '../src/server';

let base = '';
const { server, app } = createMockGithubServer({ baseUrl: 'http://localhost' });

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function signIn(login?: string) {
  if (login) await fetch(`${base}/__mock/user`, { method: 'POST', body: new URLSearchParams({ login }) });
  const authorize = await fetch(
    `${base}/login/oauth/authorize?client_id=x&state=abc&redirect_uri=${encodeURIComponent('http://app/cb')}`,
    { redirect: 'manual' },
  );
  const location = new URL(authorize.headers.get('location')!);
  expect(location.searchParams.get('state')).toBe('abc');
  const tokenRes = await fetch(`${base}/login/oauth/access_token`, {
    method: 'POST',
    headers: { accept: 'application/json' },
    body: new URLSearchParams({ code: location.searchParams.get('code')!, grant_type: 'authorization_code' }),
  });
  return (await tokenRes.json()) as { access_token: string; refresh_token: string };
}

describe('mock GitHub', () => {
  it('runs the OAuth flow and serves the user', async () => {
    const tokens = await signIn();
    const user = await (
      await fetch(`${base}/user`, { headers: { authorization: `Bearer ${tokens.access_token}` } })
    ).json();
    expect(user).toMatchObject({ id: DEMO_USER.githubId, login: DEMO_USER.login });
  });

  it('lists the installations and repos a user can access', async () => {
    const tokens = await signIn(DEMO_USER_LIMITED.login);
    const auth = { authorization: `token ${tokens.access_token}` };
    const inst = (await (await fetch(`${base}/user/installations`, { headers: auth })).json()) as {
      installations: { id: number }[];
    };
    const repos = (await (
      await fetch(`${base}/user/installations/${inst.installations[0]!.id}/repositories`, { headers: auth })
    ).json()) as { repositories: { id: number }[] };
    expect(repos.repositories.map((r) => r.id)).toEqual([DEMO_REPOS[0].githubId]);
  });

  it('shows a new installation to its members only', async () => {
    const created = await fetch(`${base}/__mock/installations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 4242, login: 'acme', repos: [{ id: 4243, name: 'shop' }] }),
    });
    expect(created.status).toBe(201);
    const listFor = async (login: string) => {
      const tokens = await signIn(login);
      const auth = { authorization: `token ${tokens.access_token}` };
      const inst = (await (await fetch(`${base}/user/installations`, { headers: auth })).json()) as {
        installations: { id: number; account: { login: string } }[];
      };
      return inst.installations.map((i) => i.account.login);
    };
    expect(await listFor(DEMO_USER.login)).toEqual(['northwind-labs', 'acme']);
    expect(await listFor(DEMO_USER_LIMITED.login)).toEqual(['northwind-labs']);
    const tokens = await signIn(DEMO_USER.login);
    const repos = (await (
      await fetch(`${base}/user/installations/4242/repositories`, {
        headers: { authorization: `token ${tokens.access_token}` },
      })
    ).json()) as { repositories: { full_name: string }[] };
    expect(repos.repositories.map((r) => r.full_name)).toEqual(['acme/shop']);
  });

  it('registers an app from a manifest and converts the code once', async () => {
    const manifest = { name: 'Revo Test', redirect_url: 'http://localhost:3832/callback' };
    const created = await fetch(`${base}/organizations/acme/settings/apps/new?state=s1`, {
      method: 'POST',
      body: new URLSearchParams({ manifest: JSON.stringify(manifest) }),
      redirect: 'manual',
    });
    expect(created.status).toBe(302);
    const location = new URL(created.headers.get('location')!);
    expect(location.origin + location.pathname).toBe(manifest.redirect_url);
    expect(location.searchParams.get('state')).toBe('s1');
    const code = location.searchParams.get('code')!;

    const conversion = await fetch(`${base}/app-manifests/${code}/conversions`, { method: 'POST' });
    expect(conversion.status).toBe(201);
    expect(await conversion.json()).toMatchObject({ slug: 'revo-test', owner: { login: 'acme' } });
    expect((await fetch(`${base}/app-manifests/${code}/conversions`, { method: 'POST' })).status).toBe(404);
  });

  it('refreshes tokens and rejects bad credentials', async () => {
    const tokens = await signIn(DEMO_USER.login);
    const refreshed = (await (
      await fetch(`${base}/login/oauth/access_token`, {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token }),
      })
    ).json()) as { access_token: string };
    expect(refreshed.access_token).toMatch(/^ghu_mock_/);
    expect((await fetch(`${base}/user`, { headers: { authorization: 'Bearer nope' } })).status).toBe(401);
  });

  describe('App API for repo insights', () => {
    const repo = DEMO_REPOS[0];
    const [owner, name] = repo.fullName.split('/') as [string, string];
    const auth = () => ({
      authorization: `token ${app.issueInstallationToken(DEMO_INSTALLATION.githubId).token}`,
      'content-type': 'application/json',
    });
    const post = (path: string, body: unknown) =>
      fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const openPull = () =>
      app.openPull({
        repoId: repo.githubId,
        title: 'Insights',
        author: 'maya-chen',
        files: [{ path: 'src/a.ts', before: null, after: 'export const a = 1;\nexport const b = 2;\n' }],
      });

    it('serves the repository with its size for the scan size gate, 404 for others', async () => {
      const res = await fetch(`${base}/repos/${owner}/${name}`, { headers: auth() });
      expect(await res.json()).toMatchObject({
        id: repo.githubId,
        full_name: repo.fullName,
        size: 2048,
        default_branch: 'main',
        private: repo.private,
      });
      expect((await fetch(`${base}/repos/${owner}/nope`, { headers: auth() })).status).toBe(404);
    });

    it('lists PR reviews: people added by the hook and Revo’s own COMMENT review', async () => {
      const pull = openPull();
      const hook = `/__mock/repos/${owner}/${name}/pulls/${pull.number}/reviews`;
      expect((await post(hook, { login: 'jonas-weber', state: 'APPROVED' })).status).toBe(201);
      expect((await post(hook, { login: 'sam', state: 'PENDING' })).status).toBe(201);
      expect((await post(hook, { login: 'sam', state: 'MAYBE' })).status).toBe(422);
      const revo = await fetch(`${base}/repos/${owner}/${name}/pulls/${pull.number}/reviews`, {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({ event: 'COMMENT', body: 'Revo', comments: [] }),
      });
      expect(revo.status).toBe(200);

      const list = (await (
        await fetch(`${base}/repos/${owner}/${name}/pulls/${pull.number}/reviews`, { headers: auth() })
      ).json()) as {
        user: { login: string; type: string; id: number };
        state: string;
        submitted_at?: string;
      }[];
      expect(list.map((r) => [r.user.login, r.user.type, r.state])).toEqual([
        ['jonas-weber', 'User', 'APPROVED'],
        ['sam', 'User', 'PENDING'],
        [app.bot.login, 'Bot', 'COMMENTED'],
      ]);
      expect(list[0]!.user.id).toBe(mockUserId('jonas-weber'));
      expect(list[0]!.submitted_at).toBeDefined();
      expect(list[1]!.submitted_at).toBeUndefined();
    });

    it('says who resolved a thread in GraphQL: a person from the hook, the App from the mutation', async () => {
      const pull = openPull();
      await fetch(`${base}/repos/${owner}/${name}/pulls/${pull.number}/reviews`, {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({
          event: 'COMMENT',
          comments: [
            { path: 'src/a.ts', line: 1, side: 'RIGHT', body: 'one' },
            { path: 'src/a.ts', line: 2, side: 'RIGHT', body: 'two' },
          ],
        }),
      });
      const [first, second] = app.reviewComments.filter(
        (c) => c.number === pull.number && c.repoId === repo.githubId,
      );
      await post(`/__mock/repos/${owner}/${name}/pulls/${pull.number}/comments/${first!.id}/resolve`, {
        login: 'jonas-weber',
      });
      const graphql = (query: string, variables: Record<string, unknown>) =>
        fetch(`${base}/graphql`, {
          method: 'POST',
          headers: auth(),
          body: JSON.stringify({ query, variables }),
        }).then((r) => r.json() as Promise<unknown>);
      const threads = async () => {
        const data = (await graphql('query RevoReviewThreads { … }', {
          owner,
          repo: name,
          number: pull.number,
        })) as {
          data: {
            repository: {
              pullRequest: {
                reviewThreads: { nodes: { id: string; resolvedBy: unknown; isResolved: boolean }[] };
              };
            };
          };
        };
        return data.data.repository.pullRequest.reviewThreads.nodes;
      };
      expect((await threads()).map((t) => t.resolvedBy)).toEqual([
        { login: 'jonas-weber', databaseId: mockUserId('jonas-weber') },
        null,
      ]);
      await graphql('mutation RevoResolveThread { … }', { threadId: `PRRT_${second!.id}` });
      expect((await threads())[1]!.resolvedBy).toEqual({ login: app.bot.login, databaseId: app.bot.id });
    });
  });
});
