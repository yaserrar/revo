import { Queue } from 'bullmq';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { digestUnsubscribeMessage, digestUnsubscribeUrl, INSIGHTS_QUEUE } from '@revo/shared';
import { createSigner } from '@revo/shared/secret-box';
import { signIn } from './support/pull-request';
import { rootEnv } from './support/services';

/**
 * Code health tab and weekly digest (repo-insights spec W2-G: 4.3, 4.4, 4.8,
 * 4.9, 4.5 "Refresh now") on the seeded northwind-labs data of the scratch
 * database. Signed in as maya-chen (admin everywhere). Every digest change is
 * put back, and the insights jobs "Refresh now" queued are removed at the end.
 */

type RepoRow = { id: string; fullName: string };
type DigestSettings = { enabled: boolean; channel: 'email' | 'slack'; recipients: string[]; weekday: number };

const repoIds: Record<'storefront' | 'api' | 'mobile', string> = { storefront: '', api: '', mobile: '' };
const queuedJobIds: string[] = [];
let originalDigest: DigestSettings | null = null;

const healthUrl = (repo: keyof typeof repoIds) => `/repos/${repoIds[repo]}?tab=health`;
const settingsUrl = () => `/repos/${repoIds.storefront}?tab=settings#digest`;

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function digestOf(request: APIRequestContext): Promise<DigestSettings> {
  const res = await request.get(`/api/repos/${repoIds.storefront}/digest`);
  expect(res.ok()).toBe(true);
  const { enabled, channel, recipients, weekday } = (await res.json()) as DigestSettings;
  return { enabled, channel, recipients, weekday };
}

async function putDigest(request: APIRequestContext, body: DigestSettings) {
  const res = await request.put(`/api/repos/${repoIds.storefront}/digest`, { data: body });
  expect(res.ok()).toBe(true);
}

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await signIn(page);
  if (!repoIds.storefront) {
    const repos = (await (await page.request.get('/api/repos')).json()) as { items: RepoRow[] };
    for (const key of Object.keys(repoIds) as (keyof typeof repoIds)[])
      repoIds[key] = repos.items.find((r) => r.fullName === `northwind-labs/${key}`)!.id;
  }
  originalDigest ??= await digestOf(page.request);
});

test.afterEach(async ({ page }) => {
  if (originalDigest) await putDigest(page.request, originalDigest);
});

test.afterAll(async () => {
  if (queuedJobIds.length === 0) return;
  const env = rootEnv();
  const queue = new Queue(INSIGHTS_QUEUE, {
    connection: { url: process.env.REDIS_URL ?? env.REDIS_URL ?? 'redis://localhost:6379/7' },
    prefix: process.env.REVO_QUEUE_PREFIX ?? 'revo-e2e',
  });
  try {
    for (const id of queuedJobIds) await queue.remove(id);
  } finally {
    await queue.close();
  }
});

test('hotspots: ranked list, findings popover, scatter from 640 px only', async ({ page }) => {
  await page.goto(healthUrl('storefront'));
  const list = page.getByRole('list', { name: 'Files by hotspot rank' });
  await expect(list).toBeVisible();
  await expect(list.getByText('Hotspot', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/^Last scanned .+ · 90 days of history · [\d,]+ commits/)).toBeVisible();

  const findings = list.getByRole('button', { name: /Revo findings? on / }).first();
  await findings.click();
  const popover = page.getByRole('dialog');
  await expect(popover.getByText('Pull requests where Revo raised them')).toBeVisible();
  await expect(popover.getByRole('link', { name: /^#\d+/ }).first()).toBeVisible();
  await page.keyboard.press('Escape');

  const chart = page.getByRole('group', { name: 'Hotspots: commits in 90 days against complexity' });
  await expect(chart).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(chart).toBeHidden();
  await expect(list).toBeVisible();
  await noOverflow(page);
});

test('ownership: depth toggle in the URL, review balance collapsed', async ({ page }) => {
  await page.goto(healthUrl('storefront'));
  const folders = page.getByRole('list', { name: 'Folders by risk' });
  await expect(folders).toBeVisible();
  await expect(folders.getByText(/^Known by \d+ (person|people)$/).first()).toBeVisible();
  // Depth 2 by default: folder paths have one slash.
  await expect(folders.getByRole('listitem').first()).toContainText('/');

  await page.getByRole('radio', { name: 'Depth 1' }).click();
  await expect(page).toHaveURL(/depth=1/);
  const first = await folders.getByRole('listitem').first().locator('span').first().textContent();
  expect(first).not.toContain('/');

  const balance = page.getByText('Review balance', { exact: true });
  await expect(
    page.getByText('Who reviews whom in the last 30 days. Not a performance measure.'),
  ).toBeHidden();
  await balance.click();
  await expect(
    page.getByText('Who reviews whom in the last 30 days. Not a performance measure.'),
  ).toBeVisible();
});

test('dependencies: vulnerable first, outdated collapsed; api is clean; mobile is not scanned', async ({
  page,
}) => {
  await page.goto(healthUrl('storefront'));
  await expect(
    page.getByText(/^2 vulnerable · \d+ outdated · 46 direct dependencies · checked /),
  ).toBeVisible();
  const table = page.getByRole('table').filter({ hasText: 'Advisory' });
  const rows = table.getByRole('row');
  await expect(rows.nth(1)).toContainText('Critical');
  await expect(rows.nth(1)).toContainText('jsonwebtoken');
  await expect(rows.nth(2)).toContainText('High');
  await expect(rows.nth(2)).toContainText('4.17.20 → fixed in 4.17.21');
  const outdated = page.locator('details').filter({ hasText: /^\d+ outdated/ });
  await expect(outdated).not.toHaveAttribute('open');

  await page.goto(healthUrl('api'));
  await expect(page.getByText('No known vulnerabilities in 31 direct dependencies.')).toBeVisible();

  await page.goto(healthUrl('mobile'));
  await expect(page.getByText('Revo has not scanned this repo yet. Scans run every night.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Not checked yet' })).toBeVisible();
});

test('refresh now: 202 and polling, then 429 once 3 refreshes were used this hour', async ({ page }) => {
  await page.goto(healthUrl('storefront'));
  const answer = page.waitForResponse(
    (r) => r.url().endsWith(`/api/repos/${repoIds.storefront}/refresh`) && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Refresh now' }).first().click();
  const first = await answer;
  expect(first.status()).toBe(202);
  const queued = (await first.json()) as { queued: { kind: string; jobId: string }[] };
  queuedJobIds.push(...queued.queued.map((q) => q.jobId));
  expect(queued.queued.map((q) => q.kind)).toEqual(['snapshot', 'scan']);
  await expect(page.getByRole('button', { name: 'Refreshing…' }).first()).toBeDisabled();

  for (let i = 0; i < 2; i++) {
    const res = await page.request.post(`/api/repos/${repoIds.storefront}/refresh`);
    expect(res.status()).toBe(202);
    queuedJobIds.push(...((await res.json()) as typeof queued).queued.map((q) => q.jobId));
  }
  await page.reload();
  await page.getByRole('button', { name: 'Refresh now' }).first().click();
  await expect(page.getByText(/^You can refresh again in \d+ min\.$/)).toBeVisible();
});

test('digest settings: edit, save, and the values come back after a reload', async ({ page }) => {
  await page.goto(settingsUrl());
  const section = page.locator('#digest');
  await expect(section.getByRole('heading', { name: 'Weekly digest' })).toBeVisible();

  await section.getByLabel('Recipients', { exact: true }).fill('lead@northwind-labs.example');
  await section.getByLabel('Recipients', { exact: true }).press('Enter');
  await expect(section.getByRole('button', { name: 'Remove lead@northwind-labs.example' })).toBeVisible();
  await expect(section.getByText(`${originalDigest!.recipients.length + 1} of 10`)).toBeVisible();
  await section.getByRole('combobox', { name: 'Day' }).click();
  await page.getByRole('option', { name: 'Thursday' }).click();
  await section.getByRole('button', { name: 'Save digest settings' }).click();
  await expect(page.getByText('Digest settings saved')).toBeVisible();

  await page.reload();
  await expect(section.getByRole('button', { name: 'Remove lead@northwind-labs.example' })).toBeVisible();
  await expect(section.getByRole('combobox', { name: 'Day' })).toHaveText(/Thursday/);
  const saved = await digestOf(page.request);
  expect(saved.weekday).toBe(4);
  expect(saved.recipients).toContain('lead@northwind-labs.example');
});

test('digest preview fits a 375 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(settingsUrl());
  await page.getByRole('button', { name: 'Preview this week’s digest' }).click();
  const dialog = page.getByRole('dialog', { name: 'This week’s digest' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/^storefront: Revo raised /)).toBeVisible();
  await expect(dialog.locator('iframe[title="Digest preview"]')).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  await noOverflow(page);
  await dialog.getByRole('radio', { name: 'Text' }).click();
  await expect(dialog.getByLabel('Digest text')).toContainText('Open the repo page:');
});

test('unsubscribe link: the public page asks, then removes the address', async ({ page, browser }) => {
  const email = 'leaving@northwind-labs.example';
  await putDigest(page.request, {
    ...originalDigest!,
    recipients: [...originalDigest!.recipients, email],
  });
  const env = rootEnv();
  const signer = createSigner({ authSecret: process.env.AUTH_SECRET ?? env.AUTH_SECRET });
  const url = digestUnsubscribeUrl(
    'http://localhost',
    repoIds.storefront,
    email,
    signer.sign(digestUnsubscribeMessage(repoIds.storefront, email)),
  );

  // Signed out: the page is public, and opening it changes nothing.
  const visitor = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const anon = await visitor.newPage();
    const link = new URL(url);
    await anon.goto(`${link.pathname}${link.search}`);
    await expect(
      anon.getByText('Stop the weekly digest for northwind-labs/storefront at l***@northwind-labs.example?'),
    ).toBeVisible();
    expect((await digestOf(page.request)).recipients).toContain(email);
    await anon.getByRole('button', { name: 'Unsubscribe' }).click();
    await expect(anon.getByRole('heading', { name: 'Unsubscribed' })).toBeVisible();
    expect((await digestOf(page.request)).recipients).not.toContain(email);

    link.searchParams.set('t', 'A'.repeat(43));
    await anon.goto(`${link.pathname}${link.search}`);
    await expect(anon.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
  } finally {
    await visitor.close();
  }
});
