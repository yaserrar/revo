import { generateKeyPairSync } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';
import { databaseName, SCRATCH_DATABASES } from '../../packages/db/src/seed-guard';

/**
 * E2E against a production build (`pnpm --filter @revo/web build` first) and
 * the mock GitHub on 4830, on the scratch database `E2E_DATABASE_URL`
 * (default revo_rate; only the scratch databases of the seed guard, never
 * revo_dev, which holds real data). The web server,
 * the worker the pipeline spec spawns and the e2e helpers all inherit the
 * environment set here (GitHub sign-in, API and App at the mock, whatever the
 * root .env says). The web server always starts here (`next start` on the
 * port of PLAYWRIGHT_BASE_URL, default 3831): a port already taken fails the
 * run instead of sending the suite to another server. The mock is reused when
 * it is already up (it holds no data). Uses the installed Chrome, headless.
 */
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3831';
const PORT = new URL(BASE_URL).port || '3831';

const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgresql://user@localhost:5433/revo_rate';
// An allowlist, like the seed guard: votes, settings and sign-ins land in this database.
const e2eDatabase = databaseName(E2E_DATABASE_URL);
if (e2eDatabase === null || !(SCRATCH_DATABASES as readonly string[]).includes(e2eDatabase)) {
  throw new Error(
    `E2E_DATABASE_URL names ${e2eDatabase ?? 'no database'}, not a scratch database (${SCRATCH_DATABASES.join(', ')}). Use revo_rate.`,
  );
}
process.env.DATABASE_URL = E2E_DATABASE_URL;
process.env.REVO_QUEUE_PREFIX ??= 'revo-e2e';
// The suite obliterates the insights queue under this prefix: never the real one (`revo`).
if (!process.env.REVO_QUEUE_PREFIX.startsWith('revo-e2e')) {
  throw new Error(
    `REVO_QUEUE_PREFIX is ${process.env.REVO_QUEUE_PREFIX}: e2e clears its queues, so it must start with revo-e2e.`,
  );
}
// The demo account is never free-tier limited under e2e, whatever the root .env says.
process.env.REVO_OWNER_ACCOUNTS = 'northwind-labs';
// Sign-in and GitHub API calls go to the mock, even when the root .env points at github.com.
const MOCK_URL = 'http://localhost:4830';
process.env.GITHUB_OAUTH_BASE_URL = MOCK_URL;
process.env.GITHUB_API_URL = MOCK_URL;
// The App is the mock's (id 1, any RSA key): a throwaway key, never the real App's from .env.
process.env.GITHUB_APP_ID = '1';
process.env.GITHUB_APP_PRIVATE_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    channel: 'chrome',
    headless: true,
  },
  webServer: [
    {
      command: `MOCK_WEBHOOK_URL=${BASE_URL}/api/github/webhook ../../tools/mock-github/node_modules/.bin/tsx ../../tools/mock-github/src/main.ts`,
      url: `${MOCK_URL}/health`,
      reuseExistingServer: true,
    },
    {
      command: `REVO_TEST_MODE=1 REVO_ENABLE_DEV_KIT=1 REVIEW_DEBOUNCE_SECONDS=2 APP_URL=${BASE_URL} dotenv -e ../../.env -- next start -p ${PORT}`,
      url: `${BASE_URL}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
