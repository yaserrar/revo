import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Overview and Trends (repo-insights spec F2–F5, N5) against the seeded
 * northwind-labs data on revo_rate, signed in through the mock GitHub as
 * maya-chen (every repo). Read-only: changes nothing in the database.
 */
const MOCK = 'http://localhost:4830';

async function signIn(page: Page, login = 'maya-chen') {
  await page.request.post(`${MOCK}/__mock/user`, { form: { login } });
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Sign in with GitHub' }).click();
  await expect(page).toHaveURL(/\/overview$/);
}

/** The bento tiles' labels (StatCard headings, level 3, before the charts). */
async function tileLabels(page: Page): Promise<string[]> {
  const grid = page.locator('main section:has(> div > h3)');
  return (await grid.locator('h3').allTextContents()).map((t) => t.trim());
}

/** A chart's single tab stop: a named group with nothing tabbable inside. */
async function expectOneTabStop(chart: Locator) {
  await expect(chart).toHaveAttribute('tabindex', '0');
  const inner = await chart.evaluate(
    (el) =>
      [...el.querySelectorAll<HTMLElement>('a, button, input, select, textarea, [tabindex]')].filter(
        (n) => n.tabIndex >= 0,
      ).length,
  );
  expect(inner).toBe(0);
}

const POINT_TEXT = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \d{1,2}|^Week of [A-Z][a-z]{2} \d{1,2}/;

test.describe('overview', () => {
  test.beforeEach(async ({ page }) => signIn(page));

  test('the range control changes every tile label', async ({ page }) => {
    const window = page.getByRole('radiogroup', { name: 'Time window' });
    await expect(window.getByRole('radio', { name: '7 days' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('heading', { name: 'Average score · 7 days' })).toBeVisible();

    for (const [range, span] of [
      ['30d', '30 days'],
      ['90d', '90 days'],
      ['7d', '7 days'],
    ] as const) {
      await window.getByRole('radio', { name: span }).click();
      if (range === '7d') await expect(page).not.toHaveURL(/range=/);
      else await expect(page).toHaveURL(new RegExp(`range=${range}`));
      await expect(page.getByRole('heading', { name: `Average score · ${span}` })).toBeVisible();
      const labels = await tileLabels(page);
      expect(labels).toHaveLength(5);
      for (const label of labels) {
        if (label.startsWith('Spent · ')) expect(label).not.toMatch(/days/);
        else expect(label).toMatch(new RegExp(` · ${span}$`));
      }
      await expect(page.getByRole('heading', { name: `Average score per day · ${span}` })).toBeVisible();
    }
  });

  test('the hero delta and the chart sub-line show the same numbers', async ({ page }) => {
    await page.goto('/overview?range=30d');
    const hero = page.locator('section', {
      has: page.getByRole('heading', { name: 'Average score · 30 days' }),
    });
    await expect(hero).toBeVisible();
    const heroValue = (await hero.locator('.display.tabular').first().textContent())?.trim() ?? '';
    const chart = page.getByRole('region', { name: 'Average score per day · 30 days' });
    const subLine = (await chart.locator('p').first().textContent())?.trim() ?? '';

    const change = subLine.match(
      /^(Up|Down) ([\d.]+) points? vs the previous 30 days \(([\d.]+) → ([\d.]+)\)$/,
    );
    if (change) {
      const [, direction, points, , current] = change;
      expect(heroValue).toBe(current);
      await expect(hero.getByText(`${direction === 'Up' ? '↑ +' : '↓ −'}${points}`)).toBeVisible();
      await expect(hero.getByText('vs the previous 30 days')).toBeVisible();
    } else if (subLine === 'About the same as the previous 30 days') {
      const delta = await hero
        .getByText(/^[↑↓→]/)
        .first()
        .textContent();
      expect(Number(delta?.replace(/[^\d.]/g, ''))).toBeLessThan(1);
    } else {
      expect(subLine).toMatch(/^No reviews in the (previous|last) 30 days$/);
      await expect(hero.getByText('vs the previous 30 days')).toHaveCount(0);
    }
  });

  test('charts are one tab stop and ArrowRight reads a point', async ({ page }) => {
    await page.goto('/overview?range=30d');
    const bars = page.getByRole('group', { name: 'Average score per week', exact: true });
    const daily = page.getByRole('group', { name: 'Average score per day', exact: true });
    for (const chart of [bars, daily]) {
      await expectOneTabStop(chart);
      await chart.focus();
      await page.keyboard.press('ArrowRight');
      const live = chart.locator('xpath=ancestor::figure[1]').locator('[aria-live="polite"]');
      await expect(live).toHaveText(POINT_TEXT);
    }
    // Tab from the hero chart leaves it in one step.
    await bars.focus();
    await page.keyboard.press('Tab');
    expect(await bars.evaluate((el) => el.contains(document.activeElement))).toBe(false);
  });

  test('latest reviews link the repo name to its page with the range', async ({ page }) => {
    await page.goto('/overview?range=30d');
    const feed = page.getByRole('region', { name: 'Fresh off the queue' });
    const rowLinks = feed.locator('[data-row-link]');
    await expect(rowLinks.first()).toBeVisible();
    const repoLink = feed.getByRole('listitem').first().locator('a[href^="/repos/"]');
    await expect(repoLink).toHaveAttribute('href', /^\/repos\/[^/?]+\?range=30d$/);
    // The row is the PR's latest review: the link pins none, so an in-flight PR keeps its previous result.
    await expect(rowLinks.first()).toHaveAttribute('href', /^\/prs\/[^/?]+$/);
    await rowLinks.first().click();
    await expect(page).toHaveURL(/\/prs\/[^/?]+$/);
  });

  test('hero bars are as tall as their scores (0 to 100)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/overview?range=30d');
    const bars = page.getByRole('group', { name: 'Average score per week', exact: true });
    const rects = bars.locator('.recharts-bar-rectangle rect');
    await expect(rects.first()).toBeVisible();
    const table = bars.locator('xpath=ancestor::figure[1]').locator('table');
    const scores = (await table.locator('tbody tr td:nth-child(2)').allTextContents())
      .map((t) => Number(t))
      .filter((n) => Number.isFinite(n) && n > 0);
    const heights = await rects.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    expect(heights).toHaveLength(scores.length);
    // Height per point is the same for every bar, so a bar for 80 is 80% of one for 100.
    const perPoint = heights.map((h, i) => h / scores[i]!);
    for (const p of perPoint) expect(Math.abs(p - perPoint[0]!)).toBeLessThan(0.05);
  });

  test('90 days on a phone: no hero label overlaps another', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/overview?range=90d');
    const bars = page.getByRole('group', { name: 'Average score per week', exact: true });
    await expect(bars.locator('.recharts-bar-rectangle rect').first()).toBeVisible();
    const boxes = await bars.locator('svg text').evaluateAll((els) =>
      els
        .filter((el) => (el.textContent ?? '').trim() !== '')
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, text: el.textContent };
        }),
    );
    expect(boxes.length).toBeGreaterThan(4);
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        expect(overlap, `${a.text} and ${b.text} overlap`).toBe(false);
      }
    }
  });

  test('no sideways scroll on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto('/overview?range=90d');
    await expect(page.getByRole('heading', { name: 'Average score · 90 days' })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });
});

test.describe('trends', () => {
  test.beforeEach(async ({ page }) => signIn(page));

  test('totals state the window and follow the range control', async ({ page }) => {
    await page.goto('/trends?range=90d');
    const totals = page.getByRole('region', { name: 'Totals over 90 days' });
    await expect(totals.getByRole('heading', { name: 'PRs reviewed · 90 days' })).toBeVisible();
    await expect(totals.getByText(/\d+ review runs?/)).toBeVisible();
    await page
      .getByRole('radiogroup', { name: 'Time window' })
      .getByRole('radio', { name: '7 days' })
      .click();
    await expect(page).toHaveURL(/range=7d/);
    const week = page.getByRole('region', { name: 'Totals over 7 days' });
    for (const label of await week.locator('h3').allTextContents()) expect(label).toMatch(/ · 7 days$/);
  });

  test('one tab stop per chart, and ArrowRight reads a point', async ({ page }) => {
    await page.goto('/trends?range=90d');
    await expect(page.getByRole('heading', { name: 'Score by repo' })).toBeVisible();
    const charts = page.locator('figure [role="group"][tabindex="0"]');
    await expect(charts).toHaveCount(4);
    for (const chart of await charts.all()) await expectOneTabStop(chart);

    const score = page.getByRole('group', { name: /^Average score per day by repo/ });
    await score.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const live = score.locator('xpath=ancestor::figure[1]').locator('[aria-live="polite"]');
    await expect(live).toHaveText(POINT_TEXT);
    await page.keyboard.press('Escape');
    await expect(live).toHaveText('');
    // Tab leaves the chart in one step.
    await page.keyboard.press('Tab');
    expect(await score.evaluate((el) => el.contains(document.activeElement))).toBe(false);
  });

  test('Most flagged files and the score legend link to repo pages with the range', async ({ page }) => {
    await page.goto('/trends?range=90d');
    const files = page.getByRole('region', { name: 'Most flagged files' });
    await expect(files.getByRole('heading', { name: 'Most flagged files' })).toBeVisible();
    // Repo names keep the window; file paths open the repo's hotspots (Code health is not windowed).
    const repoLinks = files.locator('a[href^="/repos/"]:not([href*="tab=health"])');
    await expect(repoLinks.first()).toBeVisible();
    for (const href of await repoLinks.evaluateAll((els) => els.map((a) => a.getAttribute('href'))))
      expect(href).toMatch(/^\/repos\/[^/?]+\?range=90d$/);
    const hotspotLinks = files.locator('a[href*="tab=health"]');
    await expect(hotspotLinks).toHaveCount(await repoLinks.count());
    for (const href of await hotspotLinks.evaluateAll((els) => els.map((a) => a.getAttribute('href'))))
      expect(href).toMatch(/^\/repos\/[^/?]+\?tab=health#hotspots$/);

    const legend = page.getByRole('list', { name: 'Legend' }).first();
    const legendLinks = legend.locator('a[href^="/repos/"]');
    await expect(legendLinks).not.toHaveCount(0);
    for (const href of await legendLinks.evaluateAll((els) => els.map((a) => a.getAttribute('href'))))
      expect(href).toMatch(/^\/repos\/[^/?]+\?range=90d$/);
  });

  test('a selected repo links to its page', async ({ page }) => {
    await page.goto('/trends?range=30d');
    await page.getByRole('combobox', { name: 'Repo' }).click();
    await page.getByRole('option', { name: 'northwind-labs/storefront' }).click();
    await expect(page).toHaveURL(/repo=/);
    const open = page.getByRole('link', { name: 'Open the storefront page' });
    await expect(open).toHaveAttribute('href', /^\/repos\/[^/?]+\?range=30d$/);
  });

  test('phones show one repo at a time without sideways scroll', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/trends?range=90d');
    const shown = page.getByRole('combobox', { name: 'Repo shown' });
    await expect(shown).toBeVisible();
    const score = page.getByRole('group', { name: /^Average score per day by repo/ });
    await expect(
      score.locator('xpath=ancestor::figure[1]').getByRole('list', { name: 'Legend' }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });
});
