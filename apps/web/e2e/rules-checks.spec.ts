import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './support/pull-request';

/**
 * Learned rules, custom checks and their trace on PR pages (repo-insights spec
 * 4.6, 4.7, W2-F) on the seeded scratch database (`E2E_DATABASE_URL`,
 * revo_rate; playwright.config.ts sets DATABASE_URL to it). Signed in as
 * maya-chen (Admin). Every change is undone in the UI and, whatever happens,
 * restored with psql in `afterAll`: storefront's rules and checks as they
 * were, and Maya's vote on the finding the test votes on.
 */
const REPO = 'northwind-labs/storefront';

function sql(query: string): string {
  return execFileSync('psql', [process.env.DATABASE_URL!, '-tAc', query], { encoding: 'utf8' }).trim();
}
const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;

const storefront = () => sql(`SELECT id FROM "Repo" WHERE "fullName" = '${REPO}'`);
const qualityTab = (repoId: string) => `/repos/${repoId}?tab=quality`;

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
}

test.describe.configure({ mode: 'serial' });

let repoId = '';
let rulesBefore = '';
let checksBefore: string[] = [];
let votedFinding = '';
let mayaId = '';

test.beforeAll(() => {
  repoId = storefront();
  expect(repoId, 'storefront is seeded').not.toBe('');
  mayaId = sql(`SELECT id FROM "User" WHERE login = 'maya-chen'`);
  rulesBefore = sql(
    `SELECT coalesce(json_agg(json_build_object('id', id, 'text', text, 'enabled', enabled, 'pathGlob', "pathGlob",
       'category', category, 'source', source, 'editedAt', "editedAt", 'editedBy', "editedBy")), '[]')
     FROM "RepoRule" WHERE "repoId" = '${repoId}'`,
  );
  checksBefore = sql(`SELECT id FROM "RepoCheck" WHERE "repoId" = '${repoId}'`).split('\n').filter(Boolean);
});

test.afterAll(() => {
  if (!repoId) return;
  const kept = (JSON.parse(rulesBefore) as { id: string }[]).map((r) => quote(r.id));
  sql(
    `DELETE FROM "RepoRule" WHERE "repoId" = '${repoId}'${kept.length ? ` AND id NOT IN (${kept.join(',')})` : ''}`,
  );
  sql(
    `UPDATE "RepoRule" r SET text = s.text, enabled = s.enabled, "pathGlob" = s."pathGlob", category = s.category,
       source = s.source::"RuleSource", "editedAt" = s."editedAt", "editedBy" = s."editedBy"
     FROM json_to_recordset(${quote(rulesBefore)}) AS s(id text, text text, enabled boolean, "pathGlob" text,
       category text, source text, "editedAt" timestamp(3), "editedBy" text)
     WHERE r.id = s.id`,
  );
  const checks = checksBefore.map(quote);
  sql(
    `DELETE FROM "RepoCheck" WHERE "repoId" = '${repoId}'${checks.length ? ` AND id NOT IN (${checks.join(',')})` : ''}`,
  );
  if (votedFinding && mayaId)
    sql(`DELETE FROM "Feedback" WHERE "findingId" = '${votedFinding}' AND "userId" = '${mayaId}'`);
});

test.beforeEach(async ({ page }) => signIn(page));

test.describe('learning from a Wrong vote', () => {
  test('a Wrong vote says what Revo will remember; Edit and Undo work, the vote stays', async ({ page }) => {
    // A confirmed finding of a PR's latest done review, with no vote from Maya and no rule yet.
    const row = sql(
      `SELECT f.id, r.id, r."pullRequestId" FROM "Finding" f
       JOIN "Review" r ON r.id = f."reviewId"
       WHERE r."repoId" = '${repoId}' AND r.status = 'done' AND f.verified
         AND r."createdAt" = (SELECT max(x."createdAt") FROM "Review" x WHERE x."pullRequestId" = r."pullRequestId" AND x.status = 'done')
         AND NOT EXISTS (SELECT 1 FROM "Feedback" fb WHERE fb."findingId" = f.id)
         AND NOT EXISTS (SELECT 1 FROM "RepoRule" rr WHERE rr."sourceFindingId" = f.id)
       ORDER BY r."createdAt" DESC, f.index LIMIT 1`,
    );
    const [findingId, reviewId, prId] = row.split('|');
    expect(findingId, 'a finding without votes is seeded').toBeTruthy();
    votedFinding = findingId!;

    await page.goto(`/prs/${prId}?review=${reviewId}`);
    const card = page.locator(`#finding-${findingId}`);
    await card.getByRole('button', { name: 'Wrong' }).click();
    const status = card.getByRole('status');
    await expect(status).toContainText('Revo will remember: Do not report');
    expect(sql(`SELECT count(*) FROM "RepoRule" WHERE "sourceFindingId" = '${findingId}' AND enabled`)).toBe(
      '1',
    );

    // Edit opens the rule dialog (fits at 375 px).
    await page.setViewportSize({ width: 375, height: 740 });
    await status.getByRole('button', { name: 'Edit' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit the rule' });
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    await noOverflow(page);
    await dialog.getByLabel('Folder or files').fill('src/**');
    await dialog.getByRole('button', { name: 'Save rule' }).click();
    await expect(dialog).toBeHidden();
    expect(sql(`SELECT "pathGlob" FROM "RepoRule" WHERE "sourceFindingId" = '${findingId}'`)).toBe('src/**');
    await page.setViewportSize({ width: 1280, height: 800 });

    // Undo deletes the rule and keeps the vote.
    await status.getByRole('button', { name: 'Undo' }).click();
    await expect(status).toContainText('Rule removed. Your vote is saved.');
    expect(sql(`SELECT count(*) FROM "RepoRule" WHERE "sourceFindingId" = '${findingId}'`)).toBe('0');
    await expect(card.getByRole('button', { name: 'Wrong' })).toHaveAttribute('aria-pressed', 'true');

    // Taking the vote back restores the finding as it was.
    await card.getByRole('button', { name: 'Wrong' }).click();
    await expect(card.getByRole('button', { name: 'Wrong' })).toHaveAttribute('aria-pressed', 'false');
    await expect
      .poll(() =>
        sql(`SELECT count(*) FROM "Feedback" WHERE "findingId" = '${findingId}' AND "userId" = '${mayaId}'`),
      )
      .toBe('0');
  });
});

test.describe('What Revo learned', () => {
  test('edits a rule and switches it off and on', async ({ page }) => {
    const ruleId = sql(
      `SELECT id FROM "RepoRule" WHERE "repoId" = '${repoId}' AND source = 'manual' AND enabled AND text LIKE '%parseInt%'`,
    );
    expect(ruleId, 'the parseInt rule is seeded').not.toBe('');
    await page.goto(`${qualityTab(repoId)}#rule-${ruleId}`);
    const row = page.locator(`#rule-${ruleId}`);
    await expect(row).toBeInViewport();
    await expect(row).toContainText('Applies to src/** · Bug');
    await expect(row).toContainText(/hid \d+ findings?/);

    await row.getByRole('button', { name: /^Edit rule/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit the rule' });
    await dialog
      .getByLabel('Rule', { exact: true })
      .fill('Do not report parseInt without a radix anywhere in src.');
    await dialog.getByRole('button', { name: 'Save rule' }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toContainText('Do not report parseInt without a radix anywhere in src.');
    await expect(row).toContainText('edited by maya-chen');

    const toggle = row.getByRole('switch', { name: 'Use this rule' });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect.poll(() => sql(`SELECT enabled FROM "RepoRule" WHERE id = '${ruleId}'`)).toBe('f');
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect.poll(() => sql(`SELECT enabled FROM "RepoRule" WHERE id = '${ruleId}'`)).toBe('t');
  });

  test('turns on the suggestion from a resolved thread, then off again', async ({ page }) => {
    const ruleId = sql(
      `SELECT id FROM "RepoRule" WHERE "repoId" = '${repoId}' AND source = 'github_resolved' AND NOT enabled AND "editedAt" IS NULL`,
    );
    expect(ruleId, 'the resolved-thread suggestion is seeded').not.toBe('');
    await page.goto(`${qualityTab(repoId)}#rules`);
    const suggested = page.getByRole('region', { name: /^Suggested/ });
    const row = suggested.locator(`#rule-${ruleId}`);
    await expect(row).toContainText('Suggested from a resolved thread on');
    await expect(row).toContainText('resolved by jonas-weber');

    await row.getByRole('button', { name: /^Turn on/ }).click();
    const listed = page.getByRole('list', { name: 'Rules' }).locator(`#rule-${ruleId}`);
    const toggle = listed.getByRole('switch', { name: 'Use this rule' });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect.poll(() => sql(`SELECT enabled FROM "RepoRule" WHERE id = '${ruleId}'`)).toBe('f');
  });
});

test.describe('Custom checks', () => {
  test('adds a check and deletes it', async ({ page }) => {
    await page.goto(`${qualityTab(repoId)}#checks`);
    const panel = page.locator('#checks');
    await expect(panel).toContainText('Checks never change the score.');
    await panel.getByRole('button', { name: 'Add a check' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a check' });
    await expect(dialog.getByLabel('What to check')).toHaveAttribute(
      'placeholder',
      'Never call console.log in src/; use the logger.',
    );
    await dialog.getByLabel('Name').fill('No debugger statements');
    await dialog.getByLabel('What to check').fill('Never leave a `debugger` statement in src/.');
    await dialog.getByRole('radio', { name: /^Error/ }).check();
    await dialog.getByRole('button', { name: 'Add check' }).click();
    await expect(dialog).toBeHidden();

    const row = panel.getByRole('listitem').filter({ hasText: 'No debugger statements' });
    await expect(row).toContainText('Error');
    await expect(row).toContainText('Not run in a review yet');
    await row.getByRole('button', { name: 'Delete check No debugger statements' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete this check?' });
    await confirm.getByRole('button', { name: 'Delete check' }).click();
    await expect(row).toHaveCount(0);
    expect(sql(`SELECT count(*) FROM "RepoCheck" WHERE name = 'No debugger statements'`)).toBe('0');
  });
});

test.describe('PR page', () => {
  test('a failed error-mode check next to a passing score', async ({ page }) => {
    const row = sql(
      `SELECT r.id, r."pullRequestId" FROM "Review" r
       WHERE r."repoId" = '${repoId}' AND r.status = 'done' AND r.passed AND r."checksFailed" > 0
       ORDER BY r."createdAt" DESC LIMIT 1`,
    );
    const [reviewId, prId] = row.split('|');
    expect(reviewId, 'a passing review with a failed error-mode check is seeded').toBeTruthy();
    await page.goto(`/prs/${prId}?review=${reviewId}`);

    // The dial keeps the score's colour and says the check failed, in bad-ink, with the reason.
    const dial = page.getByRole('img', { name: /custom check failed$/ }).first();
    await expect(dial).toBeVisible();
    await expect(dial).toContainText('custom check');
    await expect(dial.getByText('Check failed', { exact: true }).locator('..')).toHaveClass(/text-bad-ink/);

    const checks = page.getByRole('button', { name: /^Custom checks/ });
    await expect(checks).toContainText('1 failed (error)');
    await expect(
      page.getByText(
        'Checks never change the score. A failed check in error mode fails the Revo check on GitHub.',
      ),
    ).toBeVisible();
    await checks.click();
    await expect(page.getByText('console.log(cart)')).toBeVisible();
    const location = page.getByRole('link', { name: /src\/app\/api\/checkout\/route\.ts:34/ });
    await expect(location).toHaveAttribute(
      'href',
      /\/blob\/[0-9a-f]+\/src\/app\/api\/checkout\/route\.ts#L34$/,
    );
  });

  test('findings hidden by rules open the rejected list and link to their rule', async ({ page }) => {
    const row = sql(
      `SELECT r.id, r."pullRequestId", count(*) FROM "Finding" f JOIN "Review" r ON r.id = f."reviewId"
       WHERE r."repoId" = '${repoId}' AND r.status = 'done' AND NOT f.verified AND f."suppressedByRuleId" IS NOT NULL
       GROUP BY r.id ORDER BY r."createdAt" DESC LIMIT 1`,
    );
    const [reviewId, prId, count] = row.split('|');
    expect(reviewId, 'a review with rule-hidden findings is seeded').toBeTruthy();
    await page.goto(`/prs/${prId}?review=${reviewId}`);

    const n = Number(count);
    const hidden = page.getByRole('button', {
      name: `${n} ${n === 1 ? 'finding' : 'findings'} hidden by rules`,
    });
    await hidden.click();
    await expect(page.getByText(`Showing the ${n} hidden by rules.`)).toBeVisible();
    await expect(page.getByText('Hidden by rule', { exact: true })).toHaveCount(n);
    const link = page.getByRole('link', { name: 'See the rule' }).first();
    await expect(link).toHaveAttribute('href', new RegExp(`^/repos/${repoId}\\?tab=quality#rule-`));
    await link.click();
    await expect(page).toHaveURL(/tab=quality#rule-/);
    const target = new URL(page.url()).hash.slice(1);
    await expect(page.locator(`#${target}`)).toBeInViewport();
  });
});
