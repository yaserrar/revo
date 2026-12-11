import { expect, test, type Page } from '@playwright/test';
import { signIn } from './support/pull-request';

/**
 * Navigation (repo-insights spec N1–N5, F10, F13, F14) on the seeded
 * northwind-labs data in revo_rate: the repo page and its tabs in the URL, the
 * breadcrumb repo switcher, repos in ⌘K, the palette's focus and matching,
 * repo names as links, and real 404s. Nothing is saved: dirty settings are
 * always discarded.
 */

type RepoRow = { id: string; name: string; fullName: string };

async function repoIds(page: Page): Promise<Record<string, string>> {
  const res = await page.request.get('/api/repos');
  expect(res.ok()).toBe(true);
  const { items } = (await res.json()) as { items: RepoRow[] };
  return Object.fromEntries(items.map((r) => [r.name, r.id]));
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name });
const palette = (page: Page) => page.getByRole('dialog', { name: 'Command menu' });

async function openPalette(page: Page) {
  await page.keyboard.press('ControlOrMeta+K');
  await expect(palette(page)).toBeVisible();
}

test.describe('signed in as maya-chen (every repo)', () => {
  let ids: Record<string, string> = {};

  test.beforeEach(async ({ page }) => {
    await signIn(page);
    ids = await repoIds(page);
  });

  test('the repo page names the repo and opens on Summary', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('storefront');
    const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(crumbs.getByRole('link', { name: 'Repos' })).toHaveAttribute('href', '/repos');
    await expect(crumbs).toContainText('northwind-labs');
    await expect(tab(page, 'Summary')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'PRs reviewed · 30 days' })).toBeVisible();
    await expect(
      page.getByText(/^Reviews (on|paused) · .+ · fails below \d+ · .+ this month$/),
    ).toBeVisible();
    await expect(page).toHaveTitle('storefront · Summary · Revo');
  });

  test('tabs live in the URL and Back returns to the previous tab', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}`);
    await tab(page, 'Settings').click();
    await expect(page).toHaveURL(new RegExp(`/repos/${ids.storefront}\\?tab=settings$`));
    await expect(tab(page, 'Settings')).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveTitle('storefront · Settings · Revo');

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/repos/${ids.storefront}$`));
    await expect(tab(page, 'Summary')).toHaveAttribute('aria-selected', 'true');
  });

  test('arrow keys move between tabs, Enter opens one', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}`);
    await tab(page, 'Summary').focus();
    await page.keyboard.press('ArrowRight');
    await expect(tab(page, 'Review quality')).toBeFocused();
    await expect(tab(page, 'Summary')).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(new RegExp(`/repos/${ids.storefront}$`));

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\?tab=quality$/);
    await expect(tab(page, 'Review quality')).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('End');
    await expect(tab(page, 'Settings')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\?tab=settings$/);
    await expect(tab(page, 'Settings')).toHaveAttribute('aria-selected', 'true');
  });

  test('the repo switcher works by keyboard and keeps the tab', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}?tab=settings`);
    const switcher = page.getByRole('button', { name: 'Switch repo, current: northwind-labs/storefront' });
    await switcher.focus();
    await page.keyboard.press('Enter');
    const finder = page.getByRole('combobox', { name: 'Find a repo' });
    await expect(finder).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(switcher).toBeFocused();

    await page.keyboard.press('Enter');
    await page.keyboard.type('api');
    await expect(page.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/repos/${ids.api}\\?tab=settings$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('api');
    await expect(tab(page, 'Settings')).toHaveAttribute('aria-selected', 'true');
  });

  test('the switcher fits a 375 px screen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto(`/repos/${ids.storefront}`);
    await page.getByRole('button', { name: /^Switch repo/ }).click();
    const box = await page.getByRole('dialog', { name: 'Switch repo' }).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });

  test('the old settings URL lands on the settings tab at the budget', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}/settings#budget`);
    await expect(page).toHaveURL(new RegExp(`/repos/${ids.storefront}\\?tab=settings#budget$`));
    await expect(tab(page, 'Settings')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#budget')).toBeInViewport();
  });

  test('a repo in ⌘K opens its page; while searching it also offers its pull requests', async ({ page }) => {
    await page.goto('/overview');
    await openPalette(page);
    await expect(palette(page).getByRole('option', { name: /^northwind-labs\/storefront/ })).toBeVisible();
    await expect(palette(page).getByRole('option', { name: /^Pull requests\s*storefront/ })).toHaveCount(0);

    await page.keyboard.type('storefront');
    await expect(palette(page).getByRole('option', { name: /^Pull requests\s*storefront/ })).toBeVisible();
    await expect(palette(page).getByRole('option', { name: /^Settings\s*storefront/ })).toBeVisible();
    await palette(page)
      .getByRole('option', { name: /^northwind-labs\/storefront/ })
      .click();
    await expect(page).toHaveURL(new RegExp(`/repos/${ids.storefront}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('storefront');
  });

  test('palette and tabs ask before leaving unsaved settings', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}?tab=settings`);
    const drafts = page.getByRole('switch', { name: 'Review draft PRs' });
    const before = await drafts.getAttribute('aria-checked');
    await drafts.click();
    await expect(drafts).not.toHaveAttribute('aria-checked', before ?? '');

    await openPalette(page);
    await page.keyboard.type('go trends');
    await page.keyboard.press('Enter');
    const confirm = page.getByRole('dialog', { name: 'Discard unsaved changes?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page).toHaveURL(/\?tab=settings$/);
    await expect(drafts).not.toHaveAttribute('aria-checked', before ?? '');

    await tab(page, 'Summary').click();
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Keep editing' }).click();
    await expect(tab(page, 'Settings')).toHaveAttribute('aria-selected', 'true');

    await openPalette(page);
    await page.keyboard.type('go trends');
    await page.keyboard.press('Enter');
    await confirm.getByRole('button', { name: 'Discard and leave' }).click();
    await expect(page).toHaveURL(/\/trends/);
  });

  test('closing ⌘K gives focus back to the Search button', async ({ page }) => {
    await page.goto('/overview');
    const search = page.getByRole('button', { name: /^Search/ });
    await search.click();
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeHidden();
    await expect(search).toBeFocused();
  });

  test('⌘K matches words, not scattered letters, and says when nothing matches', async ({ page }) => {
    await page.goto('/overview');
    await openPalette(page);
    await page.keyboard.type('promo');
    const options = palette(page).getByRole('option');
    await expect.poll(() => options.count()).toBeGreaterThan(0);
    for (const text of await options.allTextContents()) expect(text.toLowerCase()).toContain('promo');
    await expect(palette(page).getByRole('option', { name: /^northwind-labs\/mobile/ })).toHaveCount(0);
    await expect(palette(page)).toContainText(/\d+ results?/);

    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('qqq nothing here');
    await expect(palette(page)).toContainText(/No pull request, repo or page matches .qqq nothing here.\./);
    await expect(palette(page)).toContainText('0 results');
  });

  test('Control+K then Trends moves focus into the page', async ({ page }) => {
    await page.goto('/overview');
    await page.keyboard.press('Control+K');
    await expect(palette(page)).toBeVisible();
    await page.keyboard.type('trends');
    await palette(page).getByRole('option', { name: 'Trends', exact: true }).click();
    await expect(page).toHaveURL(/\/trends/);
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.closest('main#content') !== null))
      .toBe(true);
  });

  test('repo names link to the repo page; the rest of the row still opens the PR', async ({ page }) => {
    await page.goto('/prs');
    const row = page.locator('tbody tr').first();
    await row.locator('a[href^="/repos/"]').first().click();
    await expect(page).toHaveURL(/\/repos\/[^/?#]+(\?[^#]*)?$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await page.goBack();
    await page.locator('tbody tr').first().locator('a[href^="/prs/"]').first().click();
    await expect(page).toHaveURL(/\/prs\/[^/?]+/);

    await page.goto('/overview');
    await page.locator('main li a[href^="/repos/"]').first().click();
    await expect(page).toHaveURL(/\/repos\/[^/?#]+(\?[^#]*)?$/);

    await page.goto('/repos');
    await page
      .locator('main a[href^="/repos/"]:not([href*="tab="])')
      .filter({ hasText: 'storefront', visible: true })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/repos/${ids.storefront}$`));
  });

  test('an unknown repo answers HTTP 404 inside the app', async ({ page }) => {
    const res = await page.goto('/repos/nope');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

test.describe('signed in as jonas-weber (storefront only)', () => {
  test('with one repo the breadcrumb names it without a switcher', async ({ page }) => {
    await signIn(page, 'jonas-weber');
    const ids = await repoIds(page);
    await page.goto(`/repos/${ids.storefront}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('storefront');
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('storefront');
    await expect(page.getByRole('button', { name: /^Switch repo/ })).toHaveCount(0);
  });

  test("another user's repo answers HTTP 404", async ({ browser, baseURL, page }) => {
    // maya-chen (every repo) names the api repo in her own browser context.
    const maya = await browser.newContext({ baseURL });
    const mayaPage = await maya.newPage();
    await signIn(mayaPage);
    const ids = await repoIds(mayaPage);
    await maya.close();

    await signIn(page, 'jonas-weber');
    const res = await page.goto(`/repos/${ids.api}`);
    expect(res?.status()).toBe(404);
  });
});
