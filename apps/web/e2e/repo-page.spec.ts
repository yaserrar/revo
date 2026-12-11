import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './support/pull-request';

/**
 * The repo page tabs of wave 2 (repo-insights spec 4.0–4.6, N3, N4) on the
 * seeded northwind-labs data in revo_rate: the impact equation adds up and its
 * counts open their lists, `?range` changes the numbers and survives tab
 * changes, sparklines and the "Collecting data" state, the Flow numbers and the
 * stale list, one tab stop per chart, and the palette's tab actions. Read only:
 * nothing is saved.
 */

type RepoRow = { id: string; name: string };
type Impact = { found: number; fixed: number; dismissed: number; open: number };
type Summary = { impact: Impact; tiles: { prsReviewed: { value: number } } };

async function repoIds(page: Page): Promise<Record<string, string>> {
  const res = await page.request.get('/api/repos');
  expect(res.ok()).toBe(true);
  const { items } = (await res.json()) as { items: RepoRow[] };
  return Object.fromEntries(items.map((r) => [r.name, r.id]));
}

async function summary(page: Page, id: string, range: string): Promise<Summary> {
  const res = await page.request.get(`/api/repos/${id}/summary?range=${range}`);
  expect(res.ok()).toBe(true);
  return (await res.json()) as Summary;
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name });
const impactHero = (page: Page) => page.getByRole('region', { name: /^Revo impact · / });
const count = (hero: Locator, word: string) =>
  hero.getByRole('link', { name: new RegExp(`^[\\d,]+ ${word}$`) });

async function countValue(hero: Locator, word: string): Promise<number> {
  const text = (await count(hero, word).textContent()) ?? '';
  return Number(text.replace(/[^\d]/g, ''));
}

/** Focusable elements inside a chart's group other than the group itself (should be none). */
async function innerTabStops(chart: Locator): Promise<number> {
  return chart.evaluate(
    (el) =>
      [...el.querySelectorAll<HTMLElement>('a, button, input, [tabindex]')].filter((n) => n.tabIndex >= 0)
        .length,
  );
}

test.describe('signed in as maya-chen (every repo)', () => {
  let ids = {} as Record<'storefront' | 'api' | 'mobile', string>;

  test.beforeEach(async ({ page }) => {
    await signIn(page);
    ids = (await repoIds(page)) as typeof ids;
  });

  test('the impact equation adds up and matches the API', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}`);
    const hero = impactHero(page);
    await expect(hero).toContainText('Revo impact · 30 days');
    const raised = await countValue(hero, 'raised');
    const fixed = await countValue(hero, 'fixed');
    const dismissed = await countValue(hero, 'dismissed');
    const open = await countValue(hero, 'open');
    expect(raised).toBeGreaterThan(0);
    expect(fixed + dismissed + open).toBe(raised);
    const api = await summary(page, ids.storefront, '30d');
    expect({ raised, fixed, dismissed, open }).toEqual({
      raised: api.impact.found,
      fixed: api.impact.fixed,
      dismissed: api.impact.dismissed,
      open: api.impact.open,
    });
    await expect(hero).toContainText(`% fixed · ${fixed} of ${raised}`);
  });

  test('each count opens its list on Review quality', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}`);
    await count(impactHero(page), 'fixed').click();
    await expect(page).toHaveURL(new RegExp(`/repos/${ids.storefront}\\?tab=quality#fixed$`));
    await expect(tab(page, 'Review quality')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#fixed')).toBeInViewport();
    await expect(page.locator('#fixed li').first()).toBeVisible();

    // On the tab itself the counts are in-page links; a collapsed list opens and loads.
    await count(impactHero(page), 'dismissed').click();
    await expect(page.locator('details#dismissed')).toHaveAttribute('open', '');
    await expect(page.locator('details#dismissed li').first()).toBeVisible();
    await expect(page.locator('details#dismissed li').first()).toContainText(/#\d+ /);
  });

  test('?range changes the numbers and survives tab changes', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}`);
    await expect(page.getByRole('heading', { name: 'Average score · 30 days' })).toBeVisible();
    const toggle = page.getByRole('radiogroup', { name: 'Time window' });
    await toggle.getByRole('radio', { name: '7 days' }).click();
    await expect(page).toHaveURL(/[?&]range=7d/);
    await expect(impactHero(page)).toContainText('Revo impact · 7 days');
    await expect(page.getByRole('heading', { name: 'Average score · 7 days' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'PRs reviewed · 7 days' })).toBeVisible();
    const week = await summary(page, ids.storefront, '7d');
    const month = await summary(page, ids.storefront, '30d');
    expect(week.tiles.prsReviewed.value).toBeLessThanOrEqual(month.tiles.prsReviewed.value);
    if (week.tiles.prsReviewed.value === 0) {
      await expect(impactHero(page)).toContainText('No reviews in the last 7 days.');
    } else {
      expect(await countValue(impactHero(page), 'raised')).toBe(week.impact.found);
    }

    await tab(page, 'Flow').click();
    await expect(page).toHaveURL(/tab=flow/);
    await expect(page).toHaveURL(/range=7d/);
    await expect(page.getByRole('heading', { name: 'Pull request flow · 7 days' })).toBeVisible();

    // Not windowed: no toggle on Code health and Settings.
    await tab(page, 'Settings').click();
    await expect(page.getByRole('radiogroup', { name: 'Time window' })).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/tab=flow/);
    await expect(page.getByRole('radiogroup', { name: 'Time window' })).toBeVisible();
  });

  test('storefront shows sparklines at 7 days', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}?range=7d`);
    await expect(page.getByText('Rolling 7 days, one point per day')).toHaveCount(4);
    await expect(page.getByText(/^Collecting data/)).toHaveCount(0);
    await expect(page.getByText(/^Sparklines as of .+ UTC\. The numbers above are live\.$/)).toBeVisible();
  });

  test('mobile is still collecting at 30 days', async ({ page }) => {
    await page.goto(`/repos/${ids.mobile}`);
    await expect(page.getByText('Collecting data, 5 of 14 days').first()).toBeVisible();
    await expect(page.getByText('Collecting data, 5 of 14 days')).toHaveCount(4);
    await page.goto(`/repos/${ids.mobile}?tab=quality`);
    await expect(
      page.getByText(/^(Not enough votes yet \(\d+ of 10\)\.|Collecting data, 5 of 14 days)$/),
    ).toBeVisible();
  });

  test('links to sections that load later land on them', async ({ page }) => {
    for (const anchor of ['checks', 'rules', 'open']) {
      await page.goto(`/repos/${ids.storefront}?tab=quality#${anchor}`);
      await page.waitForLoadState('networkidle');
      await expect(page.locator(`#${anchor}`)).toBeInViewport();
      const top = await page.locator(`#${anchor}`).evaluate((el) => el.getBoundingClientRect().top);
      expect(top).toBeLessThan(200);
    }
    await expect(page.locator('details#open')).toHaveAttribute('open', '');
  });

  test('Needs attention links to the stale PRs on Flow', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}`);
    const attention = page.getByRole('region', { name: 'To look at' });
    await attention.getByRole('link', { name: /^\d+ stale PRs?$/ }).click();
    await expect(page).toHaveURL(new RegExp(`\\?tab=flow#stale$`));
    await expect(page.locator('#stale')).toBeInViewport();
  });

  test('Flow gives the review and merge figures and lists #234 as stale', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}?tab=flow`);
    await expect(
      page.getByText(/^(First human review|No PRs got a human review in the last 30 days)/).first(),
    ).toBeVisible();
    await expect(page.getByText(/^(Merge|No PRs merged in the last 30 days)/).first()).toBeVisible();
    await expect(
      page.getByText(
        'First reviews are read from GitHub when Revo reviews a PR and once a night, so they can be up to a day late.',
      ),
    ).toBeVisible();
    const stale = page.locator('#stale');
    await expect(stale).toContainText('#234');
    await expect(stale).toContainText(/idle \d+ days/);
    await expect(stale.getByRole('link', { name: 'Open #234 on GitHub' })).toHaveAttribute(
      'target',
      '_blank',
    );
  });

  test('each chart is one tab stop that reads its points', async ({ page }) => {
    await page.goto(`/repos/${ids.storefront}?tab=flow`);
    for (const name of [
      'PRs opened per size, in lines added and deleted',
      'PRs opened and merged per week',
    ]) {
      const chart = page.getByRole('group', { name });
      await expect(chart).toBeVisible();
      expect(await innerTabStops(chart)).toBe(0);
      await chart.focus();
      await page.keyboard.press('ArrowRight');
      await expect(chart.locator('xpath=..').locator('[aria-live="polite"]')).not.toBeEmpty();
    }
  });

  test('the palette opens a repo tab', async ({ page }) => {
    await page.goto('/overview');
    await page.keyboard.press('ControlOrMeta+K');
    const palette = page.getByRole('dialog', { name: 'Command menu' });
    await expect(palette).toBeVisible();
    await page.keyboard.type('storefront flow');
    await palette.getByRole('option', { name: /^Flow\s*storefront$/ }).click();
    await expect(page).toHaveURL(new RegExp(`/repos/${ids.storefront}\\?tab=flow$`));
    await expect(tab(page, 'Flow')).toHaveAttribute('aria-selected', 'true');
  });

  test('the range toggle sits on its own row on phones', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/repos/${ids.storefront}`);
    const toggle = page.getByRole('radiogroup', { name: 'Time window' });
    const tabs = page.getByRole('tablist', { name: 'Repo sections' });
    await expect(toggle).toBeVisible();
    await page.waitForLoadState('networkidle');
    // One measurement of both boxes, so a late layout shift cannot fall between them.
    const below = await tabs.evaluate(
      (list, el) => {
        const [l, t] = [list.getBoundingClientRect(), el!.getBoundingClientRect()];
        return t.top >= l.bottom;
      },
      await toggle.elementHandle(),
    );
    expect(below).toBe(true);
    const item = await toggle.getByRole('radio', { name: '7 days' }).boundingBox();
    expect(item?.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
