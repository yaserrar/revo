import { generateKeyPairSync } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createGithubApp,
  getPullRequest,
  getRepository,
  listPullRequestReviews,
  RevoOctokit,
  type GithubClient,
} from '../src';

/** A tiny stand-in for api.github.com: just the routes these tests read. */
type Seen = { method: string; path: string; body: unknown; auth: string | undefined };

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : null;
}

const review = (id: number, login: string | null, state: string, submitted: string | null) => ({
  id,
  user: login ? { login, type: login.endsWith('[bot]') ? 'Bot' : 'User' } : null,
  state,
  submitted_at: submitted,
});

describe('REST helpers for repo insights', () => {
  let server: Server;
  let baseUrl = '';
  const seen: Seen[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        seen.push({
          method: req.method ?? '',
          path: url.pathname,
          body: await readBody(req),
          auth: req.headers.authorization,
        });
        const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
          res.writeHead(status, { 'content-type': 'application/json', ...headers });
          res.end(JSON.stringify(body));
        };
        if (url.pathname === '/repos/o/r')
          return json(200, { id: 7, full_name: 'o/r', size: 2048, default_branch: 'main', private: true });
        if (url.pathname === '/repos/o/r/pulls/5/reviews') {
          const page = Number(url.searchParams.get('page') ?? 1);
          if (page === 1)
            return json(200, [review(1, 'maya-chen', 'COMMENTED', '2026-12-01T10:00:00Z')], {
              link: `<${baseUrl}/repos/o/r/pulls/5/reviews?per_page=100&page=2>; rel="next"`,
            });
          return json(200, [
            review(2, null, 'APPROVED', '2026-12-02T10:00:00Z'),
            review(3, 'jonas-weber', 'PENDING', null),
          ]);
        }
        if (url.pathname === '/repos/o/r/pulls/5')
          return json(200, {
            id: 99,
            number: 5,
            title: 't',
            body: null,
            html_url: 'https://github.com/o/r/pull/5',
            user: { login: 'maya-chen', type: 'User', avatar_url: '' },
            draft: false,
            state: 'open',
            merged: false,
            base: { ref: 'main' },
            head: { ref: 'f', sha: 'abc' },
            changed_files: 2,
            additions: 10,
            deletions: 3,
            created_at: '2026-12-01T09:00:00Z',
            updated_at: '2026-12-03T09:00:00Z',
            merged_at: null,
            closed_at: null,
          });
        if (url.pathname === '/app/installations/41/access_tokens')
          return json(201, {
            token: 'ghs_scoped',
            expires_at: '2026-12-10T13:00:00Z',
            permissions: { contents: 'read' },
          });
        return json(404, { message: 'Not Found' });
      })();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const octokit = (): GithubClient => new RevoOctokit({ baseUrl, auth: 'ghs_test', request: { retries: 0 } });

  it('getRepository reads the size gate fields', async () => {
    expect(await getRepository(octokit(), { owner: 'o', repo: 'r' })).toEqual({
      id: 7,
      fullName: 'o/r',
      size: 2048,
      defaultBranch: 'main',
      private: true,
    });
    await expect(getRepository(octokit(), { owner: 'o', repo: 'missing' })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('listPullRequestReviews reads every page', async () => {
    expect(await listPullRequestReviews(octokit(), { owner: 'o', repo: 'r' }, 5)).toEqual([
      {
        id: 1,
        user: { login: 'maya-chen', type: 'User' },
        state: 'COMMENTED',
        submittedAt: '2026-12-01T10:00:00Z',
      },
      { id: 2, user: null, state: 'APPROVED', submittedAt: '2026-12-02T10:00:00Z' },
      { id: 3, user: { login: 'jonas-weber', type: 'User' }, state: 'PENDING', submittedAt: null },
    ]);
  });

  it('getPullRequest keeps GitHub updated_at', async () => {
    expect(await getPullRequest(octokit(), { owner: 'o', repo: 'r' }, 5)).toMatchObject({
      updatedAt: '2026-12-03T09:00:00Z',
      additions: 10,
      deletions: 3,
      changedFiles: 2,
    });
  });

  it('installationToken mints a fresh token scoped to one repo and contents: read', async () => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const app = createGithubApp({ appId: 1, privateKey, apiUrl: baseUrl });
    const scope = { repositoryIds: [7], permissions: { contents: 'read' as const } };
    expect(await app.installationToken(41, scope)).toEqual({
      token: 'ghs_scoped',
      expiresAt: '2026-12-10T13:00:00Z',
    });
    await app.installationToken(41, scope);
    const calls = seen.filter((s) => s.path === '/app/installations/41/access_tokens');
    expect(calls).toHaveLength(2);
    expect(calls[0]!.body).toEqual({ repository_ids: [7], permissions: { contents: 'read' } });
    expect(calls[0]!.auth).toMatch(/^bearer /i);
  });
});
