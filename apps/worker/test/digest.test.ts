import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Queue, type Job } from 'bullmq';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMockGithubServer } from '@revo/mock-github';
import {
  decodeUnsubscribeEmail,
  digestUnsubscribeMessage,
  INSIGHTS_QUEUE,
  insightsJobIdPrefix,
} from '@revo/shared';
import { createSigner } from '@revo/shared/secret-box';
import { deliveryError, runDigestJob, type DigestDeps, type DigestJobPayload } from '../src/digest/send';
import { SlackRefusedError } from '../src/digest/slack';
import { isoWeekday, runDigestTick } from '../src/digest/tick';
import { createDigestTransport } from '../src/digest/transport';
import { isRetryable } from '../src/insights/errors';
import { createInsightsWorker } from '../src/insights-worker';
import { bullConnection } from '../src/redis';
import { createWorld, TEST_DATABASE_URL, testSecrets, type World } from './world';

const REDIS_URL = process.env.REDIS_URL;
const APP_URL = 'https://revo.example.com';
/** Monday 2026-12-07, 09:00 UTC: ISO week 2026-W50; the digest covers Nov 30 – Dec 6. */
const MONDAY = new Date('2026-12-07T09:00:00Z');
const WEEK = '2026-W50';
const RECIPIENT = 'maya@acme.example';

describe('isoWeekday', () => {
  it('numbers Monday 1 to Sunday 7 in UTC', () => {
    expect(isoWeekday(MONDAY)).toBe(1);
    expect(isoWeekday(new Date('2026-12-13T23:59:00Z'))).toBe(7);
    expect(isoWeekday(new Date('2026-12-13T23:59:00-05:00'))).toBe(1);
  });
});

describe('deliveryError', () => {
  it('words SMTP refusals and cuts long texts', () => {
    const smtp = Object.assign(new Error('Message failed'), {
      responseCode: 550,
      response: '550 No such user',
    });
    expect(deliveryError(smtp)).toBe('The mail server refused the message: 550 No such user');
    expect(deliveryError(new SlackRefusedError(404))).toMatch(/^Slack refused the digest \(HTTP 404\)/);
    expect(deliveryError(new Error('x'.repeat(500)))).toHaveLength(300);
  });
});

describe.runIf(Boolean(TEST_DATABASE_URL && REDIS_URL))(
  'weekly digest (revo_test, Redis db 7, mock Slack)',
  () => {
    let world: World;
    let queue: Queue;
    let slackBase = '';
    let logDir = '';
    const mock = createMockGithubServer({ baseUrl: 'http://localhost' });
    const prefix = `revo-test-${randomBytes(4).toString('hex')}`;
    const signer = createSigner({ authSecret: 'worker-digest-test-secret' });

    beforeAll(async () => {
      world = await createWorld();
      await new Promise<void>((resolve) => mock.server.listen(0, resolve));
      slackBase = `http://localhost:${(mock.server.address() as AddressInfo).port}`;
      queue = new Queue(INSIGHTS_QUEUE, { connection: bullConnection(REDIS_URL!), prefix });
      await queue.waitUntilReady();
      await seedWindow();
    });
    afterAll(async () => {
      await queue.obliterate({ force: true });
      await queue.close();
      await new Promise<void>((resolve) => mock.server.close(() => resolve()));
      await world.close();
    });
    beforeEach(async () => {
      logDir = mkdtempSync(join(tmpdir(), 'revo-digest-test-'));
      await queue.obliterate({ force: true });
      await world.prisma.digestDelivery.deleteMany({ where: { repoId: world.repo.id } });
      await world.prisma.repoDigest.deleteMany({ where: { repoId: world.repo.id } });
      return () => rmSync(logDir, { recursive: true, force: true });
    });

    /** One PR reviewed on Sat Dec 5 (in the window) and one reviewed on Mon Dec 7 (today, outside it). */
    async function seedWindow() {
      const review = async (number: number, at: string, title: string) => {
        const pr = await world.prisma.pullRequest.create({
          data: {
            repoId: world.repo.id,
            number,
            title: `PR ${number}`,
            author: 'dana',
            baseRef: 'main',
            headRef: `b${number}`,
            headSha: String(number).padStart(40, '0'),
            url: `https://github.com/acme/shop/pull/${number}`,
            openedAt: new Date(at),
          },
        });
        await world.prisma.review.create({
          data: {
            pullRequestId: pr.id,
            repoId: world.repo.id,
            headSha: pr.headSha,
            model: 'claude-sonnet-5-5',
            status: 'done',
            score: 70,
            passed: true,
            createdAt: new Date(at),
            findings: {
              create: {
                index: 0,
                category: 'bug',
                severity: 'major',
                file: 'src/orders.ts',
                lineStart: 4,
                lineEnd: 5,
                title,
                explanation: 'The discount is taken after tax.',
                suggestion: 'Subtract the discount before tax.',
                snippet: 'return roundCents(withTax - discount);',
                confidence: 0.9,
                verified: true,
              },
            },
          },
        });
      };
      await review(1, '2026-12-05T10:00:00Z', 'Discount applied after tax');
      await review(2, '2026-12-07T08:00:00Z', 'SQL built from user input');
    }

    const digestDeps = (digest: Partial<DigestDeps> = {}) => ({
      prisma: world.prisma,
      http: fetch,
      log: world.deps().log,
      appUrl: APP_URL,
      digest: {
        transport: createDigestTransport({ kind: 'log', dir: logDir, from: 'Revo <digest@localhost>' }),
        secrets: testSecrets,
        signer,
        allowLocalSlack: true,
        ...digest,
      },
    });

    const weekly: () => DigestJobPayload = () => ({
      kind: 'digest',
      repoId: world.repo.id,
      repoGithubId: world.repoGithubId,
      week: WEEK,
    });

    const saveDigest = (data: {
      channel: 'email' | 'slack';
      recipients?: string[];
      slackWebhookEnc?: string;
    }) =>
      world.prisma.repoDigest.create({ data: { repoId: world.repo.id, enabled: true, weekday: 1, ...data } });

    const logFiles = () => readdirSync(logDir).sort();
    const myJobs = async () =>
      (await queue.getJobs(['waiting', 'delayed', 'prioritized'])).filter((j) =>
        j.id?.startsWith(insightsJobIdPrefix(world.repoGithubId)),
      );

    it('queues the weekly digest from 08:00 UTC on its weekday, under one id per week', async () => {
      await saveDigest({ channel: 'email', recipients: [RECIPIENT] });
      const deps = { prisma: world.prisma, queue, log: world.deps().log };

      await runDigestTick(deps, new Date('2026-12-07T07:00:00Z'));
      await runDigestTick(deps, new Date('2026-12-08T09:00:00Z'));
      expect(await myJobs()).toEqual([]);

      await runDigestTick(deps, MONDAY);
      await runDigestTick(deps, new Date('2026-12-07T10:00:00Z'));
      const jobs = await myJobs();
      expect(jobs.map((j) => [j.id, j.name, j.data])).toEqual([
        [`insights-${world.repoGithubId}-digest-${WEEK}`, 'digest', weekly()],
      ]);

      // Nowhere to send (the last address unsubscribed): nothing is queued.
      await queue.obliterate({ force: true });
      await world.prisma.repoDigest.update({ where: { repoId: world.repo.id }, data: { recipients: [] } });
      await runDigestTick(deps, MONDAY);
      expect(await myJobs()).toEqual([]);
    });

    it('writes one log file for the week through the worker, and nothing on the next tick', async () => {
      await saveDigest({ channel: 'email', recipients: [RECIPIENT] });
      const deps = { prisma: world.prisma, queue, log: world.deps().log };
      await runDigestTick(deps, MONDAY);
      const [job] = await myJobs();
      expect(job).toBeDefined();
      // The tick reads every repo in revo_test: drop digests of other suites' repos before the worker runs.
      for (const other of await queue.getJobs(['waiting', 'delayed', 'prioritized']))
        if (other.id !== job!.id) await other.remove();

      const worker = createInsightsWorker(
        {
          ...world.deps(),
          ...digestDeps(),
          queue,
          checkout: async () => {
            throw new Error('no scan in this test');
          },
          scanEnv: { maxRepoMb: 1, timeoutMs: 1000, osvApiUrl: '', npmRegistryUrl: '', pypiUrl: '' },
        },
        { connection: bullConnection(REDIS_URL!), prefix, concurrency: 1 },
      );
      const done = new Promise<Job>((resolve, reject) => {
        worker.on('completed', resolve);
        worker.on('failed', (_job, err) => reject(err));
      });
      try {
        expect((await done).returnvalue).toMatchObject({ status: 'sent', channel: 'email', delivered: 1 });
      } finally {
        await worker.close();
      }

      const files = logFiles();
      expect(files).toHaveLength(1);
      expect(files[0]).toMatch(
        new RegExp(`^${WEEK}-${world.repo.fullName.replace('/', '-')}-email-\\d{8}T\\d{9}Z\\.json$`),
      );
      const mail = JSON.parse(readFileSync(join(logDir, files[0]!), 'utf8')) as Record<string, unknown>;
      expect(mail).toMatchObject({ from: 'Revo <digest@localhost>', to: RECIPIENT });
      expect(Object.keys(mail).sort()).toEqual(['from', 'html', 'slack', 'subject', 'text', 'to']);

      // The unsubscribe link is signed for this address and repo.
      const link = new URL(/Unsubscribe: (\S+)/.exec(mail.text as string)![1]!);
      expect(link.origin + link.pathname).toBe(`${APP_URL}/digest/unsubscribe`);
      expect(link.searchParams.get('r')).toBe(world.repo.id);
      expect(decodeUnsubscribeEmail(link.searchParams.get('e')!)).toBe(RECIPIENT);
      expect(
        signer.verify(digestUnsubscribeMessage(world.repo.id, RECIPIENT), link.searchParams.get('t')!),
      ).toBe(true);

      const deliveries = await world.prisma.digestDelivery.findMany({ where: { repoId: world.repo.id } });
      expect(deliveries).toMatchObject([
        { kind: 'weekly', week: WEEK, channel: 'email', status: 'sent', error: null },
      ]);
      const settings = await world.prisma.repoDigest.findUniqueOrThrow({ where: { repoId: world.repo.id } });
      expect(settings.lastSentAt).not.toBeNull();
      expect(settings.lastError).toBeNull();

      // Later ticks of the week queue nothing, and a stray job of the week sends nothing.
      await runDigestTick(deps, new Date('2026-12-07T11:00:00Z'));
      expect(await myJobs()).toEqual([]);
      expect(await runDigestJob(weekly(), digestDeps(), MONDAY)).toEqual({
        status: 'skipped',
        reason: 'this week was already sent',
      });
      expect(logFiles()).toHaveLength(1);
    });

    it('covers the 7 complete UTC days ending yesterday', async () => {
      await saveDigest({ channel: 'email', recipients: [RECIPIENT] });
      await runDigestJob(weekly(), digestDeps(), MONDAY);
      const mail = JSON.parse(readFileSync(join(logDir, logFiles()[0]!), 'utf8')) as {
        subject: string;
        text: string;
      };
      // PR 1 (reviewed Dec 5) counts; PR 2 (reviewed this morning) waits for next week's digest.
      expect(mail.subject).toBe('shop: Revo raised 1 problem, 0 fixed by a later push (Nov 30 – Dec 6)');
      expect(mail.text).toContain(`${APP_URL}/repos/${world.repo.id}?range=7d`);
    });

    it('sends a test to any address, without an unsubscribe link or touching the weekly status', async () => {
      await saveDigest({ channel: 'email', recipients: [RECIPIENT] });
      const result = await runDigestJob(
        { ...weekly(), test: { email: 'lead@acme.example', requestedByUserId: 'u1' } },
        digestDeps(),
        MONDAY,
      );
      expect(result).toMatchObject({ status: 'sent', delivered: 1 });
      const mail = JSON.parse(readFileSync(join(logDir, logFiles()[0]!), 'utf8')) as {
        to: string;
        text: string;
      };
      expect(mail.to).toBe('lead@acme.example');
      expect(mail.text).not.toContain('Unsubscribe');
      expect(await world.prisma.digestDelivery.findMany({ where: { repoId: world.repo.id } })).toMatchObject([
        { kind: 'test', status: 'sent' },
      ]);
      const settings = await world.prisma.repoDigest.findUniqueOrThrow({ where: { repoId: world.repo.id } });
      expect(settings.lastSentAt).toBeNull();
    });

    it('refuses to email the list without a signing key, and stores why', async () => {
      await saveDigest({ channel: 'email', recipients: [RECIPIENT] });
      const err = await runDigestJob(weekly(), digestDeps({ signer: null }), MONDAY).catch((e: unknown) => e);
      expect(isRetryable(err)).toBe(false);
      expect(logFiles()).toEqual([]);
      const settings = await world.prisma.repoDigest.findUniqueOrThrow({ where: { repoId: world.repo.id } });
      expect(settings.lastError).toMatch(/sign their unsubscribe links/);
    });

    it('posts a Slack digest once to the webhook, and records failures with a retry decision', async () => {
      const hook = `/slack/hooks/T000/B000/${randomBytes(4).toString('hex')}`;
      await saveDigest({ channel: 'slack', slackWebhookEnc: testSecrets.encrypt(`${slackBase}${hook}`) });
      const posts = async () =>
        (
          (await (await fetch(`${slackBase}/__mock/slack`)).json()) as {
            path: string;
            body: { text: string };
          }[]
        ).filter((p) => p.path === hook);
      const setFailure = (status: number) =>
        fetch(`${slackBase}/__mock/slack`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ status }),
        });

      // A refused webhook fails at once; an outage is retried.
      await setFailure(404);
      const refused = await runDigestJob(weekly(), digestDeps(), MONDAY).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(SlackRefusedError);
      expect(isRetryable(refused)).toBe(false);
      await setFailure(503);
      const down = await runDigestJob(weekly(), digestDeps(), MONDAY).catch((e: unknown) => e);
      expect(isRetryable(down)).toBe(true);
      expect(await posts()).toEqual([]);
      const failed = await world.prisma.digestDelivery.findMany({
        where: { repoId: world.repo.id },
        orderBy: { createdAt: 'asc' },
      });
      expect(failed.map((d) => [d.kind, d.channel, d.status])).toEqual([
        ['weekly', 'slack', 'failed'],
        ['weekly', 'slack', 'failed'],
      ]);
      expect(failed[0]!.error).toMatch(/^Slack refused the digest \(HTTP 404\)/);
      expect(failed[1]!.error).toBe('Slack is unavailable (HTTP 503); trying again later.');
      for (const d of failed) expect(d.error).not.toContain(slackBase);

      // Then it goes through, once, whatever retries follow.
      expect(await runDigestJob(weekly(), digestDeps(), MONDAY)).toMatchObject({
        status: 'sent',
        channel: 'slack',
      });
      expect(await runDigestJob(weekly(), digestDeps(), MONDAY)).toMatchObject({ status: 'skipped' });
      const received = await posts();
      expect(received).toHaveLength(1);
      expect(received[0]!.body.text).toBe(
        `${world.repo.fullName}: Revo raised 1 problem, 0 fixed by a later push (Nov 30 – Dec 6)`,
      );
      expect(logFiles()).toEqual([]);
      const settings = await world.prisma.repoDigest.findUniqueOrThrow({ where: { repoId: world.repo.id } });
      expect(settings.lastError).toBeNull();
      expect(settings.lastSentAt).not.toBeNull();
    });

    it('tries a failed weekly digest again on the next tick, and sends it once', async () => {
      const hook = `/slack/hooks/T000/B000/${randomBytes(4).toString('hex')}`;
      await saveDigest({ channel: 'slack', slackWebhookEnc: testSecrets.encrypt(`${slackBase}${hook}`) });
      const deps = { prisma: world.prisma, queue, log: world.deps().log };
      const jobId = `insights-${world.repoGithubId}-digest-${WEEK}`;
      const tick = async (at: string) => {
        await runDigestTick(deps, new Date(at));
        // The tick reads every repo in revo_test: drop digests of other suites' repos.
        for (const other of await queue.getJobs(['waiting', 'delayed', 'prioritized']))
          if (other.id !== jobId) await other.remove();
      };
      const worker = createInsightsWorker(
        {
          ...world.deps(),
          ...digestDeps(),
          queue,
          checkout: async () => {
            throw new Error('no scan in this test');
          },
          scanEnv: { maxRepoMb: 1, timeoutMs: 1000, osvApiUrl: '', npmRegistryUrl: '', pypiUrl: '' },
        },
        { connection: bullConnection(REDIS_URL!), prefix, concurrency: 1 },
      );
      const next = (event: 'completed' | 'failed') =>
        new Promise<void>((resolve) => worker.once(event, () => resolve()));
      try {
        // Slack refuses the 09:00 attempt: the job fails for good (one attempt).
        await fetch(`${slackBase}/__mock/slack`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ status: 404 }),
        });
        const failed = next('failed');
        await tick('2026-12-07T09:00:00Z');
        await failed;
        expect(await queue.getJobState(jobId)).toBe('failed');

        // The 10:00 tick queues the same id again, and this time it goes through.
        const completed = next('completed');
        await tick('2026-12-07T10:00:00Z');
        await completed;
        expect(await queue.getJobState(jobId)).toBe('completed');
      } finally {
        await worker.close();
      }
      const posts = ((await (await fetch(`${slackBase}/__mock/slack`)).json()) as { path: string }[]).filter(
        (p) => p.path === hook,
      );
      expect(posts).toHaveLength(1);
      const deliveries = await world.prisma.digestDelivery.findMany({
        where: { repoId: world.repo.id },
        orderBy: { createdAt: 'asc' },
      });
      expect(deliveries.map((d) => d.status)).toEqual(['failed', 'sent']);

      // A sent week queues nothing more.
      await tick('2026-12-07T11:00:00Z');
      expect(await myJobs()).toEqual([]);
    });

    it('refuses a saved webhook that is not Slack', async () => {
      await saveDigest({
        channel: 'slack',
        slackWebhookEnc: testSecrets.encrypt('https://evil.example/hook'),
      });
      const err = await runDigestJob(weekly(), digestDeps(), MONDAY).catch((e: unknown) => e);
      expect(isRetryable(err)).toBe(false);
      expect((err as Error).message).toMatch(/not a Slack incoming-webhook URL/);
    });

    it('skips a digest turned off after it was queued, and a repo that is gone', async () => {
      await world.prisma.repoDigest.create({
        data: { repoId: world.repo.id, enabled: false, channel: 'email', recipients: [RECIPIENT] },
      });
      expect(await runDigestJob(weekly(), digestDeps(), MONDAY)).toEqual({
        status: 'skipped',
        reason: 'the digest is turned off',
      });
      expect(await runDigestJob({ ...weekly(), repoId: 'gone' }, digestDeps(), MONDAY)).toMatchObject({
        status: 'skipped',
      });
      expect(await world.prisma.digestDelivery.count({ where: { repoId: world.repo.id } })).toBe(0);
    });
  },
);
