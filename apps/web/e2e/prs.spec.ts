import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './support/pull-request';

/**
 * Pull requests and the PR page (repo-insights spec, W1-C) on the seeded
 * scratch database (`E2E_DATABASE_URL`, revo_rate; playwright.config.ts sets
 * DATABASE_URL to it). The stalled-review tests move `Review.updatedAt` of
 * storefront #278's running review with psql and restore it afterwards.
 */
const REPO = 'northwind-labs/storefront';

function sql(query: string): string {
  return execFileSync('psql', [process.env.DATABASE_URL!, '-tAc', query], { encoding: 'utf8' }).trim();
}

/** Id of a seeded storefront PR by number. */
function prId(number: number): string {
  const id = sql(
    `SELECT p.id FROM "PullRequest" p JOIN "Repo" r ON r.id = p."repoId" WHERE r."fullName" = '${REPO}' AND p.number = ${number}`,
  );
  expect(id, `storefront #${number} is seeded`).not.toBe('');
  return id;
}

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
}

/** Requests to `GET /api/prs/<id>` made while `ms` pass. */
async function detailRequests(page: Page, id: string, ms: number): Promise<number> {
  let count = 0;
  const onRequest = (r: { url: () => string }) => {
    if (new URL(r.url()).pathname === `/api/prs/${id}`) count++;
  };
  page.on('request', onRequest);
  await page.waitForTimeout(ms);
  page.off('request', onRequest);
  return count;
}

test.beforeEach(async ({ page }) => signIn(page));

test.describe('pull request list', () => {
  test('Repo and State filters work from the keyboard', async ({ page }) => {
    await page.goto('/prs');
    await expect(page.getByText(/of 42/).first()).toBeVisible();

    const repo = page.getByRole('button', { name: /^Repo filter/ });
    await repo.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Filter by repo' })).toBeVisible();
    await expect(page.getByPlaceholder('Filter repos')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/repo=/);
    await page.keyboard.press('Escape');
    await expect(repo).toHaveAccessibleName('Repo filter, 1 selected');

    const state = page.getByRole('button', { name: /^State filter/ });
    await state.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByPlaceholder('Filter states')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/state=/);
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('status').filter({ hasText: /^Showing \d+ of \d+ pull requests$/ }),
    ).toBeAttached();
  });

  test('a PR with blockers is red with a fail mark on every row', async ({ page }) => {
    await page.goto('/prs?blockers=yes');
    const rows = page.locator('tbody tr');
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const row = rows.nth(i);
      await expect(row.getByRole('img', { name: /out of 100, check failed/ })).toBeVisible();
      await expect(row.getByText('Check failed', { exact: true })).toBeAttached();
    }
  });

  test('the first click on Score sorts lowest first', async ({ page }) => {
    await page.goto('/prs');
    await page.getByRole('button', { name: /^Score, sort/ }).click();
    await expect(page).toHaveURL(/sort=score/);
    await expect(page).toHaveURL(/dir=asc/);
  });

  test('cards replace the table below 900 px, with a repo link and no overflow', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/prs');
    const cards = page.getByRole('list', { name: 'Pull requests' }).getByRole('listitem');
    await expect(cards).toHaveCount(20);
    await expect(page.locator('table')).toBeHidden();
    await expect(cards.first().getByRole('link', { name: /storefront|api|mobile/ })).toHaveAttribute(
      'href',
      /^\/repos\//,
    );
    await noOverflow(page);
  });

  test('the PR breadcrumb returns to the filtered list', async ({ page }) => {
    await page.goto('/prs?state=merged&sort=score&dir=asc');
    await page.locator('tbody tr a[href^="/prs/"]').first().click();
    await expect(page).toHaveURL(/\/prs\/[^/?]+/);
    await page
      .getByRole('navigation', { name: 'Breadcrumb' })
      .getByRole('link', { name: 'Pull requests' })
      .click();
    await expect(page).toHaveURL(/\/prs\?/);
    await expect(page).toHaveURL(/state=merged/);
    await expect(page).toHaveURL(/sort=score/);
  });
});

test.describe('PR page', () => {
  test('#234 shows a red 70 with the reason, its title, and the first finding above the fold', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/prs/${prId(234)}`);
    // The header dial (first) and the history row both name the score and the reason.
    await expect(
      page.getByRole('img', { name: 'Score 70 out of 100, check failed · 1 blocker' }).first(),
    ).toBeVisible();
    await expect(page).toHaveTitle(/^#234 .+ · 70 · Revo$/);
    await expect(page.getByText('Every point lost has a reason')).toBeVisible();
    const first = page.locator('article').first();
    await expect(first).toBeVisible();
    const top = await first.evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeLessThan(800);
    await expect(
      page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: REPO }),
    ).toHaveAttribute('href', /^\/repos\//);

    await page.goto(`/prs/${prId(278)}`);
    await expect(page).toHaveTitle(/^#278 /);
  });

  test('an unknown PR answers HTTP 404 with a heading and a way back', async ({ page }) => {
    const res = await page.goto('/prs/doesnotexist');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: 'Pull request not found' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to pull requests' })).toHaveAttribute('href', '/prs');
    await expect(page).toHaveTitle('Pull request not found · Revo');
  });

  test('an older review shows a banner until "Show the latest"', async ({ page }) => {
    const id = sql(
      `SELECT p.id FROM "PullRequest" p JOIN "Repo" r ON r.id = p."repoId"
       WHERE r."fullName" = '${REPO}'
         AND (SELECT count(*) FROM "Review" v WHERE v."pullRequestId" = p.id AND v.status = 'done') >= 2
         AND (SELECT v.status FROM "Review" v WHERE v."pullRequestId" = p.id ORDER BY v."createdAt" DESC LIMIT 1) = 'done'
       ORDER BY p.number LIMIT 1`,
    );
    expect(id).not.toBe('');
    await page.goto(`/prs/${id}`);
    const history = page.getByRole('complementary', { name: 'Review history and run details' });
    await history.getByRole('button').nth(1).click();
    await expect(page).toHaveURL(/review=/);
    await expect(page.getByText(/You are viewing the review of/)).toBeVisible();
    await expect(page.getByText(/The latest review scored \d+\./)).toBeVisible();
    await page.getByRole('button', { name: 'Show the latest' }).click();
    await expect(page).not.toHaveURL(/review=/);
    await expect(page.getByText(/You are viewing the review of/)).toBeHidden();
  });
});

test.describe('a review in flight on #278', () => {
  let reviewId = '';

  test.beforeAll(() => {
    reviewId = sql(`SELECT id FROM "Review" WHERE "pullRequestId" = '${prId(278)}' AND status = 'running'`);
    expect(reviewId, 'storefront #278 has a running review').not.toBe('');
  });

  // Back to the seed's state: a review that has not moved since it started. Not the value read
  // in beforeAll, which a run stopped before afterAll would have left changed.
  test.afterAll(() => {
    if (reviewId) sql(`UPDATE "Review" SET "updatedAt" = "createdAt" WHERE id = '${reviewId}'`);
  });

  test('in progress: the previous result stays, polling every 5 s, Review again explains why not', async ({
    page,
  }) => {
    sql(`UPDATE "Review" SET "updatedAt" = now() WHERE id = '${reviewId}'`);
    const id = prId(278);
    await page.goto(`/prs/${id}`);
    await expect(
      page.getByText(/Showing the previous review \(.+, score \d+\)\. A new review of .+ is in progress\./),
    ).toBeVisible();

    const again = page.getByRole('button', { name: 'Review again' });
    await expect(again).toHaveAttribute('aria-disabled', 'true');
    await expect(again).toHaveAccessibleDescription('A review is already queued or running.');
    expect(await page.locator('[tabindex="0"]').filter({ has: again }).count()).toBe(0);

    expect(await detailRequests(page, id, 12_000)).toBeGreaterThanOrEqual(2);
  });

  test('opened from the Overview feed, the stalled PR shows the previous result', async ({ page }) => {
    sql(`UPDATE "Review" SET "updatedAt" = now() - interval '2 days' WHERE id = '${reviewId}'`);
    const id = prId(278);
    const title = sql(`SELECT title FROM "PullRequest" WHERE id = '${id}'`);
    await page.goto('/overview?range=30d');
    const feed = page.getByRole('region', { name: 'Fresh off the queue' });
    const row = feed.getByRole('listitem').filter({ has: page.getByRole('link', { name: title }) });
    await expect(row.getByText('Stalled')).toBeVisible();
    await row.getByRole('link', { name: title }).click();
    await expect(page).toHaveURL(new RegExp(`/prs/${id}$`));
    await expect(page.getByText(/Showing the previous review .+ has stalled\./)).toBeVisible();
  });

  test('stalled: a warning, a Retry and no 5-second polling', async ({ page }) => {
    sql(`UPDATE "Review" SET "updatedAt" = now() - interval '2 days' WHERE id = '${reviewId}'`);
    const id = prId(278);
    await page.goto(`/prs/${id}`);
    await expect(page.getByText(/Showing the previous review .+ has stalled\./)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Review again' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );

    const history = page.getByRole('complementary', { name: 'Review history and run details' });
    await expect(history.getByText('Stalled')).toBeVisible();
    await history.getByRole('button').first().click();
    await expect(page.getByRole('heading', { name: 'This review seems stuck' })).toBeVisible();
    await expect(
      page.getByText(/has made no progress since .+ It may have lost its job\. Retry starts it again\./),
    ).toBeVisible();
    await expect(page.getByText('No run details: this review has not run yet.')).toBeVisible();

    expect(await detailRequests(page, id, 12_000)).toBeLessThanOrEqual(1);
  });
});
