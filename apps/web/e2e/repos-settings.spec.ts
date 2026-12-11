import { expect, test, type Page } from '@playwright/test';
import { signIn } from './support/pull-request';

/**
 * The Repos list and the repo Settings tab (repo-insights spec W1-D: N5, F7, F8,
 * F17, F19) against the seeded northwind-labs data on the scratch database.
 * Signed in as maya-chen (admin everywhere). Every saved change is put back
 * after each test.
 */

const REPO = 'northwind-labs/storefront';

type RepoRow = { id: string; fullName: string };
type SettingsPage = { settings: { enabled: boolean; reviewDrafts: boolean } };

let storefrontId = '';
let original: SettingsPage['settings'] | null = null;

/** At most 0: the page keeps a scrollbar gutter (`scrollbar-gutter: stable`), which `innerWidth` counts. */
async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const unsavedBar = (page: Page) => page.getByRole('region', { name: 'Unsaved changes' });
const draftsSwitch = (page: Page) => page.getByRole('switch', { name: 'Review draft PRs' });
const settingsUrl = () => `/repos/${storefrontId}?tab=settings`;

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await signIn(page);
  if (!storefrontId) {
    const repos = (await (await page.request.get('/api/repos')).json()) as { items: RepoRow[] };
    storefrontId = repos.items.find((r) => r.fullName === REPO)!.id;
  }
  if (!original) {
    const res = await page.request.get(`/api/repos/${storefrontId}/settings`);
    original = ((await res.json()) as SettingsPage).settings;
  }
});

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  if (!original) return;
  const res = await page.request.patch(`/api/repos/${storefrontId}/settings`, {
    data: { enabled: original.enabled, reviewDrafts: original.reviewDrafts },
  });
  expect(res.ok()).toBe(true);
});

test('the repo name opens the repo page and the gear opens its settings', async ({ page }) => {
  await page.goto('/repos');
  const row = page.getByRole('row', { name: new RegExp(REPO) });
  await row.getByRole('link', { name: /^storefront\b/ }).click();
  await expect(page).toHaveURL(new RegExp(`/repos/${storefrontId}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'storefront' })).toBeVisible();

  await page.goto('/repos');
  await page.getByRole('link', { name: `Settings for ${REPO}` }).click();
  await expect(page).toHaveURL(new RegExp(`/repos/${storefrontId}\\?tab=settings$`));
  await expect(page.getByRole('slider', { name: 'Fail the GitHub check below' })).toBeVisible();
});

test('pausing a repo shows Paused and Undo turns it back on', async ({ page }) => {
  await page.goto('/repos');
  const toggle = page.getByRole('switch', { name: `Reviews for ${REPO}` });
  await expect(toggle).toBeChecked();
  await expect(page.getByRole('columnheader', { name: 'PRs reviewed · 30 days' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Average score · 30 days' })).toBeVisible();

  await toggle.click();
  await expect(page.getByText('Reviews paused for storefront.')).toBeVisible();
  await expect(page.getByText('New pull requests are not reviewed.')).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(REPO) }).getByText('Paused')).toBeVisible();
  await expect(toggle).not.toBeChecked();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Reviews resumed for storefront.')).toBeVisible();
  await expect(toggle).toBeChecked();
  await expect(page.getByRole('row', { name: new RegExp(REPO) }).getByText('Paused')).toBeHidden();
});

test('the threshold slider says what fails the check', async ({ page }) => {
  await page.goto(settingsUrl());
  const slider = page.getByRole('slider', { name: 'Fail the GitHub check below' });
  await expect(page.getByText(/^Any blocker also fails the check\./)).toBeVisible();
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', '0, only blockers fail the check');
  await expect(page.getByText(/Below 70 a passing PR can read "Changes needed" in amber\./)).toBeVisible();
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', '100');
  await expect(page.getByText(/Below 70 a passing PR/)).toBeHidden();
  await unsavedBar(page).getByRole('button', { name: 'Discard' }).click();
  await expect(unsavedBar(page)).toBeHidden();
});

test('leaving dirty settings asks first, from a link and from a tab', async ({ page }) => {
  await page.goto(settingsUrl());
  const before = await draftsSwitch(page).isChecked();
  await draftsSwitch(page).click();
  await expect(unsavedBar(page)).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Trends' }).click();
  const dialog = page.getByRole('dialog', { name: 'Discard unsaved changes?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`tab=settings`));
  await expect(draftsSwitch(page)).toBeChecked({ checked: !before });

  await page.getByRole('tab', { name: 'Summary' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Discard and leave' }).click();
  await expect(page).not.toHaveURL(/tab=settings/);

  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(draftsSwitch(page)).toBeChecked({ checked: before });
  await expect(unsavedBar(page)).toBeHidden();
});

test('edits are kept across Back and Forward', async ({ page }) => {
  await page.goto(`/repos/${storefrontId}`);
  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/tab=settings/);
  const before = await draftsSwitch(page).isChecked();
  await draftsSwitch(page).click();
  await expect(unsavedBar(page)).toBeVisible();

  await page.goBack();
  await expect(page).not.toHaveURL(/tab=settings/);
  await page.goForward();
  await expect(page).toHaveURL(/tab=settings/);
  await expect(draftsSwitch(page)).toBeChecked({ checked: !before });
  await expect(unsavedBar(page)).toContainText('Unsaved changes kept from earlier');

  await unsavedBar(page).getByRole('button', { name: 'Discard' }).click();
  await expect(unsavedBar(page)).toBeHidden();
  await expect(draftsSwitch(page)).toBeChecked({ checked: before });
});

test('a failed save keeps the changes and says so inside the bar; ⌘S saves', async ({ page }) => {
  await page.route('**/api/repos/*/settings', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'INTERNAL', message: 'The database is not answering.' }),
        })
      : route.continue(),
  );
  await page.goto(settingsUrl());
  const before = await draftsSwitch(page).isChecked();
  await draftsSwitch(page).click();
  await unsavedBar(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(unsavedBar(page).getByRole('alert')).toHaveText(
    'Could not save: The database is not answering. Your changes are still here.',
  );
  await expect(draftsSwitch(page)).toBeChecked({ checked: !before });

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Settings saved')).toBeVisible();
  await expect(unsavedBar(page)).toBeHidden();
  await expect(draftsSwitch(page)).toBeChecked({ checked: !before });
});

test('#budget links land on the budget section', async ({ page }) => {
  await page.goto(`/repos/${storefrontId}/settings#budget`);
  await expect(page).toHaveURL(new RegExp(`/repos/${storefrontId}\\?tab=settings#budget$`));
  await expect(page.getByRole('heading', { name: 'Monthly budget' })).toBeInViewport();

  await page.goto(`${settingsUrl()}#budget`);
  await expect(page.getByRole('heading', { name: 'Monthly budget' })).toBeInViewport();
});

test('repos and settings fit at 320 and 768 without sideways scroll', async ({ page }) => {
  for (const viewport of [
    { width: 320, height: 700 },
    { width: 768, height: 1024 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/repos');
    // Cards below 900 px: every repo keeps its switch and its Settings button.
    await expect(page.getByRole('switch', { name: `Reviews for ${REPO}` })).toBeVisible();
    await expect(page.getByRole('link', { name: `Settings for ${REPO}` })).toBeVisible();
    await expect(page.getByRole('table')).toBeHidden();
    await page.waitForLoadState('networkidle');
    await noOverflow(page);

    await page.goto(settingsUrl());
    await expect(page.getByRole('slider', { name: 'Fail the GitHub check below' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await noOverflow(page);
  }
});
