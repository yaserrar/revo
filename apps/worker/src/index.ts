/**
 * Revo worker: consumes the "reviews" queue (spec section 4) and the
 * "insights" queue (repo-insights spec 4.2, 4.5, 4.9). Validates the
 * environment, checks Postgres and Redis, then processes review jobs with
 * WORKER_CONCURRENCY in parallel and insights jobs (snapshots, scans, flow
 * syncs, digests) with INSIGHTS_CONCURRENCY, keeps the two insights
 * schedulers (03:00 UTC daily, hourly digests), prunes old rows every 6
 * hours, and reads GitHub feedback (reactions, resolved threads) every 10
 * minutes. SIGINT/SIGTERM stop taking jobs, let the running ones finish, and
 * close every connection.
 */
import { Queue } from 'bullmq';
import { createPrismaClient, pruneFreeTierUsage, pruneRepoSnapshots, pruneWebhookDeliveries } from '@revo/db';
import { createGithubApp } from '@revo/github';
import { INSIGHTS_QUEUE, REVIEW_QUEUE } from '@revo/shared';
import { createSigner } from '@revo/shared/secret-box';
import { createDigestTransport } from './digest/transport';
import { createAccountEngines, createEngine, createSubscriptionEngine } from './engines';
import { digestTransportConfig, githubConfig, loadEnv, scanEnv, scanFixtureDir } from './env';
import { startHeartbeat, workersHealthy } from './heartbeat';
import { upsertInsightsSchedulers } from './insights/schedulers';
import { createInsightsWorker } from './insights-worker';
import { createLogger } from './logger';
import { bullConnection } from './redis';
import { aiAccessConfig } from './review/ai-access';
import { FEEDBACK_SWEEP_EVERY_MS } from './review/feedback';
import { sweepFeedback } from './review/track';
import { createGitCheckout } from './scan/checkout';
import { createReviewWorker } from './worker';

const PRUNE_EVERY_MS = 6 * 3600_000;

async function main() {
  const env = loadEnv();
  const log = createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development');
  const prisma = createPrismaClient({ connectionString: env.DATABASE_URL });
  await prisma.$queryRaw`SELECT 1`;

  const github = githubConfig(env);
  const ai = aiAccessConfig(env);
  if (!ai.secrets)
    log.warn(
      'TOKEN_ENCRYPTION_KEY and AUTH_SECRET are unset: reviews of accounts with their own API key will fail',
    );
  if (env.REVO_ALLOW_CLAUDE_SUBSCRIPTION)
    log.info(
      'REVO_ALLOW_CLAUDE_SUBSCRIPTION is on: accounts set to the Claude subscription run through Claude Code on this machine (sign in with `claude`, then /login)',
    );
  const githubApp = createGithubApp(github);
  const connection = bullConnection(env.REDIS_URL);
  const worker = createReviewWorker(
    {
      prisma,
      github: githubApp,
      engine: createEngine(env, log),
      accountEngine: createAccountEngines(env, log),
      ...(env.REVO_ALLOW_CLAUDE_SUBSCRIPTION
        ? { subscriptionEngine: createSubscriptionEngine(env, log) }
        : {}),
      ai,
      log,
      appUrl: env.APP_URL,
    },
    {
      connection,
      prefix: env.REVO_QUEUE_PREFIX,
      concurrency: env.WORKER_CONCURRENCY,
    },
  );

  // Repo insights: the ticks add repo jobs to the same queue the worker consumes.
  const insightsQueue = new Queue(INSIGHTS_QUEUE, { connection, prefix: env.REVO_QUEUE_PREFIX });
  const digestTransport = createDigestTransport(digestTransportConfig(env), {
    onWrite: (file) => log.info({ file }, 'digest email written to a file (DIGEST_TRANSPORT=log)'),
  });
  const insightsWorker = createInsightsWorker(
    {
      prisma,
      github: githubApp,
      queue: insightsQueue,
      checkout: createGitCheckout({
        github: githubApp,
        apiUrl: github.apiUrl,
        maxRepoMb: env.SCAN_MAX_REPO_MB,
        timeoutMs: env.SCAN_TIMEOUT_MS,
        log,
        fixtureDir: scanFixtureDir(env),
      }),
      http: fetch,
      scanEnv: scanEnv(env),
      digest: {
        transport: digestTransport,
        secrets: ai.secrets,
        signer: env.AUTH_SECRET ? createSigner({ authSecret: env.AUTH_SECRET }) : null,
        allowLocalSlack: env.NODE_ENV !== 'production' || env.REVO_TEST_MODE,
      },
      log,
      appUrl: env.APP_URL,
    },
    { connection, prefix: env.REVO_QUEUE_PREFIX, concurrency: env.INSIGHTS_CONCURRENCY },
  );
  await Promise.all([worker.waitUntilReady(), insightsWorker.waitUntilReady()]);
  await upsertInsightsSchedulers(insightsQueue);
  if (env.REVO_ENGINE === 'fake' && env.NODE_ENV === 'production')
    log.warn('REVO_TEST_MODE: the fake engine simulates reviews, nothing is done by Claude');
  log.info(
    {
      engine: env.REVO_ENGINE,
      queue: REVIEW_QUEUE,
      prefix: env.REVO_QUEUE_PREFIX,
      concurrency: env.WORKER_CONCURRENCY,
      insightsQueue: INSIGHTS_QUEUE,
      insightsConcurrency: env.INSIGHTS_CONCURRENCY,
      digestTransport: digestTransport.kind,
      githubApi: github.apiUrl,
      freeReviewsPerMonth: ai.freeReviewsPerMonth,
      freeMonthlyCapUsd: ai.freeMonthlyCapUsd,
      ownerAccounts: ai.ownerAccounts.length,
      subscription: ai.allowSubscription,
    },
    'worker ready',
  );

  let stopping = false;
  const stopHeartbeat = startHeartbeat(
    workersHealthy([worker, insightsWorker], () => prisma.$queryRaw`SELECT 1`),
  );

  // Retention (spec 14): the webhook log keeps 30 days, the free-tier ledger this month and the last,
  // repo snapshots 400 days. Several workers pruning at once is harmless.
  const prune = () =>
    Promise.all([
      pruneWebhookDeliveries(prisma)
        .then((count) => count > 0 && log.info({ count }, 'old webhook deliveries pruned'))
        .catch((err: unknown) =>
          log.warn({ err: err instanceof Error ? err.message : String(err) }, 'webhook prune failed'),
        ),
      pruneFreeTierUsage(prisma)
        .then((count) => count > 0 && log.info({ count }, 'old free-tier usage pruned'))
        .catch((err: unknown) =>
          log.warn({ err: err instanceof Error ? err.message : String(err) }, 'free-tier prune failed'),
        ),
      pruneRepoSnapshots(prisma)
        .then((count) => count > 0 && log.info({ count }, 'old repo snapshots pruned'))
        .catch((err: unknown) =>
          log.warn({ err: err instanceof Error ? err.message : String(err) }, 'snapshot prune failed'),
        ),
    ]);
  void prune();
  const pruneTimer = setInterval(() => void prune(), PRUNE_EVERY_MS);
  pruneTimer.unref();

  // 👍/👎 on Revo's inline comments and resolved threads (GitHub sends no webhook for reactions).
  let sweeping = false;
  const sweep = async () => {
    if (sweeping || stopping) return;
    sweeping = true;
    try {
      const result = await sweepFeedback({ prisma, github: githubApp, log });
      if (result.synced > 0) log.info(result, 'GitHub feedback read');
    } catch (err) {
      log.warn({ err: err instanceof Error ? err.message : String(err) }, 'feedback sweep failed');
    } finally {
      sweeping = false;
    }
  };
  const sweepTimer = setInterval(() => void sweep(), FEEDBACK_SWEEP_EVERY_MS);
  sweepTimer.unref();

  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    stopHeartbeat();
    clearInterval(pruneTimer);
    clearInterval(sweepTimer);
    log.info({ signal }, 'worker stopping; waiting for running reviews and insights jobs');
    await Promise.all([worker.close(), insightsWorker.close()]);
    await insightsQueue.close();
    digestTransport.close();
    await prisma.$disconnect();
    log.info('worker stopped');
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
