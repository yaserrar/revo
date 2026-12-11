import { describe, expect, it } from 'vitest';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  digestTransportConfig,
  githubApiUrl,
  githubConfig,
  loadEnv,
  scanEnv,
  scanFixtureDir,
  serviceUrl,
} from '../src/env';

const base = {
  DATABASE_URL: 'postgresql://localhost/revo',
  REDIS_URL: 'redis://localhost:6379/7',
  GITHUB_APP_ID: '1',
  GITHUB_APP_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----',
  // A local run against the mock GitHub (the fake engine is refused with the real one).
  GITHUB_API_URL: 'http://localhost:4830',
};

describe('loadEnv', () => {
  it('treats an empty REVO_ENGINE (env files, Compose) as unset', () => {
    expect(loadEnv({ ...base, REVO_ENGINE: '' }).REVO_ENGINE).toBe('fake');
    expect(loadEnv({ ...base, REVO_ENGINE: '', ANTHROPIC_API_KEY: 'sk-ant-x' }).REVO_ENGINE).toBe('claude');
  });

  it('defaults to the fake engine without a Claude key', () => {
    expect(loadEnv(base)).toMatchObject({
      REVO_ENGINE: 'fake',
      REVIEW_DEBOUNCE_SECONDS: 90,
      WORKER_CONCURRENCY: 2,
      REVO_QUEUE_PREFIX: 'revo',
    });
  });

  it('reads the free tier, owner accounts and subscription switch, blanks as defaults', () => {
    expect(loadEnv(base)).toMatchObject({
      FREE_REVIEWS_PER_MONTH: 20,
      FREE_MONTHLY_CAP_USD: 50,
      REVO_OWNER_ACCOUNTS: [],
      REVO_ALLOW_CLAUDE_SUBSCRIPTION: false,
    });
    expect(
      loadEnv({ ...base, FREE_REVIEWS_PER_MONTH: '', FREE_MONTHLY_CAP_USD: ' ', REVO_OWNER_ACCOUNTS: '' }),
    ).toMatchObject({ FREE_REVIEWS_PER_MONTH: 20, FREE_MONTHLY_CAP_USD: 50, REVO_OWNER_ACCOUNTS: [] });
    expect(
      loadEnv({
        ...base,
        FREE_REVIEWS_PER_MONTH: '5',
        FREE_MONTHLY_CAP_USD: '12.5',
        REVO_OWNER_ACCOUNTS: 'YaSerrar, acme',
        REVO_ALLOW_CLAUDE_SUBSCRIPTION: '1',
      }),
    ).toMatchObject({
      FREE_REVIEWS_PER_MONTH: 5,
      FREE_MONTHLY_CAP_USD: 12.5,
      REVO_OWNER_ACCOUNTS: ['yaserrar', 'acme'],
      REVO_ALLOW_CLAUDE_SUBSCRIPTION: true,
    });
    expect(() => loadEnv({ ...base, FREE_REVIEWS_PER_MONTH: 'many' })).toThrow(/FREE_REVIEWS_PER_MONTH/);
    expect(() => loadEnv({ ...base, FREE_REVIEWS_PER_MONTH: '1.5' })).toThrow(/FREE_REVIEWS_PER_MONTH/);
  });

  it('treats an empty queue prefix as the default', () => {
    expect(loadEnv({ ...base, REVO_QUEUE_PREFIX: '' }).REVO_QUEUE_PREFIX).toBe('revo');
  });

  it('uses Claude when a key is set', () => {
    expect(loadEnv({ ...base, ANTHROPIC_API_KEY: 'k' }).REVO_ENGINE).toBe('claude');
  });

  it('lists every missing variable', () => {
    expect(() => loadEnv({ REVO_ENGINE: 'claude' })).toThrow(
      /DATABASE_URL[\s\S]*REDIS_URL[\s\S]*GITHUB_APP_ID[\s\S]*GITHUB_APP_PRIVATE_KEY/,
    );
  });

  it('refuses the fake engine with the real GitHub unless in test mode', () => {
    const real = { ...base, GITHUB_API_URL: undefined };
    expect(() => loadEnv(real)).toThrow(/REVO_ENGINE: the fake engine is refused with the real GitHub/);
    expect(() => loadEnv({ ...real, REVO_ENGINE: 'fake' })).toThrow(/refused with the real GitHub/);
    expect(loadEnv({ ...real, REVO_TEST_MODE: '1' }).REVO_ENGINE).toBe('fake');
    expect(loadEnv({ ...real, ANTHROPIC_API_KEY: 'sk-ant-x' }).REVO_ENGINE).toBe('claude');
    // Production ignores a non-local mock URL, so it counts as the real GitHub.
    const prod = { ...base, NODE_ENV: 'production' };
    expect(() => loadEnv(prod)).toThrow(/refused with the real GitHub/);
    expect(loadEnv({ ...prod, REVO_TEST_MODE: '1' }).REVO_ENGINE).toBe('fake');
  });

  it('requires a key for the Claude engine', () => {
    expect(() => loadEnv({ ...base, REVO_ENGINE: 'claude' })).toThrow(/ANTHROPIC_API_KEY/);
  });
});

describe('GitHub settings', () => {
  it('honours the mock URL outside production only', () => {
    expect(githubApiUrl(loadEnv({ ...base, GITHUB_API_URL: 'http://localhost:4830/' }))).toBe(
      'http://localhost:4830',
    );
    const prod = {
      ...base,
      NODE_ENV: 'production',
      ANTHROPIC_API_KEY: 'sk-ant-x',
      GITHUB_API_URL: 'http://localhost:4830',
    };
    expect(githubApiUrl(loadEnv(prod))).toBe('https://api.github.com');
    expect(githubApiUrl(loadEnv({ ...prod, REVO_TEST_MODE: '1' }))).toBe('http://localhost:4830');
    expect(githubApiUrl(loadEnv({ ...prod, REVO_TEST_MODE: '1', GITHUB_API_URL: 'http://evil.test' }))).toBe(
      'https://api.github.com',
    );
  });

  it('unescapes the private key', () => {
    expect(githubConfig(loadEnv(base))).toMatchObject({
      appId: 1,
      privateKey: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
    });
  });
});

describe('repo insights settings', () => {
  it('defaults: one insights job at a time, 300 MB, 2 minutes, public services, log transport', () => {
    const env = loadEnv(base);
    expect(env).toMatchObject({
      INSIGHTS_CONCURRENCY: 1,
      SCAN_MAX_REPO_MB: 300,
      SCAN_TIMEOUT_MS: 120_000,
      DIGEST_TRANSPORT: 'log',
      DIGEST_FROM: 'Revo <digest@localhost>',
      DIGEST_LOG_DIR: join(tmpdir(), 'revo-digests'),
    });
    expect(scanEnv(env)).toEqual({
      maxRepoMb: 300,
      timeoutMs: 120_000,
      osvApiUrl: 'https://api.osv.dev',
      npmRegistryUrl: 'https://registry.npmjs.org',
      pypiUrl: 'https://pypi.org',
    });
    expect(digestTransportConfig(env)).toEqual({
      kind: 'log',
      dir: join(tmpdir(), 'revo-digests'),
      from: 'Revo <digest@localhost>',
    });
  });

  it('reads the knobs, blanks as defaults, and bounds the concurrency', () => {
    expect(
      loadEnv({
        ...base,
        INSIGHTS_CONCURRENCY: '3',
        SCAN_MAX_REPO_MB: '',
        SCAN_TIMEOUT_MS: '60000',
        DIGEST_LOG_DIR: '/tmp/d',
      }),
    ).toMatchObject({
      INSIGHTS_CONCURRENCY: 3,
      SCAN_MAX_REPO_MB: 300,
      SCAN_TIMEOUT_MS: 60_000,
      DIGEST_LOG_DIR: '/tmp/d',
    });
    expect(() => loadEnv({ ...base, INSIGHTS_CONCURRENCY: '5' })).toThrow(/INSIGHTS_CONCURRENCY/);
    expect(() => loadEnv({ ...base, INSIGHTS_CONCURRENCY: '0' })).toThrow(/INSIGHTS_CONCURRENCY/);
  });

  it('sends by SMTP when SMTP_URL is set, and refuses smtp without it', () => {
    const smtp = loadEnv({ ...base, SMTP_URL: 'smtp://localhost:2525', DIGEST_FROM: 'Revo <d@x.test>' });
    expect(digestTransportConfig(smtp)).toEqual({
      kind: 'smtp',
      smtpUrl: 'smtp://localhost:2525',
      from: 'Revo <d@x.test>',
    });
    expect(
      loadEnv({ ...base, SMTP_URL: 'smtp://localhost:2525', DIGEST_TRANSPORT: 'log' }).DIGEST_TRANSPORT,
    ).toBe('log');
    expect(() => loadEnv({ ...base, DIGEST_TRANSPORT: 'smtp' })).toThrow(/SMTP_URL/);
  });

  it('honours service and fixture overrides like the GitHub one', () => {
    const dev = loadEnv({
      ...base,
      OSV_API_URL: 'http://localhost:4830/osv/',
      SCAN_FIXTURE_DIR: '/tmp/fixture',
    });
    expect(scanEnv(dev).osvApiUrl).toBe('http://localhost:4830/osv');
    expect(scanFixtureDir(dev)).toBe('/tmp/fixture');
    const prod = { NODE_ENV: 'production' as const, REVO_TEST_MODE: false };
    expect(serviceUrl(prod, 'http://localhost:4830/osv', 'https://api.osv.dev')).toBe('https://api.osv.dev');
    expect(
      serviceUrl({ ...prod, REVO_TEST_MODE: true }, 'http://localhost:4830/osv', 'https://api.osv.dev'),
    ).toBe('http://localhost:4830/osv');
    expect(serviceUrl({ ...prod, REVO_TEST_MODE: true }, 'http://evil.test/osv', 'https://api.osv.dev')).toBe(
      'https://api.osv.dev',
    );
    expect(scanFixtureDir({ ...prod, SCAN_FIXTURE_DIR: '/tmp/fixture' })).toBeUndefined();
    expect(scanFixtureDir({ ...prod, REVO_TEST_MODE: true, SCAN_FIXTURE_DIR: '/tmp/fixture' })).toBe(
      '/tmp/fixture',
    );
  });
});
