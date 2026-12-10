import { expect, test, type Browser, type Page } from '@playwright/test';
import { MOCK_URL } from './support/services';

/**
 * The app frame and its global states (spec W1-E) on the seeded revo_rate
 * data: the reviews-blocked banner on every app page, a real 404 inside the
 * shell, skip links on public pages, the mobile sheet's first focus, 44 px
 * touch targets and one tab stop per chart. Storefront's budget is set to $0
 * for one test and restored after it (and again in afterAll).
 */

type RepoRow = { id: string; fullName: string };
type SettingsPage = { settings: { monthlyBudgetUsd: number } };

async function signIn(page: Page, login = 'maya-chen') {
  await page.request.post(`${MOCK_URL}/__mock/user`, { form: { login } });
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Sign in with GitHub' }).click();
  await expect(page).toHaveURL(/\/overview$/);
}

async function storefront(page: Page): Promise<RepoRow> {
  const repos = (await (await page.request.get('/api/repos')).json()) as { items: RepoRow[] };
  const repo = repos.items.find((r) => r.fullName === 'northwind-labs/storefront');
  if (!repo) throw new Error('Seeded repo northwind-labs/storefront not found: run the seed on revo_rate');
  return repo;
}

async function setBudget(page: Page, repoId: string, monthlyBudgetUsd: number) {
  const res = await page.request.patch(`/api/repos/${repoId}/settings`, { data: { monthlyBudgetUsd } });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Storefront's budget before the banner test; null once restored. */
let savedBudget: { repoId: string; usd: number } | null = null;

async function restoreBudget(browser: Browser) {
  if (!savedBudget) return;
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await signIn(page);
    await setBudget(page, savedBudget.repoId, savedBudget.usd);
    savedBudget = null;
  } finally {
    await context.close();
  }
}

test.afterAll(async ({ browser }) => restoreBudget(browser));

test('a reached budget shows the reviews-blocked banner on every app page', async ({ page, browser }) => {
  await signIn(page);
  const repo = await storefront(page);
  const before = (await (await page.request.get(`/api/repos/${repo.id}/settings`)).json()) as SettingsPage;
  savedBudget = { repoId: repo.id, usd: before.settings.monthlyBudgetUsd };
  try {
    await setBudget(page, repo.id, 0);
    for (const path of ['/overview', '/prs', '/trends', `/repos/${repo.id}`]) {
      await page.goto(path);
      const banner = page.getByRole('region', { name: 'Reviews blocked' });
      await expect(banner, path).toContainText('storefront reached its monthly budget ($0.00).');
      await expect(banner.getByRole('link', { name: 'storefront', exact: true })).toHaveAttribute(
        'href',
        `/repos/${repo.id}`,
      );
      await expect(banner.getByRole('link', { name: 'Raise the budget of storefront' })).toHaveAttribute(
        'href',
        `/repos/${repo.id}?tab=settings#budget`,
      );
    }

    // Dismissed for the session: gone on the next page too.
    await page.getByRole('button', { name: 'Hide this notice' }).click();
    await expect(page.getByRole('region', { name: 'Reviews blocked' })).toHaveCount(0);
    await page.goto('/prs');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Reviews blocked' })).toHaveCount(0);
  } finally {
    await restoreBudget(browser);
  }
});

test('an unknown URL answers 404 with the page inside the app shell', async ({ page }) => {
  await signIn(page);
  const res = await page.goto('/no-such-page-here');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  const main = page.locator('main#content');
  await expect(main.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Back to the overview' })).toHaveAttribute('href', '/overview');
  await expect(main.getByRole('link', { name: 'Pull requests', exact: true })).toHaveAttribute(
    'href',
    '/prs',
  );
  await expect(page).toHaveTitle('Page not found · Revo');
});

for (const path of ['/', '/privacy']) {
  test(`the skip link is the first tab stop on ${path} and moves focus to the content`, async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.goto(path);
      await page.keyboard.press('Tab');
      const skip = page.getByRole('link', { name: 'Skip to content' });
      await expect(skip).toBeFocused();
      await expect(skip).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(page.locator('main#content')).toBeFocused();
    } finally {
      await context.close();
    }
  });
}

test.describe('phone with touch (390 × 844)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the navigation sheet opens on its first link', async ({ page }) => {
    await signIn(page);
    await page.getByRole('button', { name: 'Open navigation' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('link', { name: 'Overview' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });

  test('every control has a 44 × 44 px hit area on a coarse pointer', async ({ page }) => {
    await signIn(page);
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const repo = await storefront(page);
    await page.goto('/prs');
    // Table rows on wide screens, cards on phones: either way the first link to a PR.
    const prHref = await page.locator('main a[href^="/prs/"]').first().getAttribute('href');
    expect(prHref).toBeTruthy();

    for (const path of ['/prs', '/repos', prHref!, `/repos/${repo.id}?tab=settings`]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await smallTargets(page), path).toEqual([]);
    }
  });
});

test('each chart on /trends is one tab stop', async ({ page }) => {
  await signIn(page);
  await page.goto('/trends');
  const charts = page.locator('figure [role="group"][tabindex="0"]');
  await expect(charts.first()).toBeVisible();
  const total = await charts.count();
  await charts.evaluateAll((els) => els.forEach((el, i) => el.setAttribute('data-a11y-chart', String(i))));

  const stops = new Map<string, number>();
  for (let i = 0; i < 400; i++) {
    await page.keyboard.press('Tab');
    const step = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return { done: false, chart: null, self: false };
      if (el.hasAttribute('data-a11y-seen')) return { done: true, chart: null, self: false };
      el.setAttribute('data-a11y-seen', '');
      const chart = el.closest('[data-a11y-chart]');
      return {
        done: false,
        chart: chart?.getAttribute('data-a11y-chart') ?? null,
        self: chart === el,
      };
    });
    if (step.done) break;
    if (step.chart !== null) {
      expect(step.self, `focus went inside chart ${step.chart}`).toBe(true);
      stops.set(step.chart, (stops.get(step.chart) ?? 0) + 1);
    }
  }
  expect(stops.size).toBe(total);
  for (const [chart, count] of stops) expect(count, `tab stops in chart ${chart}`).toBe(1);
});

/**
 * Visible controls whose hit box (the element, or its ::before / ::after
 * touch area) is under 44 × 44 px, as "tag 'name' w×h". Text fields span the
 * row, links inside running text are exempt (WCAG 2.5.8 inline exception), and
 * so are composite roots whose items are checked.
 */
function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const MIN = 44 - 0.5;
    const selector = [
      'a[href]',
      'button',
      'summary',
      'select',
      'input[type="checkbox"]',
      'input[type="radio"]',
      '[role="button"]',
      '[role="link"]',
      '[role="tab"]',
      '[role="switch"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="slider"]',
      '[role="combobox"]:not(input)',
      '[tabindex]:not([tabindex="-1"]):not(input):not(textarea)',
    ].join(',');
    const pseudoBox = (el: Element, which: '::before' | '::after') => {
      const style = getComputedStyle(el, which);
      if (style.content === 'none' || style.content === 'normal' || style.position !== 'absolute')
        return { w: 0, h: 0 };
      return { w: parseFloat(style.width) || 0, h: parseFloat(style.height) || 0 };
    };
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (el.closest('[aria-hidden="true"], [inert]')) continue;
      // A composite root (roving tabindex) hands focus to its items, which are checked themselves.
      if (el.querySelector(selector)) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 2 || rect.height <= 2) continue; // visually hidden (sr-only)
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.closest('p')) continue;
      const before = pseudoBox(el, '::before');
      const after = pseudoBox(el, '::after');
      const w = Math.max(rect.width, before.w, after.w);
      const h = Math.max(rect.height, before.h, after.h);
      if (w >= MIN && h >= MIN) continue;
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ');
      out.push(`${el.tagName.toLowerCase()} '${name.slice(0, 40)}' ${Math.round(w)}×${Math.round(h)}`);
    }
    return out;
  });
}
