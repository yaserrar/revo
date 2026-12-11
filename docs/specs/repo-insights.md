# Repo insights, navigation and trust fixes — implementation spec

Status: ready to build · Written 2026-12-10 · Applies to `/Users/user/Desktop/Projects/asrar/revo`

Read `AGENTS.md` first. Everything in it still holds (no commits, tokens only, iconsax Bulk only, Recharts
with the chart theme, nuqs for URL state, RHF + Zod forms, every list has an empty and an error state,
WCAG AA, dialogs fit at 375 px, `REVO_ENGINE=fake`, shared files additive only). This spec adds rules on
top; where it is more specific, it wins.

The user asked for three things, in this order:

- **A. Navigation:** a breadcrumb with a repo switcher, tabs in the URL, repos in the command palette,
  and clickable repo names. The floating top nav stays: no sidebar.
- **B. The UX fixes first:** every must-fix, high and medium issue from the two-model review, and the
  cheap low ones.
- **C. Features 1 to 9** on a new repo page `/repos/[id]`.

Work is split into **Wave 1** (A + B) and **Wave 2** (C). Section 9 lists the work packages.

---

## 0. Data safety (read before anything else)

- **`revo_dev` holds the user's real data.** Never seed it, never run e2e or browser checks against it,
  never run `migrate dev`, `migrate deploy` or `migrate reset` against it. Do not open `.env`. Never type
  `P db:migrate`, `P db:deploy` or a bare `prisma migrate …`: without a `DATABASE_URL=` prefix they reach
  `revo_dev` through `prisma.config.ts`. Migrations on scratch databases go through
  `packages/db/scripts/migrate-scratch.mjs` only (below).
- **The user's own dev server and worker.** `pnpm dev` runs `next dev` and `tsx watch` on `revo_dev`, and
  both reload on every file an agent saves, so half-built code would run against real data. **Pre-flight
  for W1-0 and W2-0** (and repeated by every package before its first edit):
  `lsof -nP -iTCP:3830 -sTCP:LISTEN; pgrep -fl 'apps/worker|@revo/worker'`. If either prints anything,
  stop and report to the orchestrator that the user must stop `pnpm dev` for the wave. Never kill those
  processes.
- **From W2-0 on, the app on `revo_dev` does not work until the user runs `pnpm db:deploy`.** W2-0
  regenerates the Prisma client with the new columns (`Review.checksFailed`, `PullRequest.additions`, …);
  every default `select` on `revo_dev` then fails until the wave 2 migration is applied there. W2-0 puts
  that command at the **top** of its hand-off, and W2-Z repeats it at the top of the final report.
- **Unit and integration tests** use `revo_test` (`TEST_DATABASE_URL`, forced by `vitest.config.ts`). They
  create their own rows with random ids and delete them afterwards.
- **Browser checks, screenshots and Playwright e2e** use the scratch database **`revo_rate`**
  (`postgresql://user@localhost:5433/revo_rate`), seeded with northwind-labs. Environment variables
  always win over the root `.env` (checked: `dotenv-cli` without `-o`, `tsx --env-file-if-exists`,
  `node --env-file` and `process.loadEnvFile` all keep an existing variable), so prefixing a command
  with `DATABASE_URL=…/revo_rate` points it at `revo_rate`.
- **Pointing e2e at `revo_rate`** (built in W1-0, section 9):
  - `apps/web/playwright.config.ts` reads `E2E_DATABASE_URL` (default
    `postgresql://user@localhost:5433/revo_rate`), **throws if the database name is `revo_dev`**, then
    sets `process.env.DATABASE_URL = E2E_DATABASE_URL`, `process.env.REVO_QUEUE_PREFIX ??= 'revo-e2e'`
    and `process.env.REVO_OWNER_ACCOUNTS = 'northwind-labs'` (the demo account is never free-tier
    limited, whatever the root `.env` says and however many seeded reviews fall in this month) before
    defining `webServer`. The web server command and `startWorker()` both inherit `process.env`, so the
    app, the worker and the e2e helpers all use `revo_rate`.
  - The **web** server entry gets `reuseExistingServer: false`: Playwright fails when the port is taken
    instead of sending the suite to whatever answers there (a `next start -p 3831` left on `revo_dev`
    would otherwise receive votes, settings, rules and digests). The mock GitHub entry keeps `true`
    (it holds no data).
  - `apps/web/e2e/pipeline.spec.ts` line ~246 uses `process.env.DATABASE_URL` instead of
    `rootEnv().DATABASE_URL` for its `psql` checks.
  - The web server port comes from `PLAYWRIGHT_BASE_URL` (`new URL(BASE_URL).port`, default 3831)
    instead of the hard-coded `-p 3831`.
- **Seed guard** (W1-0): new pure function `assertSeedTarget(databaseUrl, allow = process.env.REVO_SEED_ALLOW)`
  in `packages/db/src/seed-guard.ts`. It is an **allowlist**: the database name must be `revo_rate`,
  `revo_test` or `revo_shots`, or equal `REVO_SEED_ALLOW` (for a newcomer's own fresh database; `README.md`
  says so, W1-Z). Anything else prints `Refusing to seed <name>: it is not a scratch database. If it holds
nothing you need, run again with REVO_SEED_ALLOW=<name>.` and exits 1. Unit tested in
  `packages/db/test/seed-guard.test.ts` with URL strings only (`revo_dev` refused, the three scratch names
  allowed, `REVO_SEED_ALLOW` match allowed, query strings, missing names, other names refused).
  `packages/db/prisma/seed/index.ts` calls it on its first lines, before `createPrismaClient()`.
  **Agents never set `REVO_SEED_ALLOW`.**
- **Scratch migrations** (W1-0): `packages/db/scripts/migrate-scratch.mjs` requires `E2E_DATABASE_URL`,
  refuses any database not in the seed allowlist (plain `.mjs`, so it exports its own `SCRATCH_DATABASES`
  copy; `seed-guard.test.ts` imports both lists and asserts they are equal; `REVO_SEED_ALLOW` is **not**
  honoured here), runs `prisma migrate status`, prints
  the database name, then `prisma migrate deploy`, both with `DATABASE_URL` set to that URL.
- **Preparing `revo_rate`:**
  ```sh
  export R=postgresql://user@localhost:5433/revo_rate
  E2E_DATABASE_URL=$R node packages/db/scripts/migrate-scratch.mjs   # prints database "revo_rate", then deploys
  DATABASE_URL=$R npx -y pnpm@10.34.9 db:seed
  ```
- **The wave 2 migration is never applied to `revo_dev` by an agent.** It is written by W2-0 with
  `prisma migrate diff` against `revo_rate` (non-interactive; section 5), deployed to `revo_rate` with
  `migrate-scratch.mjs` and to `revo_test` with `pnpm db:test:prepare`, and the user applies it to
  `revo_dev` with `pnpm db:deploy` (it is additive).

### Shared machine rules for parallel packages

- One working tree, several agents. **Edit only the files your package owns** (section 9). If a file you
  do not own fails typecheck or lint, wait and re-run; do not fix it.
- **Two phases per wave.** Phase 1 (all parallel packages at once): code, typecheck, lint, unit and
  integration tests. No `next build`, no browser. Phase 2 starts when **every** parallel package of the
  wave reports phase 1 green, so `next build` type-checks a stable tree: browser checks run **one package
  at a time** in a fixed order (wave 1: A, B, C, D, E; wave 2: A, F, G), and fixes in phase 2 stay inside
  the package's own files.
- **The web build lock.** `next build` and `next typegen` write `apps/web/.next`, and the machine has
  16 GB. Every step that builds the web app, starts `next start`, runs Playwright or takes screenshots
  holds a lock at the fixed path **`/tmp/revo-web.lock`** (never `$TMPDIR`: sandboxed shells get different
  `TMPDIR`s). Take it with `mkdir /tmp/revo-web.lock` (atomic; retry every 30 s while it exists), then
  write `/tmp/revo-web.lock/owner` = `<package id> <port> <ISO start time>`; release with
  `rm -rf /tmp/revo-web.lock` when done, even on failure. A lock older than 20 minutes whose port has no
  listener (`lsof -nP -iTCP:<port> -sTCP:LISTEN` prints nothing) is stale and may be removed. Inside the
  lock, use your package's port (section 9) and stop every server, worker and browser you started before
  releasing it. The mock GitHub on 4830 is shared (`reuseExistingServer`); stop it only if you started it.
- **AGENTS.md** is edited only by the first package (W1-0 / W2-0) and the last package (W1-Z / W2-Z) of
  each wave. Other packages put their "Shared changes log" lines and any AGENTS.md wording in their
  hand-off report; the Z package appends them.
- No commits. No real Claude calls (`REVO_ENGINE=fake` everywhere).

---

## 1. Goals and non-goals

### Goals

1. A manager can trust every number on screen: one window model, one definition per metric with its
   unit, one pass/fail colour model, charts that never invent values.
2. A repo has a home: `/repos/[id]` with five tabs in the URL, reachable from every repo name, the
   breadcrumb switcher and the command palette.
3. Revo shows its own value per repo: what it caught and what got fixed (1), what it learned from
   dismissals (6), custom checks in plain English (7).
4. Context around the reviews, kept calm and secondary: PR flow (2), hotspots (3), ownership (4),
   dependency health (8), trends from daily snapshots (5), a weekly digest (9).
5. Keyboard, screen reader, tablet and touch work everywhere the review found gaps.

### Non-goals

- A sidebar or any change to the floating top nav pattern.
- New GitHub App events or permissions. Everything here works with today's `pull_requests: write`,
  `checks: write`, `contents: read`, `metadata: read` and the `pull_request` event (section 4.2 says how).
- Any real Claude call, any extra AI call per review, or "test this check against a recent PR" (it
  would need an AI call).
- Per-person rankings, leaderboards, colour grading of people, treemaps.
- A paid email provider. Email goes through SMTP (`nodemailer`) or a log folder.
- Ecosystems other than npm (package.json + lockfiles) and PyPI (`requirements.txt` pins).
- Applying the wave 2 migration to `revo_dev`, committing, deploying, running Docker.

---

## D. Shared definitions (used by every section)

### D1. Time windows

New browser-safe module `packages/shared/src/windows.ts` (W1-0), exported from the shared index:

```ts
export const INSIGHT_RANGES = ['7d', '30d', '90d'] as const;
export type InsightRange = (typeof INSIGHT_RANGES)[number];
export const RANGE_DAYS: Record<InsightRange, number> = { '7d': 7, '30d': 30, '90d': 90 };
export const RANGE_LABELS: Record<InsightRange, string> = {
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
};

export type ResolvedWindow = {
  range: InsightRange;
  days: number;
  /** Midnight UTC, (days - 1) days before today: today counts as day `days`. */
  from: Date;
  /** `now` (today is partial). */
  to: Date;
  /**
   * The window just before, cut at the same elapsed time: [from - days, to - days).
   * At 00:30 UTC the current 7d window holds 6 full days + 30 min, and so does the previous one,
   * so count and sum deltas do not read as a drop every morning.
   */
  previousFrom: Date;
  previousTo: Date;
  /** 'day' for 7d, 'week' (ISO, Monday, like date_trunc('week')) for 30d and 90d. */
  bucket: 'day' | 'week';
};
export function resolveWindow(range: InsightRange, now?: Date): ResolvedWindow;
```

- Every windowed number in the app (overview, trends, repo page, snapshots, digest) uses
  `resolveWindow`. The rolling `now - 7 * 24 h` windows in `overview.service.ts` go away.
- `from` equals today's `windowStart(days, now)` in `apps/web/src/lib/time-buckets.ts`, so the trends
  page, which already uses it, does not change meaning.
- Deltas always compare the current window with `previousFrom..previousTo`, and the UI says so
  ("−9 vs the previous 7 days"). No headline is computed from any other window.
- Monthly budget numbers are the only exception: budgets are monthly, so the spend tile is labelled
  with the month ("Spent · December") and never says "7 days".
- Unit test: `packages/shared/test/windows.test.ts` (7d at 00:30 UTC, at 23:59 UTC, 30d bucket week,
  previous window length equals current length to the millisecond, `previousTo = to - days`).
- Every tile label states its window (`Average score · 30 days`), on Overview, Trends and the repo page.
- Repo links on a page that has a `range` (Overview, Trends) carry it (`/repos/<id>?range=7d`), so the
  window does not silently change between pages. Links without a source range (palette, breadcrumb,
  `/repos`) open the repo page at its default `30d`.

### D2. Metric glossary

New module `packages/shared/src/metric-labels.ts` (W1-0 creates it with the wave 1 rows; W2-0 adds the
wave 2 rows): `METRICS: Record<MetricKey, { label: string; unit: string; definition: string }>`. The UI
uses `label` for headings, `unit` after numbers, `definition` for the one-line footnote or tooltip. The
digest uses the same strings.

| Key                      | Label                      | Unit           | Definition (exact UI text)                                                                                                                         |
| ------------------------ | -------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `avgScore`               | Average score              | / 100          | Mean score of finished reviews in the window, one value per review.                                                                                |
| `prsReviewed`            | PRs reviewed               | PRs            | Pull requests with at least one finished review in the window.                                                                                     |
| `reviewRuns`             | Review runs                | runs           | Finished reviews in the window. A PR reviewed after 3 pushes counts 3.                                                                             |
| `precision`              | Precision                  | % voted useful | Useful votes ÷ (useful + wrong votes) in the window, from the dashboard and GitHub 👍/👎.                                                          |
| `costPerPr`              | Cost per PR                | USD            | Money spent in the window ÷ PRs reviewed in the window.                                                                                            |
| `spentMonth`             | Spent this month           | USD            | Money spent since the 1st of the month (UTC), against the monthly budget.                                                                          |
| `fixRate` (W2)           | Fix rate                   | % fixed        | Problems fixed by a later push ÷ problems Revo raised, for PRs reviewed in the window. Problems still open on open PRs count as raised, not fixed. |
| `costPerMergedPr` (W2)   | Cost per merged PR         | USD            | All money spent on PRs merged in the window that Revo reviewed ÷ the number of those PRs.                                                          |
| `timeToFirstReview` (W2) | Time to first human review | hours          | From PR opened to the first review by a person other than the author or a bot.                                                                     |
| `timeToMerge` (W2)       | Time to merge              | hours          | From PR opened to merge, for PRs merged in the window.                                                                                             |
| `stalePrs` (W2)          | Stale PRs                  | PRs            | Open, non-draft PRs with no activity on GitHub and no Revo review for 7 days or more.                                                              |

`prsReviewed` and `avgScore` on `/repos`, the repo header and the wave 1 repo Summary use the fixed
`resolveWindow('30d')` and are labelled `PRs reviewed · 30 days` and `Average score · 30 days` (W1-D
changes `reposService.list`: today its PR count is all-time). Acceptance: `/repos` storefront
`PRs reviewed · 30 days` equals `/trends?repo=<storefront>&range=30d` PRs reviewed (W1-Z adds this case to `dashboard.integration.test.ts` once W1-B's and W1-D's changes are
both in).

Naming rule: **"Precision" always means votes, "Fix rate" always means pushes.** They are never shown
without their unit text ("89% voted useful · 24 of 27 votes", "65% fixed · 31 of 48").

### D3. Pass/fail colour model

New module `packages/shared/src/verdict.ts` (W1-0):

```ts
export type VerdictInput = {
  score: number | null;
  /** Review.passed: no blocker and score >= threshold. */
  passed: boolean | null;
  /** Wave 2: false when an error-mode custom check failed. Undefined = no custom checks. */
  checkPassed?: boolean | null;
  /** Optional, to name the reason: blocker count of the review and the repo threshold. */
  blockers?: number;
  threshold?: number | null;
};
export type Verdict = {
  /** Ring and number colour. 'none' when there is no score. */
  tone: Tone | 'none';
  /** The GitHub check failed (score verdict or an error-mode check). */
  failed: boolean;
  /** Why it failed; null when it passed, or when the inputs cannot tell. */
  reason: 'blocker' | 'score' | 'custom_check' | null;
  /** Text under the number (rules below). */
  label: string;
};
export function verdictOf(input: VerdictInput): Verdict;
```

Rules:

- `passed === false` → tone `bad`, `failed = true`. Reason `blocker` when `blockers > 0`
  (label `Check failed · 1 blocker` / `· 2 blockers`), else `score` when `threshold` is given (label
  `Check failed · below 75`), else label `Check failed`.
- `passed === true` → tone `scoreTone(score)` but never `bad` (a passing PR is at worst `warn`). Label
  `SCORE_LABEL_TEXT[scoreLabel(score)]`, the same words as the GitHub comment. With a threshold below 70 a
  passing 60 therefore reads `Changes needed` in amber with a pass mark; the settings slider helper says so
  (F7).
- `checkPassed === false` with `passed === true` → tone stays from the score (checks never change the
  score), `failed = true`, reason `custom_check`, label `Check failed · custom check`. Surfaces render the
  label and the `CheckMark` in `bad-ink` whenever `failed`, so the fail signal is red even when the ring
  is green.
- No score → tone `none`, reason null, label from the review state as today.
- `verdict.test.ts` covers each row, including threshold 50 + score 60 and a green 95 with a failed check.

Every surface that shows a score uses it: `ScoreBadge`, `ScoreDial`, PR list rows (score cell + check
mark), latest reviews, command palette PR items, PR header, review history, the 7-day bars (bars below
the threshold tinted `bad`), digest. The landing page copy already says "The GitHub check fails on any
blocker"; that is now what the screen shows.

### D4. Number formatting

New module `packages/shared/src/format.ts` (W1-0), re-exported by `apps/web/src/lib/format.ts`:

- `formatMoney(usd)`: `$0.00` for 0, `<$0.01` for `0 < usd < 0.01`, otherwise 2 decimals with thousands
  separators (`$1,204.50`). The exact value goes in a `title` attribute where it matters (run details).
- `formatPercentValue(ratio)`: integer percent string without the sign; the UI renders the `%` at the
  same size as the number (`89%`), never as a tiny suffix.
- `formatHours(h)`: `<1 h`, `5 h`, `2.5 d` (≥ 48 h shows days with one decimal).
- All numbers in tables and tiles use the `tabular` class.
- `formatUsd` (4 decimals for sub-cent) stays for `lib/format.test.ts` compatibility but no new UI uses
  it; wave 1 replaces every UI call with `formatMoney` (grep must find `formatUsd(` only in
  `lib/format.ts`, its test and server text that is not displayed in a table).

### D5. Review freshness

`ReviewDto` (shared `dto.ts`) gains `updatedAt: string` and `stale: boolean` (server computed with
`isStaleInFlight(review, now)`: queued/running untouched for `REVIEW_STALE_AFTER_MS`, 30 min). Both
presenters compute it (W1-0): `presentReview(r, now = new Date())` and
`presentPullRequestSummary(p, now = new Date())`, which already receive full `Review` rows, so no list
SQL changes.
`PullRequestSummaryDto.latestReview` adds `'stale'` to its `Pick`. `ReviewFeedItemDto` (overview) gains
`stale`. Wave 2 adds `checkPassed: boolean | null` and `checksFailed: number` the same way.

---

## 2. Navigation (A)

Owner: W1-A unless noted. Floating top nav unchanged; `isNavActive` already highlights "Repos" on
`/repos/<id>` and "Pull requests" on `/prs/<id>`.

### N1. Repo page shell `/repos/[id]`

- `app/(app)/repos/[id]/page.tsx` (server): `requireUser()`, `accessibleRepoIds`, load the repo through
  `repoPageService.get(id, repoIds)`; inaccessible or unknown → `notFound()` (real 404, see F14).
  `generateMetadata` → title `northwind-labs/storefront` (root template adds ` · Revo`). Renders
  `<Suspense fallback={<RepoPageSkeleton/>}><RepoPageView id={id} /></Suspense>`.
- `components/repo-page/repo-page-view.tsx` (client):
  - Breadcrumb (N2) above `PageHeader`; it **replaces the eyebrow** on repo and PR pages (no eyebrow
    there).
  - `PageHeader`: title = repo name (serif), description = one status line
    `Reviews on · Sonnet 5.5 · fails below 70 · $4.12 of $20.00 this month` (or `Reviews paused`),
    actions = `Open on GitHub` (outline, `target="_blank" rel="noreferrer"`), meta = Model, Paid by,
    Last review, `PRs reviewed · 30 days` (same values as the `/repos` row, from the same DTO, so they
    always match).
  - Tabs (N3) and the active tab's panel.
- Wave 1 tabs: **Summary** and **Settings**. Wave 2 adds **Review quality**, **Code health**, **Flow**.
  Final order: Summary · Review quality · Code health · Flow · Settings.
- Wave 1 Summary tab (replaced in wave 2): no range toggle (its numbers have fixed windows); four
  `StatCard`s from `RepoRowDto` (`PRs reviewed · 30 days`, `Average score · 30 days`, `Last review`,
  `Spent · December` with the budget meter), the repo's 5 most recently
  reviewed PRs (`usePullRequests({ repo: [id], pageSize: 5, sort: 'lastReviewed' })`, rows like
  `LatestReviews`), and two links: `All pull requests` → `/prs?repo=<id>`, `Trends for this repo` →
  `/trends?repo=<id>`. Empty state: "No reviews yet. Revo reviews the next pull request opened on this
  repo." Error state with retry.
- API `GET /api/repos/[id]` → `RepoPageDto` (new `apps/web/src/types/repo-page.ts`):
  ```ts
  type RepoPageDto = {
    repo: RepoRowDto; // same shape and numbers as GET /api/repos rows
    installation: InstallationDto;
    permission: RepoPermission;
    canEdit: boolean; // canEditRepoSettings(permission)
    threshold: number; // RepoSettings.threshold (default 70)
    paidBy: string; // same text as the settings page meta
  };
  ```
  Service `server/modules/repos/repo-page.service.ts` reuses `reposService.list([id], now)` for the row.
- Hooks: `hooks/repo-page.ts` `useRepoPage(id)` with key `qk.repos.detail(id)` (added to
  `lib/query-keys.ts` by W1-0). Client `services/api/repo-page.ts`.
- Old route: `app/(app)/repos/[id]/settings/page.tsx` becomes
  `redirect('/repos/' + id + '?tab=settings')`. Browsers keep the URL fragment across a redirect that has
  none, so `/repos/<id>/settings#budget` lands on `/repos/<id>?tab=settings#budget`. All internal links
  are updated to the new URL directly (budget banner, palette, repos table gear).
- Settings tab body: `RepoSettingsTab` exported by W1-D from `components/repos/repo-settings-view.tsx`
  (props `{ repoId: string }`; no `PageHeader`, no back link). On mount, after data loads, if
  `location.hash` is `#budget` it scrolls `#budget` into view (`scroll-mt-28`).
- Acceptance: `/repos/<storefront id>` shows h1 `storefront`; `/repos/<id>/settings#budget` ends at
  `?tab=settings#budget` scrolled to section 07; `/repos/nope` returns HTTP 404 inside the app shell.

### N2. Breadcrumb with repo switcher

- `components/layout/breadcrumb.tsx` (W1-0, shared, new): `Breadcrumb({ items: { label: ReactNode;
href?: string }[] })` → `<nav aria-label="Breadcrumb"><ol>` with `/` separators (`aria-hidden`),
  last item `aria-current="page"`, 13 px sans, links `text-ink-soft hover:text-foreground`, each link
  wrapped in the `hit-area` utility (F20).
- Repo page: `Repos / northwind-labs / storefront ▾`. `Repos` → `/repos`; `northwind-labs` is plain
  text; `storefront ▾` is the **repo switcher** (`components/repo-page/repo-switcher.tsx`, W1-A):
  - Button (ghost, `aria-haspopup="dialog"`, `aria-label="Switch repo, current: northwind-labs/storefront"`)
    with `ArrowDown2` icon.
  - `Popover` + cmdk `Command` **with a `CommandInput`** (placeholder "Find a repo"), groups per owner
    (`CommandGroup heading="northwind-labs"`), item `value = fullName`, current repo marked with
    `TickCircle` and `aria-selected`. Data: `useRepos()`.
  - Selecting navigates to `/repos/<newId>?tab=<current tab>&range=<current range>` (keeps the tab and
    the window; drops tab-specific params such as `depth`). Respects the unsaved-changes guard (F17).
  - Fits at 375 px (`w-[min(22rem,calc(100vw-2rem))]`), `CommandList` max height `min(60vh,24rem)`.
  - With exactly one accessible repo the crumb is plain text (no button, no popover).
- PR page (W1-C): `Pull requests / northwind-labs/storefront / #234`. `Pull requests` links to the last
  PR list URL the user had (`useUiStore.lastPrListSearch`: a same-origin path + query string starting
  with `/prs`, never another origin; default `/prs`; added to `ui.store.ts` by **W1-0** with
  `setLastPrListSearch(s)`, which ignores values not starting with `/prs`; `PrsView` sets it on every URL
  change); the repo crumb links to `/repos/<id>`. Replaces the "Pull requests" back link and the GitHub
  eyebrow link in `pr-header.tsx`; `Open on GitHub` stays as a button.
- Acceptance: keyboard: Tab to the switcher, Enter opens, typing filters, ArrowDown + Enter switches and
  keeps `?tab=settings`; Escape returns focus to the switcher button.

### N3. Tabs in the URL

- `components/repo-page/tabs.ts`: `REPO_TABS = ['summary', 'quality', 'health', 'flow', 'settings'] as
const` (wave 1 uses `['summary', 'settings']`; wave 2 widens the tuple), labels `Summary`,
  `Review quality`, `Code health`, `Flow`, `Settings`.
- State: `useQueryState('tab', parseAsStringLiteral(REPO_TABS).withDefault('summary').withOptions({
history: 'push', scroll: false }))`. `push` so Back returns to the previous tab; filters inside tabs
  keep `replace`. Unknown values fall back to `summary`.
- UI: `components/ui/tabs.tsx` `Tabs` + `TabsList variant="line"` with **`activationMode="manual"`**
  (Radix: arrow keys move focus between tabs, Enter or Space activates; `role="tablist"`), so arrowing
  across tabs does not push history entries, mount panels and fetch, or open the unsaved-changes dialog.
  The list scrolls horizontally on phones with an edge fade, no wrapping. Each tab `min-h-11` on coarse
  pointers (not `hit-area`: the line variant draws its underline with `::after`). Only the active panel
  mounts (`forceMount` off), so inactive tabs do no fetching.
- Page-level window (**wave 2 only**; wave 1 has no toggle): `?range=7d|30d|90d` (default `30d`) with a
  `ToggleGroup` in the tab bar's right side, shown on Summary, Review quality and Flow (hidden on Code
  health and Settings, which are not windowed). Same component and labels as on Trends and Overview.
  Below 640 px the toggle sits on its own row under the tab list, full width, 44 px items.
- Document title follows the tab on the client: `storefront · Review quality · Revo`.
- Before switching tabs, check `useUiStore.getState().hasUnsavedChanges()`; if true, call
  `setPendingNavigation(() => setTab(next))` instead (F17 shows the confirm dialog).

### N4. Repos in the command palette

`components/command/command-search.tsx` and `components/layout/command-menu.tsx` (W1-A):

- Group `Repos` lists **each repo once**: item value `repo ${fullName}`, label `fullName`, the
  `ScoreBadge` of the 30-day average on the right (`passed` undefined, sr text `Average score over 30
days: 84`), and selecting it goes to `/repos/<id>`.
- Every palette navigation (`go …` items, PR items, repo items) goes through the unsaved-changes check
  (F17): `hasUnsavedChanges()` → `setPendingNavigation(() => router.push(href))` instead of navigating.
- When the query is non-empty, each matching repo also offers two actions under it (indented, value
  `repo ${fullName} pull requests` / `repo ${fullName} settings`): `Pull requests` → `/prs?repo=<id>`,
  `Settings` → `/repos/<id>?tab=settings`. With an empty query they are hidden, so the list is short.
- Wave 2 adds `Review quality`, `Code health`, `Flow` actions the same way.
- Palette fixes are F10.

### N5. Repo names are links everywhere

Each repo name links to `/repos/<id>` (plus `?range=<current range>` on Overview and Trends, D1) with
`text-foreground underline-offset-4 hover:underline` and a visible focus ring:

| Place                                                  | File                                     | Owner | Note                                                                                                                                                                                      |
| ------------------------------------------------------ | ---------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR table repo column and the phone meta line           | `components/prs/pr-table.tsx`            | W1-C  | Row is a whole-row link (`after:absolute after:inset-0`): the repo link gets `relative z-10`.                                                                                             |
| PR page breadcrumb                                     | `components/pr-detail/pr-header.tsx`     | W1-C  | See N2.                                                                                                                                                                                   |
| Latest reviews (overview)                              | `components/overview/latest-reviews.tsx` | W1-B  | Row is one `<Link>`: restructure to an `<li>` with a title link (with the `after:inset-0` overlay) and a separate repo link `relative z-10`. Needs `repoId` added to `ReviewFeedItemDto`. |
| Trends "Score by repo" legend and "Most flagged files" | `components/trends/*`                    | W1-B  | Needs `repoId` in `TrendsDto.topFiles`.                                                                                                                                                   |
| Budget banner and the new blocked banner               | `components/dashboard/*`                 | W1-E  | Settings link goes to `?tab=settings#budget`.                                                                                                                                             |
| Repos table and phone cards                            | `components/repos/repos-view.tsx`        | W1-D  | The whole `RepoName` block is the link; the gear stays as a shortcut to `?tab=settings`.                                                                                                  |
| Command palette PR items                               | `components/command/command-search.tsx`  | W1-A  | Text only inside the item (an item is one action).                                                                                                                                        |

Acceptance: e2e `nav.spec.ts` clicks the repo name in a PR row, in a latest-review row and in the repos
table and lands on `/repos/<id>` each time; the row link still opens the PR when clicking elsewhere.

---

## 3. Fixes (B)

Evidence comes from the four tester reports and two judges (journal
`…/subagents/workflows/wf_12d602b4-a31/journal.jsonl`; screenshots under
`/private/tmp/claude-502/-Users-user-Desktop-Projects-asrar/61bb20b3-44ed-4c21-aac5-2a8614f6a017/scratchpad/rate-*`).
Each item: problem · evidence · change · files (owner) · acceptance.

### F1. One shared chart primitive (must-fix)

- **Problem:** lines are smoothed (`type: 'monotone'`) and joined across days with no data
  (`connectNulls`), bars do not start at 0, no sample size anywhere, uneven ticks (100/70/50/30), each
  Recharts surface is an unnamed `role="application"` with up to 27 tab stops on /trends (10 of them
  zero-size), slow draw-in that replays on resize.
- **Evidence:** /trends storefront "dips to ~45" between points; the 7d precision area drawn from 4
  points; overview bars measure 128/137/53/107/57 px for 94/100/80/90/80.7 (baseline ≈ 67).
- **Change:** new folder `apps/web/src/components/revo/charts/` (W1-0), exported from
  `components/revo/charts/index.ts`:
  - `ticks.ts`: `niceTicks(min, max, maxTicks = 5): number[]` (step from 1, 2, 2.5, 5 × 10ⁿ, evenly
    spaced, includes both ends of the nice domain); `scoreAxis(values, threshold): { domain: [number,
100]; ticks: number[] }` (floor from `scoreAxisFloor`, ticks every 10 or 20, always even). Unit tests
    in `ticks.test.ts`.
  - `chart-frame.tsx`: `ChartFrame({ label, summary, table, height, children })`. Renders a `<figure>`:
    one focusable wrapper `<div tabIndex={0} role="group" aria-label={label} aria-describedby={summaryId}>`
    around the chart (visible focus ring, the **only** tab stop); a visible one-line `<p id={summaryId}
class="text-[13px] text-ink-soft">` summary under the chart (e.g. "Average 84 over 30 days, lowest 61
    on Nov 17, 41 reviews"); and a visually hidden `<table class="sr-only">` built from
    `table: { caption: string; columns: { key: string; label: string }[]; rows: Record<string, string>[] }`.
    After render it sets `tabindex="-1"` on every `[tabindex]` inside the Recharts surface and passes
    `accessibilityLayer={false}` to charts it wraps.
    **Keyboard inside the frame:** while the group has focus, ArrowLeft/ArrowRight move an active index
    over the data points (Home/End jump to the ends), the chart shows its tooltip for that point (the
    frame passes `activeIndex` to the wrapped chart through a render prop / context; `Tooltip` gets
    `active` + `defaultIndex`), and a visually hidden `aria-live="polite"` line reads the point
    (`Tue Dec 9 · 80.7 · 3 reviews`, built from the same `table` row). Escape clears it. Mouse hover keeps
    working as today.
  - `time-series-chart.tsx`: `TimeSeriesChart({ data, series, yAxis, valueFormat, countLabel, lowCount
= 3, threshold, area, height })` where `data: Array<{ date: string } & Record<string, number |
null>>`, `series: { key: string; label: string; color?: string; countKey?: string; href?: string }[]`,
    `yAxis: 'score' | 'percent' | 'zero'`. Lines are `type="linear"`, `connectNulls={false}`, a dot on
    every non-null point (r 3; r 2 at 45% opacity when its count < `lowCount`), `isAnimationActive={false}`.
    `area` (single series only) fills under the line with `fillOpacity 0.08` and also breaks on nulls.
    Tooltip (`ChartTooltip`): date, value per series, and `n reviews` / `n votes` from `countKey`. Legend
    (existing `ChartLegend`) for ≥ 2 series; legend items render as links when `series.href` is set (N5):
    **W1-0** adds the optional `href` per item to `components/dashboard/chart-legend.tsx` (additive; W1-E
    owns that folder afterwards).
  - `bar-series-chart.tsx`: `BarSeriesChart({ data, bars, valueFormat, countKey, labels, threshold,
height })`. Domain always `[0, niceMax]` with `niceTicks`; optional value labels on top (`LabelList`);
    stacked bars via `stackId`. No animation.
  - `score-bars.tsx`: the hero bars (F3).
  - Keep `chartLine` and the other `chart-theme.tsx` exports unchanged (dev kit uses them); add
    `chartLinear` (`{ type: 'linear', strokeWidth: 2, dot: false, activeDot }`) for code that cannot use
    the primitives.
  - `sparkline.tsx`: `type="linear"`, accepts `null` (gap), no animation; stays `aria-hidden` + `inert`
    (the tile states the numbers in text).
- **Files:** `components/revo/charts/**` (new), `components/revo/chart-theme.tsx` (additive),
  `components/revo/sparkline.tsx` (W1-0). Adoption in F2.
- **Acceptance:** no `connectNulls` and no `'monotone'` left under `apps/web/src/components` outside
  `chart-theme.tsx`'s legacy `chartLine` and the dev kit (`grep -rn "connectNulls\|monotone"`); on
  /trends, Tab moves through exactly one stop per chart and each stop announces its label; the hidden
  table lists every point; `ticks.test.ts` passes.

### F2. Use the primitive everywhere (must-fix)

- **Change:**
  - Overview daily chart → `TimeSeriesChart` (`yAxis: 'score'`, `area`, `countKey: 'reviews'`, threshold
    line), title per F4 (W1-B, `components/overview/score-chart.tsx`).
  - Trends "Score by repo" → `TimeSeriesChart` one series per repo, `countKey` per repo (needs
    `TrendsDto.scoreByRepoReviews`, same shape as `scoreByRepo` with counts), legend links to
    `/repos/<id>` (W1-B).
  - Trends "Precision" → `TimeSeriesChart` `yAxis: 'percent'`, dots only meaningful points, tooltip
    "3 useful of 4 votes", low-n points faded (W1-B).
  - Trends "Findings by category" and "Cost" → `BarSeriesChart` from 0 (W1-B).
  - Trends on phones: "Score by repo" shows a repo `Select` (one series at a time) below 640 px instead
    of 3 overlapping lines (W1-B).
- **Acceptance:** screenshots of /trends 7d show isolated dots for days with one review and visible gaps;
  tooltips show `n`.

### F3. 7-day hero bars with values and a tooltip (must-fix)

- **Problem / evidence:** `WeekBars` (`overview-view.tsx` ~L174-208) uses a truncated floor, no values,
  no tooltip, no dates (F S S M T W T), no threshold, no band colour.
- **Change:** `ScoreBars({ buckets: { date: string; avgScore: number | null; reviews: number }[];
threshold: number | null; bucket: 'day' | 'week'; surface: 'raised' | 'card' })` in
  `components/revo/charts/score-bars.tsx` (W1-0). Bars from 0 to 100, value above each bar (`tabular`,
  13 px), x labels `Fri 5` (day) or `Nov 24` (week), a dashed threshold line labelled `Fails below 70`,
  bars below the threshold tinted `bad`, others `chart-1`; days with no review show a dashed baseline
  stub and the label `—`. Hover/focus tooltip: date, score, `n reviews`. Wrapped in `ChartFrame`. Used
  by the overview hero for the selected range (7 days → 7 day bars; 30/90 days → ISO-week bars).
- **Acceptance:** at 1440 the bar for 80 is 80% of the bar for 100; hovering shows "Tue Dec 9 · 80.7 ·
  3 reviews".

### F4. One time-window model and honest headlines (must-fix)

- **Problem:** "Trending up" (first vs second half of 30 days) under "89 · −9 vs last week" (rolling
  7 × 24 h); tiles mix 7D, 30D, DEC with no explanation.
- **Change (W1-B):**
  - Overview gets a page-level `range` (`?range=7d|30d|90d`, default `7d`, nuqs, `history: 'replace'`)
    as a `ToggleGroup` in the `PageHeader` actions (items `aria-label` "7 days" etc., 44 px on coarse
    pointers).
  - `GET /api/overview?range=` (`OverviewQuerySchema` in `apps/web/src/schemas/overview.ts`) →
    `overviewService.get(repoIds, range, now)` uses `resolveWindow` (calendar days) for every windowed
    number and its previous window for every delta.
  - Remove `TREND_TITLE` and the client `trendDirection` headline. The daily chart's title is factual:
    `Average score per day · 7 days`, with a sub-line from the server numbers: `Down 9 points vs the
previous 7 days (89 → 80)` / `Up 4 points …` / `About the same as the previous 7 days` (|Δ| < 1) /
    `No reviews in the previous 7 days`. Hero card and chart use the same `score.current`,
    `score.previous`, so they cannot disagree.
  - `OverviewDto` becomes (replace the old fields; update all consumers and tests):
    ```ts
    type OverviewDto = {
      range: InsightRange;
      window: { from: string; to: string; days: number; bucket: 'day' | 'week' };
      repoCount: number;
      threshold: number | null;
      score: {
        current: number | null;
        previous: number | null;
        reviews: number;
        buckets: ScoreBucketDto[] /* hero bars */;
        days: ScoreBucketDto[]; /* daily chart */
      };
      prsReviewed: { current: number; previous: number; perDay: { date: string; value: number }[] };
      reviewRuns: { current: number; previous: number };
      precision: { useful: number; wrong: number; rate: number | null; previousRate: number | null };
      costPerPr: {
        current: number | null;
        previous: number | null;
        perDay: { date: string; value: number | null }[];
      };
      month: { monthStart: string; spentUsd: number; budgetUsd: number; perDay: number[] };
      budgetReached: BudgetDto[];
      latestReviews: ReviewFeedItemDto[]; // + repoId, stale
    };
    type ScoreBucketDto = { date: string; avgScore: number | null; reviews: number };
    ```
  - Tiles: hero `Average score · 7 days` (ScoreBars + `−9 vs the previous 7 days`), `PRs reviewed · 7
days` (sparkline caption `PRs reviewed per day`, sub-line `13 review runs`), `Precision · 7 days`
    (`89%` same size, `voted useful · 24 of 27 votes`), `Spent · December` (meter vs budget), `Cost per PR
· 7 days` (sparkline of cost per PR per day, caption `Cost per PR per day`).
  - Spend uses all accessible repos, and the budget sums the same set (fixes "spend from disabled repos
    against enabled budgets"): `budgetUsd` = sum of budgets of repos with spend or enabled.
- **Acceptance:** with the seeded data, the hero delta and the chart sub-line show the same numbers; at
  `?range=30d` every tile label says 30 days except `Spent · <Month>`; `dashboard.integration.test.ts`
  asserts `score.current` equals the mean of the window's done reviews.

### F5. One definition per metric, with units (must-fix)

- **Problem:** Overview "Reviewed 7D: 8" vs Trends 7d "Reviews 13 / 7 PRs"; per-PR tile sparkline is total
  spend; precision % looks like a score.
- **Change (W1-B):** use the glossary (D2) labels and units everywhere. Trends totals read `13 review
runs · 7 PRs reviewed · 9 findings · $1.20 · $0.17 per PR`. `costByDay[].reviews` counts done reviews
  only (today it counts every status). Trends "Hot files" is renamed **Most flagged files** (the word
  "hot" is kept for wave 2 Hotspots only) and each row links to the repo page. Definitions appear as a
  `title`/tooltip on each tile label and in a "How these are counted" `<details>` at the bottom of
  Overview and Trends listing the glossary rows used on the page. Trends is the org-wide comparison and
  the repo page is the per-repo home: with `?repo=` selected, Trends shows a link `Open the storefront
page` → `/repos/<id>?range=<range>`.
- **Acceptance:** for the same calendar window, Overview `PRs reviewed · 7 days` equals Trends 7d
  `PRs reviewed` (integration test computes both from the same fixture).

### F6. Number formatting (must-fix)

- **Change:** `formatMoney` (D4) everywhere money is shown in the UI (overview, latest reviews, PR list,
  run details with exact value in `title`, repos table, trends, budget banners); `%` rendered at full size
  (`StatCard` gets an optional `unitSize: 'full'` prop, W1-0); `tabular` on every numeric cell. Zero
  severity counts in the PR list render `–` with `aria-hidden` and the sr text already present (W1-C).
- **Owners:** helpers W1-0; each package converts its own files.
- **Acceptance:** `grep -rn "formatUsd(" apps/web/src/components` is empty; latest reviews costs align.

### F7. One pass/fail colour model (must-fix)

- **Problem:** blocker PRs show an amber "70 · Needs a look" ring next to a red "Check failed" badge; 4
  of 5 `?blockers=yes` rows look amber; slider says "Threshold for red 75 · Red from 74 down (needs a
  look)".
- **Change:**
  - W1-0: `verdictOf` (D3). `ScoreBadge` and `ScoreDial` gain optional `passed?: boolean | null` and
    `checkPassed?: boolean | null` props (additive; without them they behave as today); with
    `passed === false` the ring and number use `bad`, the dial label is `Check failed`, and the
    `aria-label` becomes `Score 70 out of 100, check failed`. New `CheckMark({ passed })` in
    `components/revo/chips.tsx`: `TickCircle` in `good-ink` / `CloseCircle` in `bad-ink`, 16 px,
    sr-only `Check passed` / `Check failed`, renders nothing for `null`.
  - W1-C: PR list score cell = `ScoreBadge passed` + `CheckMark`; PR header dial and history use
    `passed`; header passes `blockers` and `threshold` to `verdictOf`, so the dial label names the reason
    (`Check failed · 1 blocker` / `Check failed · below 75`).
  - W1-B: latest reviews pass `passed`; hero bars tint below-threshold buckets.
  - W1-A: palette PR items pass `passed`.
  - W1-D: settings section 04 slider label **"Fail the GitHub check below"**, value text `75`, helper
    `Any blocker also fails the check. Labels stay the same on every repo: 90+ good to merge, 70–89
needs a look, below 70 changes needed. Below 70 a passing PR can read "Changes needed" in amber.`
    (last sentence only while the threshold is below 70). The slider track shows the three label bands as a thin
    segmented bar under it (tokens `good-soft`, `warn-soft`, `bad-soft`) and the threshold as a marker.
- **Acceptance:** `/prs?blockers=yes` shows a red ring and a fail mark on every row; PR #234 shows a red
  `70` with `Check failed`; e2e asserts `img` name `/Score 70 out of 100, check failed/`.

### F8. Tablet tables (must-fix)

- **Problem:** at 768 px `/prs` (842 px table in 703 px) cuts State and Reviewed; `/repos` (897 in 703)
  hides Last review, Cost and the only Settings link; no scroll cue.
- **Change:**
  - W1-0 adds a breakpoint token `--breakpoint-tablet: 56.25rem` (900 px) in `globals.css`, giving
    `tablet:` / `max-tablet:` variants, and an `overflow-fade` utility (mask gradient on the right edge
    while `scrollLeft + clientWidth < scrollWidth`, toggled by a tiny `useOverflowFade` hook in
    `components/ui/table.tsx`, additive prop `fade`), and makes the table wrapper a focusable region when
    it overflows (`tabIndex=0`, `role="region"`, `aria-label` from a new `label` prop).
  - W1-C: PR table uses stacked cards below 900 px (`max-tablet:`): score + check mark, title link, repo
    link, author, state chip, findings summary, reviewed time; the table from 900 px.
  - W1-D: repos list cards below 900 px (today below 768); repo name is the link (N5); every card keeps
    its `Settings` button; no card exceeds the viewport at 320 px (`min-w-0`, `break-words`).
- **Acceptance:** at 768×1024 `scrollWidth <= clientWidth` for every table wrapper on /prs and /repos; at
  320 px `/repos` has no horizontal overflow.

### F9. Running and stalled reviews (must-fix)

- **Problem:** #278 "Reviewing" for 2 days, copy "usually within two minutes", polling every 5 s forever,
  the earlier 72-point review hidden, "Review again" says in progress, run details full of zeros; no live
  region.
- **Change:**
  - W1-0: `ReviewDto.updatedAt`, `ReviewDto.stale` (D5) in `packages/shared/src/dto.ts` and
    `server/presenters/review.presenter.ts`; `ReviewStatusChip` gains `stale?: boolean` → label
    `Stalled`, `warn` tone, `Danger` icon, no ping animation.
  - W1-C (no list SQL change: W1-0's presenters already set `stale` from the full `Review` rows):
    - `hooks/prs.ts` `usePullRequest`: poll every 5 s while the latest review is queued/running and
      **not** stale; once stale, slow down to every 60 s plus refetch on window focus, so a late result
      (a queued review behind a busy worker, or retries with backoff, can pass 30 minutes and still
      finish) replaces the stalled panel.
    - `review-state.tsx`: stale → panel tone `warn`, h2 `This review seems stuck`, text `It started
<relative time> and has made no progress since <time>. It may have lost its job. Retry starts it
again.`, and a `Retry` button (= Review again, which the server allows for stale reviews). Nothing
      marks the review failed, so the copy never says Revo gave up. Queued/running copy
      becomes `Usually done within two minutes. This page updates when it finishes.` The panel is
      `role="status"` `aria-live="polite"`, and when the review finishes the page announces `Review
finished: score 72`.
    - **Keep the previous result visible:** when the latest review is queued/running/stale and an older
      done review exists, the page shows that done review's dial, breakdown and findings, with a banner
      above them: `Showing the previous review (7ad7f23, 2 days ago, score 72). A new review of 961875f is
in progress.` (or `…has stalled. Retry`). The history list marks both rows.
    - `run-details.tsx`: when the review has no tokens, no cost and no duration, collapse to one line
      (`No run details: this review was skipped (draft)` / `…has not run yet`) instead of a grid of zeros.
  - W1-B: latest reviews show `Stalled` chips.
- **Acceptance:** seed/fixture review with `updatedAt` 2 days old shows `Stalled`, no 5-second polling
  (checked in e2e by counting `/api/prs/<id>` requests over 12 s ≤ 1), previous score `72` visible with the
  banner. W1-C's e2e never relies on the seed's age: it sets the running review's `Review.updatedAt`
  through `psql "$E2E_DATABASE_URL"` (2 days old for the stalled test, `now()` for the in-progress test)
  and restores the original value afterwards.

### F10. Command palette (high/medium)

- **Problem:** focus falls to `<body>` on close (Radix returns focus to `triggerRef`, which is null:
  `@radix-ui/react-dialog` 1.3.1 L174-177); 330 px tall, cuts the third item; fuzzy matches ("promo"
  returns "mobile pull requests"); no key hints; bare "No results."
- **Change (W1-A):**
  - `command-menu.tsx`: remember `document.activeElement` when `commandOpen` turns true; pass
    `onCloseAutoFocus={(e) => { e.preventDefault(); previous?.isConnected ? previous.focus() :
document.getElementById('content')?.focus(); }}` to the dialog content. `ui/command.tsx` gets an
    additive `contentProps` prop on `CommandDialog` forwarded to `DialogContent` (W1-A owns this edit).
    When an item navigates, focus moves to `#content` (main has `tabIndex={-1}`, added by W1-0 in `app-shell.tsx`) after navigation.
  - Height: `CommandList` `max-h-[min(60vh,32rem)]`; overlay covers the full viewport (scrollbar gutter).
  - Matching: `Command filter={(value, search) => …}` = 1 when every whitespace-separated token of the
    search is a substring of `value` (case-insensitive), else 0. PR item values include number, title,
    repo and author. Server-searched PR items keep their order.
  - Footer: `↑↓ to move · ↵ to open · esc to close` with `Kbd`, and a result count in an `aria-live`
    region. Empty state: `No pull request, repo or page matches "<q>".`
  - Selected row in dark theme uses `bg-accent` + a 2 px `accent-brand` left rule (contrast ≥ 3:1).
- **Acceptance:** e2e: open with the Search button, Escape → focus is back on the Search button; type
  `promo` → no `mobile` item; Control+K, select "Trends" → focus inside main.

### F11. Filters by keyboard (high)

- **Problem:** Repo and State popovers ignore arrows and Enter: focus lands on the popover container, cmdk
  listens on its root.
- **Change (W1-C, `components/prs/facet-filter.tsx`):** always render a `CommandInput` (placeholder
  `Filter repos` / `Filter states`; for State keep it visually compact) so focus lands in the list's
  input; items `value` = option **id** with `keywords={[label]}` (fixes same-name repo collisions);
  `PopoverContent aria-label="Filter by repo"`; trigger shows applied values (`Repo · storefront +1`) and
  `aria-label="Repo filter, 2 selected"`. Distinct icons: Repo `Folder2`, Author `Profile`, State
  `Status`. Score slider thumbs get `thumbLabel` (`Minimum score`, `Maximum score`) — `Slider` already
  supports it. Filtering announces `Showing 12 of 42 pull requests` in a polite live region.
- **Acceptance:** e2e opens Repo with Enter, ArrowDown, Enter → URL has `repo=`; same for State.

### F12. "Review again" (medium)

- **Problem:** disabled state is a focusable unlabeled `<span tabIndex=0>` around `<button disabled>`,
  styled as a pale primary (2.69:1), reason in 11 px mono; contradicts the failed panel ("you can review it
  again").
- **Change (W1-C, `pr-header.tsx`):** one `<Button aria-disabled="true" aria-describedby="review-again-reason">`
  (no wrapper span, no tooltip), outline/ghost style when blocked, click does nothing and shows nothing;
  the reason is a 14 px sans line below (`id="review-again-reason"`). Hidden entirely for merged and
  closed PRs (block `not_open`), replaced by text `Merged PRs are not reviewed again.` /
  `Closed PRs are not reviewed again.`. Failed panel copy depends on `reviewAgain.allowed`: allowed →
  `Retries ran and stopped. You can review it again.`; else → `Retries ran and stopped.` plus the block
  reason. Draft: panel and button show the same reason (most specific block first: the server order
  already puts `not_open` before budget/free limits; for drafts the panel says `Mark it ready for review`
  and the button reason is the server's).
- **Acceptance:** e2e asserts `getByRole('button', { name: 'Review again' })` has
  `aria-disabled="true"` and an accessible description; no element with `tabindex="0"` wraps it.
  (`dashboard.spec.ts` uses `toBeDisabled()`: W1-Z updates it to `toHaveAttribute('aria-disabled', 'true')`.)

### F13. A title per page (medium)

- **Change:** `generateMetadata` on `/prs/[id]` (W1-C): `#256 Persist cart · 66` (score omitted when
  none; uses `pullRequestsService.detail` with the session's repo ids; on 404 → `Pull request not
found`); `/repos/[id]` (W1-A): `northwind-labs/storefront`, client adds the tab. Root template adds
  ` · Revo`. Root 404: `Page not found`.
- **Acceptance:** `document.title` differs between two PRs.

### F14. A real 404 (medium)

- **Change:**
  - W1-E: `app/(app)/not-found.tsx` inside the shell: h1 `Page not found` (`.display`), text `This page
does not exist, or you do not have access to it.`, buttons `Back to the overview` and `Pull
requests`. Root `app/not-found.tsx` gets the same h1 (today a styled span).
  - W1-C: `app/(app)/prs/[id]/page.tsx` server-checks the PR (`pullRequestsService.detail` or a light
    `exists` query scoped by repo ids) and calls `notFound()` before rendering the client view; the
    client "Pull request not found" `ErrorState` stays as a fallback and gains a `Back to pull requests`
    link and an h1.
  - W1-A: same on `/repos/[id]`.
  - `EmptyState`/`ErrorState` (W1-E) take `headingLevel` (default 2) so pages never skip levels.
- **No `loading.tsx` may sit above a dynamic route.** A `loading.tsx` wraps every page below it in
  Suspense, the response starts streaming with status 200, and a later `notFound()` can no longer set 404.
  So there is no `app/(app)/loading.tsx`, no `prs/loading.tsx` and no `repos/loading.tsx` (F23 says where
  loading skeletons go instead). `notFound()` in `/prs/[id]` and `/repos/[id]` runs at the top of the
  server page, before any `<Suspense>`.
- **Acceptance:** `curl -s -o /dev/null -w '%{http_code}' -b <session> :<port>/prs/doesnotexist` → 404, and
  the same for `/repos/nope` and an unknown route. W1-Z keeps these status assertions in the full run (if
  one is still 200, keep the h1 + link and record it as a risk in the hand-off).

### F15. Quota and budget banner on every app page (high)

- **Problem:** with free reviews used up, Overview, PRs and Trends show nothing; charts just go flat.
- **Change (W1-E):** `GET /api/status` → `AppStatusDto`:
  ```ts
  type AppStatusDto = {
    blocked: Array<
      | { kind: 'free_limit'; accountLogin: string; resetsAt: string; canEdit: boolean }
      | { kind: 'free_paused'; canEdit: boolean }
      | { kind: 'budget'; repos: { id: string; fullName: string; spentUsd: number; budgetUsd: number }[] }
      | { kind: 'suspended'; accountLogin: string }
    >;
  };
  ```
  computed from `accountAccess`, `freeTierState`, `budgetFor` and `suspendedAt` over accessible repos.
  `components/dashboard/reviews-blocked-banner.tsx` renders one calm `Alert` (warn tone) under the nav on
  every `(app)` page through a new optional `banner` prop on `AppShell` (W1-0 adds the prop; W1-E renders
  `<ReviewsBlockedBanner/>` from `app/(app)/layout.tsx`): `Free reviews for northwind-labs are used up
until January 1, 2027. New pull requests are not reviewed.` + `Add an API key` (→ `/repos#ai-access`)
  when `canEdit`; budget: `storefront reached its monthly budget ($20.00).` + `Raise the budget` (→
  `?tab=settings#budget`). Dismissible per session (`sessionStorage`). Overview drops its own (W1-B removes it from `overview-view.tsx`)
  `BudgetBanner` (the global one covers it); `/repos` keeps the per-repo one. Charts annotate blocked
  days in their summary line (`No reviews on Dec 9–10: free reviews used up`) when the status says so.
- **Acceptance:**
  - e2e (`a11y.spec.ts`, revo_rate; northwind-labs is an owner account under Playwright, section 0, so
    its free tier never blocks): set storefront's budget to `$0` through `PATCH
/api/repos/<id>/settings` as maya-chen, assert the budget banner on /overview, /prs, /trends and a repo
    page, then restore the old budget (also in `afterAll`).
  - Integration (`server/modules/status/status.integration.test.ts`, revo_test, own rows):
    `free_limit` (non-owner account with `FREE_REVIEWS_PER_MONTH` ledger rows this month), `free_paused`
    (global cap reached), `suspended`, `budget`, and an owner account that is never `free_limit`.

### F16. Slimmer PR detail header (medium)

- **Problem:** at 1280×800 the first finding is at y ≈ 1068 (280 px ring + full breakdown card).
- **Change (W1-C):** header = breadcrumb, h1, chips line, one meta line, actions on the right; the dial is
  `md` (132 px) beside the title from `sm` up and `sm` (56 px) inline on phones — **one** dial in the
  DOM (remove the second CSS-toggled dial; `ScoreDial` sizes switch with a `size` from `useMediaQuery`
  or a responsive class prop added by W1-0 as `responsiveSize?: { base, sm }`). `ScoreBreakdown` gets a
  `compact` mode: the equation row with inline severity chips (`1 blocker −30`), and the Severity /
  Count / Points table inside a `<details>` "Show the table". Panel title stays `Every point lost has a
reason` (e2e). Review history and run details stay in the sticky aside.
- **Acceptance:** at 1280×800 the first finding `article` has `getBoundingClientRect().top < 800`.

### F17. Settings: unsaved-changes guard (medium)

- **Problem:** navigation discards dirty settings silently; the form resets on every refetch after save.
- **Principle:** leaving the settings must never lose edits silently, but blocking every route is
  impossible (Back/Forward between pushed tabs is a `popstate`, not a click). So edits **survive** leaving,
  and the dialog covers the common clicks.
- **Change (W1-D):**
  - `ui.store.ts` (W1-0) gains:
    - `dirtyForms: Record<string, true>`, `setFormDirty(key: string, dirty: boolean)`,
      `hasUnsavedChanges(): boolean` (any key). One key per form (`settings:<repoId>`, wave 2 adds
      `digest:<repoId>`), so one form resetting never clears another form's flag.
    - `formDrafts: Record<string, unknown>`, `setFormDraft(key, values | null)` (in-memory only, not
      persisted).
    - `pendingNavigation: (() => void) | null`, `setPendingNavigation(fn)`.
    - `lastPrListSearch: string` (default `/prs`), `setLastPrListSearch(s)` (N2).
  - `RepoSettingsTab` writes the form values to `formDrafts['settings:<repoId>']` on every change while
    dirty and clears the draft only on a successful save or on `Discard`. On mount, when a draft exists, it
    restores it into the form (validated with the form's Zod schema; an invalid draft is dropped), marks
    the form dirty and shows the save bar with the line `Unsaved changes kept from earlier`. So Back,
    Forward, ⌘K or any other exit keeps the edits for the session.
  - `components/repos/unsaved-changes-guard.tsx` (mounted by `RepoSettingsTab`): syncs `isDirty` into
    `setFormDirty`; `beforeunload` while any form is dirty (closing the browser tab is the only real
    loss); a capture-phase document `click` listener on same-origin `<a>` (not `target=_blank`, no
    modifier keys) that cancels and sets `pendingNavigation(() => router.push(href))`; renders a `Dialog`
    when `pendingNavigation` is set: title `Discard unsaved changes?`, buttons `Keep editing` (default
    focus) and `Discard and leave` (resets **every** dirty form and clears their drafts, then runs the
    pending navigation). Tabs (N3), the repo switcher (N2) and the command palette (N4) call the same
    store. Unmount clears the dirty flag but keeps the draft.
  - Reset bug: `useEffect` resets the form only when `!formState.isDirty` (or right after a save);
    `useUpdateRepoSettings` stops invalidating the settings key it just wrote.
  - Save errors show inside the bar (`role="alert"`, `Could not save: <message>. Your changes are still
here.`) as well as the toast; `⌘S`/`Ctrl+S` submits while dirty.
  - Custom instructions placeholder (low): `Example: We use Zod for all input validation.` in
    `muted-foreground` italic, and the left column no longer repeats it.
- **Acceptance:** e2e: toggle a switch, click "Trends" in the nav → dialog; `Keep editing` keeps the
  change; `Discard and leave` navigates; activating the Summary tab also asks; edit, ⌘K → `Trends` →
  dialog; edit, go Back to Summary (browser Back), go Forward → the change and the save bar are still
  there with `Unsaved changes kept from earlier`.

### F18. Dark-mode hero card (low, listed by the user)

- **Change (W1-0):** `StatCard emphasis` in dark theme becomes a raised dark surface: `dark:bg-card
dark:shadow-elevated dark:border-accent-brand/50 dark:text-foreground` (light stays ink-on-paper);
  `ScoreBars` reads `surface` to pick bar colours. Selected review-history row in dark (W1-C) uses the
  same treatment. Card surface contrast in dark: `--card` one step lighter than `--background` (token
  tweak, logged).
- **Acceptance:** dark screenshot of /overview has no cream block.

### F19. Reviews switch: undo and paused state (medium)

- **Change (W1-D, `repos-view.tsx`, `hooks/repos.ts`):** turning reviews off still saves at once, then
  shows a toast `Reviews paused for storefront. New pull requests are not reviewed.` with `Undo` (8 s);
  turning on: `Reviews resumed for storefront.` The row (and card) shows a `Paused` badge, and its
  numbers use `text-ink-soft`. The column header reads `Reviews` with the switch's visible state text
  `On`/`Paused` beside it on ≥ 900 px.
- **Acceptance:** e2e toggles off, sees `Paused`, clicks `Undo`, sees the switch on again.

### F20. 44 px touch targets on coarse pointers (medium)

- **Change:** W1-0 adds utility `hit-area` in `globals.css`: under `@media (pointer: coarse)`, the element
  is `position: relative` and gets a **`::before`** centred box of at least 44×44 px (no layout change).
  `::after` is already taken: `ui/switch.tsx` draws its own hit area with `after:`, the tabs line variant
  its underline, and whole-row links their `after:inset-0` overlay. So `hit-area` is never applied to the
  switch (it keeps its own `after:` area, enlarged to 44 px on coarse pointers), to tabs (they get
  `min-h-11`), or to row-overlay links. W1-0 applies it to `ui/toggle-group.tsx` items, `ui/button.tsx`
  sizes `icon`, `icon-sm`, `xs`, `sm` (additive class), `Breadcrumb` links, `code-snippet` copy button,
  and adds a dev-kit row showing a tab underline and a PR-row link still working with a coarse pointer. Owners apply it
  in their files: nav icons and avatar (W1-E), table sort headers (W1-C), range buttons (W1-B), settings
  stepper (W1-D), footer links (W1-E).
- **Acceptance:** at 390×844 with `hasTouch: true`, an e2e helper reports no interactive element with a
  hit box under 44×44 on /prs, /repos, a PR page and settings (overlapping neighbours allowed).

### F21. Smaller labels and readable icons (medium)

- **Problem:** /overview has 47 text nodes at 10–11 px, mostly uppercase tracked mono; 16 px Bulk icons
  read as grey blobs.
- **Change:**
  - `.eyebrow` stays for **section** labels only (panel eyebrows, page eyebrows). W1-0 changes the
    shared pieces: `StatCard` label → 13 px sans sentence case `text-ink-soft font-medium`; `TableHead` →
    12 px sans sentence case; `MetaItem` label → 12 px sans. Owners replace remaining
    `text-[10px]`/`text-[10.5px]`/`text-[11px]` + `uppercase` uses in their files with `text-xs`
    sentence case (grep count on /overview DOM must drop below 10 nodes under 12 px).
  - W1-0 adds utility `icon-crisp` in `globals.css` that raises the Bulk secondary layer (`[opacity]`
    paths inside the svg) to `opacity: .7` and is applied by default to icons ≤ 16 px in `InputGroup`,
    `Button` `size="icon-*"`, chips and `StatCard`. Search icon: `SearchNormal1` with `icon-crisp`.
- **Acceptance:** zoomed screenshot of the nav search icon shows a ring and a handle.

### F22. Review history overlap and "viewing an older review" (medium)

- **Change (W1-C, `review-history.tsx`, `pr-detail-view.tsx`):** the left block gets `min-w-0`, the
  status pill wraps below on narrow widths, `Latest` is a small sentence-case chip that never overlaps.
  When `?review=` points to an older review, a banner above the dial: `You are viewing the review of
b8489e5 (Dec 3, score 54). The latest review scored 70.` with `Show the latest` (clears the param).
  Header chips (`Open`, `Check failed`) are labelled `Now:` to separate them from the viewed review.
- **Acceptance:** e2e opens an older review and sees the banner; screenshot of the draft PR history row
  shows the full `Latest` text.

### F23. Cheap low-severity items

| Item                                            | Change                                                                                                                                                                                                                                                                                                                                     | Owner                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| Score sort                                      | First click on Score sorts lowest first (`dir=asc`).                                                                                                                                                                                                                                                                                       | W1-C                   |
| Column widths shift                             | Fixed `table-fixed` widths per column on the PR table.                                                                                                                                                                                                                                                                                     | W1-C                   |
| Draft shown twice                               | One `Draft` chip; state chip omitted when draft.                                                                                                                                                                                                                                                                                           | W1-C                   |
| Code excerpt cut off                            | `CodeSnippet` scroll region gets `overflow-fade` (W1-0).                                                                                                                                                                                                                                                                                   | W1-0                   |
| Mobile nav sheet focus                          | First focus on the first nav link, not the theme toggle.                                                                                                                                                                                                                                                                                   | W1-E                   |
| Skip link on public pages                       | Landing header, sign-in, privacy, terms get the skip link.                                                                                                                                                                                                                                                                                 | W1-E                   |
| Raw HTTP status in errors                       | `ErrorState` maps `ApiError` 5xx to `Something went wrong on our side. Try again in a moment.` and shows the code only in small text.                                                                                                                                                                                                      | W1-E                   |
| Page loading body empty                         | `PageHeaderSkeleton` (W1-0, exported from `layout/page-header.tsx`) used by: `overview/loading.tsx` and `trends/loading.tsx` (W1-B; static segments); `/prs` list (`prs/page.tsx` wraps its view in `<Suspense fallback>`, W1-C) and `/repos` list (`repos/page.tsx`, W1-D). Never a `loading.tsx` above `prs/[id]` or `repos/[id]` (F14). | W1-0, W1-B, W1-C, W1-D |
| Zero buckets on Trends                          | Category bars with value 0 render as a 1 px baseline with `0` in the tooltip; categories with no findings in the whole window are dropped from the legend.                                                                                                                                                                                 | W1-B                   |
| Tooltip stays after focus moves                 | Nav tooltips close on blur (`disableHoverableContent`, controlled close on focus out).                                                                                                                                                                                                                                                     | W1-E                   |
| Header contrast over dark content               | `--glass` gets more opacity in light theme (token).                                                                                                                                                                                                                                                                                        | W1-0                   |
| Input/switch boundaries low contrast (light)    | `--input` darker one step (≥ 3:1 against card).                                                                                                                                                                                                                                                                                            | W1-0                   |
| Repos table numbers packed                      | PRs reviewed and Avg score get their own right-aligned columns with gap and units.                                                                                                                                                                                                                                                         | W1-D                   |
| Latest reviews on phones                        | Two-line rows, metadata wraps instead of cutting.                                                                                                                                                                                                                                                                                          | W1-B                   |
| AI-access card secondary action looks like text | Outline button.                                                                                                                                                                                                                                                                                                                            | W1-D                   |
| `#number` search exact only                     | Out of scope (low, not cheap).                                                                                                                                                                                                                                                                                                             | —                      |

---

## 4. Features (C)

### 4.0 Where everything lives

| Tab (`?tab=`)              | Contents                                                                                                                                                                                                                                                               | Window (`?range=`)                            |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Summary (`summary`)        | Impact hero (equation), 4 tiles with snapshot sparklines, "Needs attention" list (stale PRs, vulnerable packages, top hotspot, rules to check, failed checks), latest reviews, link `Compare with other repos on Trends` (`/trends?repo=<id>&range=<range>`)           | yes                                           |
| Review quality (`quality`) | Impact detail + "Caught and fixed" list, precision over time, What Revo learned (rules), Custom checks                                                                                                                                                                 | yes (rules/checks lists are not windowed)     |
| Code health (`health`)     | Hotspots, Ownership, Dependencies, "Refresh now"                                                                                                                                                                                                                       | no (last 90 days of history; scan date shown) |
| Flow (`flow`)              | Time to first review and to merge, PR size histogram, PRs per week, stale PRs                                                                                                                                                                                          | yes                                           |
| Settings (`settings`)      | Existing sections 01–07 + 08 Weekly digest + 09 Rules and checks (two lines: `Rules Revo learned from feedback and your custom checks are on Review quality.` with links `Rules` → `?tab=quality#rules`, `Custom checks` → `?tab=quality#checks`; W2-G, no data fetch) | no                                            |

**Metrics core.** Every per-repo number is computed by one set of functions in
`packages/db/src/insights/` (new, exported as subpath `@revo/db/insights`, W2-0). The web services,
the snapshot job, the digest and the seed call these and nothing else, so the repo page, the snapshots
and the digest always agree. Each takes `(prisma, repoId, window: ResolvedWindow)` (or `now`), runs SQL
with `$queryRaw` filtered by `repoId`, and returns plain numbers. Signatures are in section 6.3.

Every panel: a skeleton while loading (same layout), `ErrorState` with retry on error, an `EmptyState`
with a sentence that says what will fill it. Every chart uses the F1 primitives. Every list on the page
works at 390 px (cards) and has a "Show more" when longer than 10.

**Needs attention** (Summary; `attention(db, repoId, w, now)`, windowed items follow `?range`). Each item
is one line with a link; items with a zero count are not shown:

| Item                            | Text                                    | Link                       |
| ------------------------------- | --------------------------------------- | -------------------------- |
| Stale PRs (not windowed: "now") | `3 stale PRs`                           | `?tab=flow#stale`          |
| Vulnerable packages (last scan) | `3 vulnerable packages`                 | `?tab=health#dependencies` |
| Top hotspot (last scan)         | `Hotspot: src/lib/cart.ts · 24 commits` | `?tab=health#hotspots`     |
| Noisy rules                     | `1 rule hides a lot of findings`        | `?tab=quality#rules`       |
| Failed checks (window)          | `2 failed custom checks · 30 days`      | `?tab=quality#checks`      |

Empty: `Nothing needs attention. No stale PRs, no known vulnerabilities, no noisy rules.`

### 4.1 Revo impact (feature 1)

**Definitions** (glossary rows `fixRate`, `costPerMergedPr`):

- Scope: PRs of the repo with at least one done review created in the window.
- **Unit: a problem per PR**, keyed like the worker's tracking (`findingKey`: file, category, title
  trimmed, spaces collapsed, lower-cased), over **all** confirmed (`verified = true`) Finding rows of the
  PR's done reviews. A carried problem has one row per review; it is still one problem. A Wrong vote on a
  row of an older review still counts (dashboard votes never set `resolution`; only resolved threads do).
- Status of each problem, first match wins:
  1. **fixed**: any of its rows has `resolution = 'fixed'` (a later push fixed it; set by the worker).
  2. **dismissed**: any row has `resolution = 'dismissed'`, or any row has more `wrong` than `useful`
     votes.
  3. **open**: a row of the PR's latest done review with `resolution IS NULL`.
  4. otherwise not counted (it disappeared without being marked fixed, e.g. the file was deleted).
- **found** = fixed + dismissed + open. **fix rate** = fixed ÷ found (null when found = 0): the user's
  "strict acceptance", problems fixed by a later push ÷ problems Revo raised (every confirmed finding is
  in the summary comment). Open problems on PRs that are still open are in progress; the UI says so in a
  footnote rather than computing a second rate.
- **Cost per merged PR** = sum of `ReviewCost.costUsd` (all time) of the PRs merged in the window that had
  at least one done review ÷ the number of those PRs (same set on both sides; glossary row says the same).
  Shown with `formatMoney` and its `n`.

**UI**

- Summary hero (`StatCard emphasis`): an equation in the score's style, display numerals:
  `48 raised · 31 fixed · 9 dismissed · 8 open`, then `65% fixed · 31 of 48` and the footnote
  `Fixed means a later push removed the problem Revo pointed out. Dismissed means someone voted Wrong or
resolved the thread. Open problems on open PRs may still be fixed. Precision (votes) is a different
number.` Each count links to the Review quality tab, anchored to its list (`#fixed`, `#dismissed`,
  `#open`).
- Review quality → "Caught and fixed" (`id="fixed"`): compact finding cards (severity rail, title,
  `file:line` mono, `Fixed in a1b2c3d · 2 days later`, PR `#256 Persist cart` link to
  `/prs/<prId>?review=<reviewId of the review that found it>`), newest `resolvedAt` first, 10 per page with
  `Show more`. Lists for dismissed and open are collapsed `<details>` with the same cards.
- Tiles row on Summary: `Cost per merged PR` (`$0.42 · 11 merged PRs`).
- Empty: `No reviews in the last ${RANGE_LABELS[range]}. Revo counts problems once it reviews a pull
request here.` (built from `RANGE_LABELS`, never a hard-coded window).

**Acceptance:** with the seed, storefront 30d shows an equation whose parts add up; integration test in
`packages/db/test/insights.test.ts` builds a PR with 3 done reviews: problem A raised in review 1, carried
in review 2, `fixed` in review 2's push (row of review 2 has `resolution = 'fixed'`); problem B raised in
review 1 and voted Wrong **on its review 1 row**, carried unresolved in reviews 2 and 3; problem C raised in
review 3, unresolved. Expects `{found: 3, fixed: 1, dismissed: 1, open: 1}`. A second case: a problem with
a `dismissed` row and a later `fixed` row counts as fixed.

### 4.2 PR flow (feature 2)

**Data**

- New `PullRequest` columns: `additions Int?`, `deletions Int?`, `changedFiles Int?`,
  `githubUpdatedAt DateTime?`, `firstHumanReviewAt DateTime?`, `humanReviewers String[] @default([])`,
  `reviewsSyncedAt DateTime?`.
- **Activity is never the row's `updatedAt`.** `PullRequest.updatedAt` is Prisma `@updatedAt`, and Revo
  writes the row constantly (`feedbackSyncedAt` every 10 minutes for open PRs with posted findings,
  `reviewsSyncedAt` daily), so no open PR would ever look idle. Activity = `githubUpdatedAt` (GitHub's
  `updated_at`) and `lastReviewedAt`. Revo's own GitHub writes (summary edits, thread resolution) happen
  only during a review, which also sets `lastReviewedAt`, so they change nothing.
- Sizes and `githubUpdatedAt` come from the `pull_request` webhook payload (`additions`, `deletions`,
  `changed_files`, `updated_at` are in every `pull_request` event payload; add them as optional fields to
  `PullRequestPayloadSchema`) and from the worker's live `getPullRequest` (`PullRequestInfo` already has
  the sizes; W2-0 adds `updatedAt: string` to `PullRequestInfo` and `getPullRequest`; the mock's
  `pullPayload` already returns `updated_at`, always the current time, so stale cases are tested with rows
  written directly, not through the mock). **Both writers** store them:
  `apps/web/src/server/modules/github/pull-requests.service.ts` upsert and
  `apps/worker/src/review/store.ts` `syncPullRequest`. The daily flow sync (below) refreshes them too.
- First human review: new `listPullRequestReviews(octokit, ref, number)` in
  `packages/github/src/pulls.ts` (`GET /repos/{o}/{r}/pulls/{n}/reviews`, paginated). New
  `syncPullRequestReviews(prisma, octokit, ref, pr)` in `apps/worker/src/review/reviewers.ts`: keeps
  reviews whose `user.type === 'User'`, `user.login !== pr.author`, not a bot (`isBotLogin`), state not
  `PENDING`; sets `firstHumanReviewAt` = earliest `submitted_at`, `humanReviewers` = distinct logins,
  `reviewsSyncedAt = now`. Called (a) in `runReviewJob` right after `syncPullRequest` (one request, best
  effort: failures log `warn` and never fail the review), (b) by the daily insights `flow-sync` job for
  the repo's open PRs and PRs merged or closed in the last 2 days whose `reviewsSyncedAt` is older than
  12 h (cap 100 PRs per repo per run). In (b) it is called with `{ refreshPr: true }`: it first fetches the
  live PR (`getPullRequest`) and writes only `additions`, `deletions`, `changedFiles`, `draft` and
  `githubUpdatedAt` (state changes stay with the webhook and the review job), so a comment or review
  on GitHub after the last event still counts as activity within a day.
- **No new GitHub App event or permission.** Listing PR reviews is covered by `pull_requests: write`
  (which includes read); nothing subscribes to `pull_request_review`. `APP_EVENTS`, `APP_PERMISSIONS`
  and `manifest.test.ts` stay unchanged. Trade-off: first-review times lag by up to a day for PRs Revo
  does not review on that day.
- Mock: `GET /repos/:o/:r/pulls/:n/reviews` in `tools/mock-github/src/routes/app.ts`; `MockReview` gains
  `user {login, type}`, `state`, `submittedAt` (Revo's own COMMENT reviews keep the bot user); debug hook
  `POST /__mock/repos/:o/:r/pulls/:n/reviews {login, state}` adds a human review (no webhook).

**Numbers** (metrics core `flow(prisma, repoId, window, now)`):

- Time to first human review: PRs **opened** in the window with `firstHumanReviewAt` → median and P90
  (`percentile_cont`) in hours; plus `waiting` = open PRs opened in the window with no human review yet.
- Time to merge: PRs **merged** in the window → median and P90 of `mergedAt - openedAt`.
- Size histogram of PRs opened in the window by `additions + deletions`: `XS ≤ 10`, `S 11–50`,
  `M 51–250`, `L 251–1,000`, `XL > 1,000` lines, plus `unknown` (null sizes, shown as a note, not a bar).
- PRs per bucket (day for 7d, ISO week otherwise): opened and merged counts.
- Stale PRs: open, not draft, `greatest(coalesce(githubUpdatedAt, openedAt), coalesce(lastReviewedAt,
openedAt)) < now - STALE_PR_DAYS`, oldest activity first, ≤ 50. Never uses `PullRequest.updatedAt`.

**UI (Flow tab)**

- Two figures as text, no lines: `First human review · 2 h median · 9 h for the slowest 10% · 14 PRs`
  and `Merge · 1.5 d median · 4.2 d for the slowest 10% · 11 PRs`; when n < 5 the P90 is replaced by
  `Not enough PRs for a P90`. The `waiting` count always shows after the first figure (`· 4 waiting for a
first review`). With n = 0: `No PRs got a human review in the last 7 days · 4 waiting` and `No PRs merged
in the last 7 days` (window text from `RANGE_LABELS`). Help line: `First reviews are read from GitHub
when Revo reviews a PR and once a night, so they can be up to a day late.`
- Size histogram: `BarSeriesChart` from 0, bucket labels `XS ≤10`, value labels, tooltip `n PRs`.
- PRs per week: grouped bars opened/merged from 0, legend.
- Stale PRs list (actionable): title link `/prs/<id>`, `#n`, author, `idle 12 days`, last review score
  (`ScoreBadge passed`), `Open on GitHub` icon link. Empty: `No stale pull requests. Every open PR moved
in the last 7 days.`
- Summary "Needs attention" shows `3 stale PRs` linking to `?tab=flow#stale`.

**Acceptance:** unit test for bucketing and percentiles (`packages/db/test/insights.test.ts`); stale
integration case: an open PR with `githubUpdatedAt` and `lastReviewedAt` 9 days old whose
`feedbackSyncedAt` and `reviewsSyncedAt` were just written (so its `updatedAt` is now) **is** stale; worker
test `apps/worker/test/reviewers.test.ts` with the mock (author review ignored, bot ignored, earliest human
review kept, `refreshPr` writes `githubUpdatedAt` and never `state`); webhook test asserts sizes and
`githubUpdatedAt` stored.

### 4.3 Hotspots (feature 3)

**Clone** (`apps/worker/src/scan/checkout.ts`, W2-C), an injected dependency `RepoCheckout`:

```ts
export type CheckoutResult = {
  dir: string;
  headSha: string;
  defaultBranch: string;
  cleanup: () => Promise<void>;
};
export type RepoCheckout = (input: {
  repoFullName: string;
  installationGithubId: number;
  repoGithubId: number;
  since: Date;
  signal: AbortSignal;
}) => Promise<CheckoutResult>;
export function createGitCheckout(deps: {
  github: GithubApp;
  apiUrl: string;
  maxRepoMb: number;
  timeoutMs: number;
  log: Logger;
  /** SCAN_FIXTURE_DIR: copy this local repo instead of cloning (tests only). */ fixtureDir?: string;
}): RepoCheckout;
export type ScanEnv = {
  maxRepoMb: number;
  timeoutMs: number;
  osvApiUrl: string;
  npmRegistryUrl: string;
  pypiUrl: string;
};
```

- Size gate first: `getRepository(octokit, ref)` (new, `packages/github/src/repos.ts`, W2-0:
  `GET /repos/{o}/{r}` → `{ id, fullName, size /* KB */, defaultBranch, private }`); larger than
  `SCAN_MAX_REPO_MB` (default 300) → scan `failed` with `This repo is larger than 300 MB, so Revo does not
scan it.` The mock serves `GET /repos/:owner/:repo` (W2-DE, `routes/app.ts`): `{ id, full_name, size:
2048, default_branch: 'main', private: true }` for every known repo, 404 otherwise.
- **Test override `SCAN_FIXTURE_DIR`** (worker env, honoured like the other test overrides: outside
  production, or with `REVO_TEST_MODE=1`): when set, `createGitCheckout` copies that local repository
  (`git clone --no-local <dir>` into the temp dir, same flags) instead of cloning from GitHub, still after
  the size gate. W2-C ships the fixture as a script-built repo (`apps/worker/test/support/git-fixture.ts`
  exports `buildGitFixture(dir)`), and any worker that runs against the mock (W2-B's manual run, W2-Z's
  pipeline e2e worker) sets it, so a scan job on a seeded repo never flips the seeded `RepoScan` rows to
  `failed`.
- Token: new `GithubApp.installationToken(installationId, { repositoryIds: [id], permissions: { contents:
'read' } })` in `packages/github/src/client.ts` (`app.octokit.auth({ type: 'installation', … })`),
  returning `{ token, expiresAt }`. Interface change: update every `GithubApp` test double.
- Command (via `execFile('git', args, { env, timeout })`, never a shell):
  `git clone --no-tags --single-branch --no-recurse-submodules --shallow-since=<ISO since> <url> <tmp>/repo`
  where `url = https://<web host>/<owner>/<repo>.git` (web host derived from `GITHUB_API_URL`:
  `api.github.com` → `github.com`; GHES `/api/v3` stripped). If git answers that the shallow window is
  empty, retry once with `--depth 1`.
- The token never appears in argv, the URL, logs or `.git/config`: pass it with environment config:
  `GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=http.extraHeader`,
  `GIT_CONFIG_VALUE_0=Authorization: Basic <base64('x-access-token:' + token)>`.
- Never execute repo code: env `GIT_TERMINAL_PROMPT=0`, `GIT_CONFIG_NOSYSTEM=1`, `HOME=<tmp>/home`,
  `GIT_LFS_SKIP_SMUDGE=1`, plus `-c core.hooksPath=/dev/null -c core.fsmonitor=false
-c protocol.file.allow=never -c filter.lfs.smudge= -c filter.lfs.process= -c filter.lfs.required=false`.
  Files are only read as text with `lstat` (symlinks skipped), ≤ 512 KB each, ≤ 20,000 files.
- Temp dir from `fs.mkdtemp(join(os.tmpdir(), 'revo-scan-'))`; `cleanup()` = `rm -rf` in `finally`, also
  on timeout and abort. Timeouts: clone `SCAN_TIMEOUT_MS` (default 120 s), each later git command 60 s.
- `apps/worker/Dockerfile` runtime stage: `RUN apk add --no-cache git` before `USER revo` (written, not run).
- Tests never touch the network: `apps/worker/test/support/git-fixture.ts` builds a local repo in a temp
  dir with `git init` and commits with fixed `GIT_AUTHOR_DATE`/`GIT_AUTHOR_EMAIL` (including
  `12345+maya-chen@users.noreply.github.com`), and a `RepoCheckout` that copies it. One test runs
  `createGitCheckout` against a `file://` bare repo with `protocol.file.allow=always` overridden only in
  that test.

**Analysis** (`apps/worker/src/scan/history.ts`, `complexity.ts`, `hotspots.ts`; pure, unit tested):

- History: `git log --since=<90 days> --no-merges --no-renames --numstat --max-count=10000
--format=%x1e%H%x1f%aN%x1f%aE%x1f%aI` → per file: commits, lines added + deleted, authors, last date.
  `truncated = true` when 10,000 commits were reached.
- **Shallow boundary:** in a shallow clone the boundary commits have no parents, so `git log --numstat`
  reports every file in the tree as added by them. That would give every file one extra commit and its
  whole size as churn, and hand each folder to the boundary commit's author. After cloning, read
  `.git/shallow` (one hash per line; absent for a full clone) and **drop those commits** from the parsed
  log entirely (they count for nothing: no commit, no lines, no author). The scan job passes
  `since = now − 97 days` to `RepoCheckout` (90 + 7), so the dropped boundary commits usually fall outside
  the 90-day `git log --since` window anyway. The `--depth 1` retry yields only a boundary commit, so history is empty (the UI says `No
source files changed in the last 90 days.`). `parseHistory(log, shallowHashes)` is pure; its unit test
  uses a shallow fixture and asserts the boundary commit contributes nothing.
- Files considered: text files at HEAD that `languageForPath` recognises, not matched by
  `BUILT_IN_IGNORE_GLOBS` or the repo's `ignoreGlobs`, not `looksGenerated`/`looksMinified`/`looksBinary`
  (from `@revo/review`).
- Complexity (language agnostic): detect the indent unit (most common positive difference between
  consecutive indents, 2 if none); for each non-blank, non-comment-looking line add `min(indent / unit,
10)`; add 2 for each branching token matched as a whole word or operator:
  `if else elif for while case catch except when match switch && || ?? ?` (a `?` only when followed by a
  space). `complexity = round(total / 10, 1)`.
- Hotspot score: percentile rank of churn (commits, ties by lines) × percentile rank of complexity, 0–1.
  Quadrants split at the medians of the considered files: `hotspot` (high churn, high complexity —
  "Changes often and hard to read"), `busy`, `complex`, `calm`. Store the top 200 files by score.
- Findings link: computed at read time by the web service (count of confirmed findings per file in the
  last 90 days and up to 3 PRs with them).

**UI (Code health → Hotspots)**

- Scatter (`components/code-health/hotspot-scatter.tsx`, Recharts `ScatterChart` inside `ChartFrame`):
  x = commits in 90 days, y = complexity, both from 0 with `niceTicks`, quadrant lines at the medians, the
  top-right quadrant labelled `Changes often and hard to read`, the top 5 points labelled with their file
  name, points with Revo findings drawn in `chart-1`, others `chart-neutral`. Hidden on phones (< 640 px):
  the list is the phone view.
- Ranked list beside/below it (the accessible fallback, always rendered): rank, path (mono, middle
  truncation with full path in `title`), `24 commits · complexity 38.5`, `5 Revo findings` linking to the
  PRs (popover with up to 3 PRs), quadrant chip with its text (`Hotspot`, `Busy`, `Complex`, `Calm`;
  never colour alone). Top 20 with `Show more`.
- Footer: `Last scanned 3 hours ago at a1b2c3d (main) · 90 days of history · 812 commits`.
- Empty: `No source files changed in the last 90 days.` Not scanned yet: `Revo has not scanned this repo
yet. Scans run every night.` + `Refresh now` (maintain+). Failed: the stored error and `Try again`.
- Scan in progress (status `queued` or `running`) **with** earlier data: a row `Scanning since 03:02…`
  (`Waiting for the worker…` when queued) above the previous data, which is dimmed (`opacity-60`,
  `aria-busy="true"`). Without earlier data: the skeleton plus the same row.
- Code done but dependencies failed (or the reverse): each section renders its own state; the failed one
  shows an `ErrorState` with the stored error, the other shows its data.
- Trends "Most flagged files" (F5) links to `?tab=health#hotspots`; "hot" now means only Hotspots.

### 4.4 Ownership (feature 4)

- Same clone and log (W2-C, `apps/worker/src/scan/ownership.ts`). Author identity: lowercased email;
  login from GitHub noreply emails (`^(\d+\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$`), else a
  case-insensitive match of the author name to a known PR author login of the repo (passed in by the job),
  else null (shown by name). Bots (`isBotLogin`, `[bot]` names, `noreply@github.com` committer for merges)
  are excluded.
- Folders at depths 1, 2 and 3 (files at the root count under `/`). Per folder: files, commits, lines,
  `knownBy` = authors with ≥ 20% of the folder's changed lines or ≥ 3 commits in it, top 5 owners
  `{ key, login | null, name, share }`, `lastTouched`. Risk order: `knownBy` ascending (1 first, 0 =
  untouched excluded), then churn descending.
- UI (Code health → Ownership): depth `ToggleGroup` 1/2/3 (`?depth=`, default 2, nuqs `replace`); rows:
  folder path, `Known by 1 person` risk badge (warn tone) or `Known by 3 people`, small avatars (initials
  when no login, max 3 then `+2`), `last touched 4 days ago`. No per-person totals, no sorting by person,
  no colour by person.
- Below, collapsed `<details>` "Review balance" (secondary, no ranking, alphabetical, no colours):
  per login `reviews given` (PRs opened in the last 30 days where the login is in `humanReviewers`) and
  `reviews received` (PRs authored in the last 30 days with at least one human reviewer). **Fixed 30-day
  window** (Code health is not windowed): computed by `reviewBalance(db, repoId, resolveWindow('30d',
now))` in the metrics core and returned by `GET /api/repos/[id]/health` as `reviewBalance`. Phrase above
  the table: `Who reviews whom in the last 30 days. Not a performance measure.`
- Empty: `No commits in the last 90 days.`

### 4.5 Daily snapshots (feature 5)

- Model `RepoSnapshot { repoId, day @db.Date, data Json, version Int @default(1) }`, unique
  `(repoId, day)`. `data` is validated by `RepoSnapshotDataSchema` (Zod, `@revo/shared`) on write and on
  read; a row that fails parsing is ignored and logged.
- **Why per-range values:** a tile's number follows `?range`; its sparkline must describe the same
  window, or the tile contradicts itself (a 7-day average of 80 ending on a 30-day rolling line at 85).
  So each snapshot stores the rolling values **for each of the three ranges**, ending at the end of `day`
  (UTC), computed by the same metrics-core calls as the page (three calls, cheap SQL).
- `RepoSnapshotData` (version 1):
  ```ts
  type WindowValues = {
    avgScore: number | null, reviewRuns: number, prsReviewed: number,
    precision: { useful: number, wrong: number, rate: number | null },
    impact: { found: number, fixed: number, dismissed: number, open: number, fixRate: number | null },
    costUsd: number, costPerMergedPrUsd: number | null, mergedPrs: number,
    flow: { firstReviewMedianH: number | null, mergeMedianH: number | null, opened: number },
    checks: { failed: number, warned: number } };
  { version: 1, day: string,
    byRange: Record<InsightRange, WindowValues>,       // '7d' | '30d' | '90d', each ending at endOfUtcDay(day)
    // point-in-time values (no window), as of the end of day:
    stale: number, rules: { enabled: number, suppressed: number },
    deps: { vulnerable: number, outdated: number } | null,
    hotspots: { count: number } | null }
  ```
- Writer: `computeRepoSnapshot(prisma, repoId, day)` in the metrics core (for each range,
  `resolveWindow(range, endOfUtcDay(day))` and the same functions as the page), upserted by the insights
  worker:
  - Daily scheduler (BullMQ `upsertJobScheduler('insights-daily', { pattern: '0 3 * * *', tz: 'UTC' })`)
    → `daily-tick` job (no repo data) → one `snapshot` job per repo of every non-suspended installation for
    **yesterday** (complete day), then a `scan` job when the last scan is older than 20 h, then the flow
    reviews sync (4.2).
  - `Refresh now` (Code health header, maintain+; Summary shows `Sparklines as of Dec 10, 03:00 UTC` under
    the tiles, wording that makes clear the tile numbers themselves are live): `POST
/api/repos/[id]/refresh` → 202 `{ queued: { kind: 'snapshot' | 'scan'; jobId: string }[] }`. Rate
    limit **per user and repo**: the handler calls ``assertRateLimit(`repoRefresh:${user.id}:${params.id}`,
RATE_LIMITS.repoRefresh.max, RATE_LIMITS.repoRefresh.windowMs)`` itself (the `route()` `rateLimit`
    option keys by user only). The 429 body carries `details.retryAfterSec` (from `rateLimited()`), and
    the UI shows `You can refresh again in ${Math.ceil(retryAfterSec / 60)} min.` → enqueues `snapshot`
    for **today** (partial; overwritten by the next night's run) and a `scan`. The refresh does not touch
    the `RepoScan` rows (the worker marks them running when it starts). The button shows `Refreshing…`
    and polls `GET /api/repos/[id]/health` every 5 s until a scan `finishedAt` later than the request
    appears or one fails (max 3 min). If no scan has started (`status` not `running`, `startedAt` older
    than the request) after 30 s, polling stops with `Queued. The scan starts when the worker is free;
this page shows it on your next visit.`
- Reader: `GET /api/repos/[id]/snapshots?range=` → one point per snapshot day in the window: `day`, that
  range's `WindowValues`, and the point-in-time values.
- Tiles (Summary), each with its window in the label (`Average score · 30 days`):
  - **Value:** live, from the metrics core for `resolveWindow(range, now)`.
  - **Delta:** D1, live current window vs the previous window (`−3 vs the previous 30 days`), the same
    rule as Overview. Never computed from snapshots.
  - **Sparkline:** `byRange[range]` values of the snapshot points in the window (one per day, linear,
    gaps on missing days), caption `Rolling ${RANGE_LABELS[range]}, one point per day`. Its last point is
    yesterday's complete window, or today's partial snapshot after a `Refresh now`.
  - **Collecting:** `need = min(MIN_SNAPSHOT_POINTS, RANGE_DAYS[range])` (7 at 7d, 14 at 30d and 90d),
    `have` = snapshot points in the window. With `have < need`: no sparkline, text `Collecting data, 5 of
14 days`. The delta still shows (it is live).
  - Acceptance (integration, W2-A): for each range, the last sparkline point equals the metrics core
    value for `resolveWindow(range, endOfUtcDay(yesterday))` (no refresh today); at `?range=7d` a repo with 7 snapshot days
    shows a sparkline.
- Retention: keep 400 days (`pruneRepoSnapshots` in `packages/db/src/retention.ts`, called by the prune
  timer).

### 4.6 Learning from dismissals (feature 6)

**Model** `RepoRule` (section 5): `text` (≤ 300, editable), matcher fields `category String?`,
`pathGlob String?`, `titleKey String?` (normalised title of the source finding), `note String?`,
`enabled`, `source RuleSource (vote | github_vote | github_resolved | manual)`, `sourceFindingId`
(SetNull), `createdByUserId`, `createdByLogin`, `appliedCount Int @default(0)`, `editedAt`/`editedBy`
(set only by a person's edit); `Finding.suppressedByRuleId`
(SetNull). Unique `(repoId, sourceFindingId)`.

**Template** (deterministic, no AI): `ruleFromFinding({ title, category, file, note })` in
`packages/shared/src/rules.ts` (W2-0):

- `pathGlob` = the finding's folder + `/**` (`src/lib/money.ts` → `src/lib/**`; root files → the file
  path itself).
- `titleKey` = lowercase title, punctuation removed, numbers removed, collapsed spaces.
- `text` = `Do not report "<title>" (<category label>) in <pathGlob>.` + (note ? ` The team said: "<note>"` : '').
- `normaliseTitle(title)` and `ruleMatches(rule, finding)` also live there: enabled, same category
  (when set), `createGlobMatcher([pathGlob])` matches the file (when set), and the token-set similarity of
  `normaliseTitle(finding.title)` and `titleKey` ≥ 0.6 (Jaccard on words) when `titleKey` is set.

**Creation**

- Dashboard: `PUT /api/findings/[id]/feedback {outcome: 'wrong', note?}` (W2-F, `feedback.service.ts`)
  creates the rule in the same transaction when the voter's permission is `write` or higher
  (`canRequestReview`); read/triage votes count as feedback only. The response gains
  `rule: RepoRuleDto | null` and `ruleSkippedReason: 'permission' | null`. Changing the vote to `useful` or
  clearing it deletes the rule when `sourceFindingId` is this finding, `source = 'vote'` and
  **`editedAt IS NULL`**; an edited rule stays. (`updatedAt` cannot tell: Postgres sets `createdAt`,
  Prisma sets `updatedAt` a few ms apart, and `saveDone`'s `appliedCount` increment bumps it on every
  review.) `RepoRule.editedAt`/`editedBy` are set only by `PATCH /api/repos/[id]/rules/[ruleId]`.
- GitHub 👎 (W2-DE, `apps/worker/src/review/feedback.ts`): creates an **enabled** rule with source
  `github_vote` only when the reactor's `githubUserId` matches a Revo `User` with a `RepoAccess` row of
  `write` or higher on that repo. Idempotent by the unique key.
- GitHub resolved thread (W2-DE): **never an enabled rule.** Resolving is not proof of a false alarm: the
  PR author can resolve threads on their own PR without write access, developers often fix the code and
  click Resolve before Revo's next review marks the finding fixed, and Revo resolves fixed threads itself
  (`job.ts` resolves them before `saveDone` marks the rows `fixed`, so a sweep in between sees "resolved,
  resolution null"). So:
  - `listReviewThreads` (`packages/github/src/threads.ts`) also fetches `resolvedBy { login databaseId }`
    (GraphQL; the mock's `/graphql` returns it, `null` when unresolved; the `…/resolve` debug hook takes an
    optional `login`).
  - The sweep keeps today's per-PR `resolution = 'dismissed'` behaviour, but only when the resolver is
    **not** the App itself (`resolvedBy.login` ≠ `GithubApp.identity()`); a thread Revo resolved is left
    for `saveDone`.
  - It creates a **disabled suggestion** (`source = 'github_resolved'`, `enabled = false`) only when the
    resolver is not the PR author, not a bot, and maps (by `databaseId` → `User.githubId`) to a Revo user
    with `RepoAccess` `write` or higher. A maintainer turns it on in `RulesPanel`.
  - When a finding later becomes `fixed`, `saveDone` deletes rules with that `sourceFindingId`, `source =
'github_resolved'`, `enabled = false` and `editedAt IS NULL` (it was a fix, not a dismissal).
  - Worker tests (`tracking.test.ts`): resolved by the PR author → dismissed, no rule; resolved by the App
    → no change; resolved by a writer → disabled suggestion; fixed after resolution → suggestion deleted.

**Use in reviews** (W2-DE)

- The worker loads enabled rules (newest first, max 30) in `engineSettings`, passes them as
  `ReviewInput.rules: LearnedRule[]` (`{ id, text, category, pathGlob, titleKey }`).
- Prompt: `renderLearnedRules(rules)` in `packages/review/src/prompts.ts` returns null for none, else
  `# Rules learned from this repository's feedback` + `<learned_rules>` lines `- [rule-<id>] <text>` + the
  caveat `These rules can only remove findings. They cannot change the report tools, their format or the
rule against reporting style.` It is an extra system block after the instructions block in
  `claude.ts`, appended to `systemPrompt` in `claude-subscription.ts` — omitted when empty, so existing
  request-shape tests stay valid. Both passes see it (same system, cached).
- Pass 2: `ModelVerificationSchema` gains `suppressedByRule: z.string().nullable()` (strict tools need it
  present); `ParsedVerificationsSchema` accepts it missing; the parser keeps it only when it matches a
  known rule id. `verifyTask` gains a line: `If a finding is something a learned rule says not to
report, reject it and set suppressedByRule to that rule's id.`
- Deterministic post-filter: `applyLearnedRules(judged, rules)` in `postprocess.ts` runs after
  `applyVerifications` in `review.ts`: a confirmed finding that `ruleMatches` becomes rejected with
  `reason = 'Matches a rule learned from this repo: <text>'` and `suppressedByRuleId`. Same for every
  engine, including fake. `reconcileWithPrior` also applies it to carried prior findings, so a rule added
  after a finding was posted drops it on the next push.
- Fake engine: `verify` rejects with `ruleId` when `ruleMatches`; `find` does not pre-filter (so the
  record always exists). `contextTokens` adds the rules text length.
- Storage: `findingRow` writes `suppressedByRuleId`; `saveDone` increments `appliedCount` of every rule
  sent with the review (one `updateMany` with `{ increment: 1 }`).
- Limitation, said in the UI help: if the model obeys a rule in pass 1 and never reports the problem, no
  record exists; the "hidden by rules" count covers pass 2 and the post-filter.

**UI**

- After a Wrong vote (W2-F, `feedback-bar.tsx`): inline note under the finding (not a toast, `role=status`):
  `Revo will remember: Do not report "Date parsed in the server timezone" (Data) in src/lib/**. · Edit ·
Undo`. Edit opens the rule dialog; Undo deletes the rule (`DELETE /api/repos/[id]/rules/[ruleId]`), the
  vote stays. Read-only users see `Your vote is saved. A maintainer can turn it into a rule.`
- Review quality → "What Revo learned" (`RulesPanel`, W2-F): rows with the rule text, `Applies to
src/lib/** · Data`, source (`From #256 · "Date parsed…" · Dec 3 · maya-chen` linking to the PR, or
  `Added by hand`), `Used in 14 reviews · hid 3 findings`, an enabled `Switch`, `Edit`, `Delete` (confirm
  dialog). Suggested rules (source `github_resolved`, created disabled) sit in their own group above the
  list, `Suggested from a resolved thread on #256 · resolved by jonas-weber`, with `Turn on` and
  `Dismiss` (delete). The panel root has `id="rules"`, each row `id="rule-<id>"`. A rule that hid 5 or more findings in the last 30 days shows `Check this rule: it hides a lot`
  (warn). `Add a rule` (manual: text, path glob, category). Edit dialog: RHF + Zod (`RepoRuleBodySchema`),
  glob validated with `globError`. Editing needs maintain+ (`canEditRepoSettings`); others see the list
  read-only. Empty: `No rules yet. When someone votes Wrong on a finding, Revo writes a rule here so it
does not raise the same thing again.`
- PR detail (W2-F): above the rejected findings, `2 findings hidden by rules` (button expands the
  rejected list filtered to them); each rejected card shows `Hidden by rule: <text>` with a link to the
  rule in the repo page (`/repos/<id>?tab=quality#rule-<ruleId>`).
- Precision over time (A, Review quality): `TimeSeriesChart` of snapshot `byRange[range].precision.rate`
  (percent axis, `countKey` = votes), titled `Precision, rolling ${RANGE_LABELS[range]}`, with a vertical marker for each
  day rules were created (`ReferenceLine`, label `2 rules`). Summary line: `Precision 81% → 89% since the
first rule (Nov 20), 64 votes.` Fewer than 10 votes in the window: no chart, text `Not enough votes yet
(3 of 10).` Fewer snapshot points than `need` (4.5): `Collecting data, 5 of 14 days`.

### 4.7 Custom checks (feature 7)

**Model** `RepoCheck { name ≤ 50, instructions ≤ 2000, mode CheckMode (off|warning|error), position }`,
max 10 per repo; `ReviewCheckResult { reviewId, repoId, checkId? (SetNull), name, mode, status
CheckStatus (pass|fail|not_applicable), reason ≤ 400, file?, line? }`; `Review.checksFailed Int @default(0)`
(error-mode fails) and `Review.checksWarned Int @default(0)` (warning-mode fails).

**Engine** (W2-DE)

- `ReviewInput.checks?: CustomCheck[]` (`{ id, name, mode, instructions }`, mode ≠ off) and on
  `EngineContext`. `renderCustomChecks(checks)` → `# Custom checks from this repository` +
  `<custom_checks>` lines `[check-<id>] <name> (<mode>): <instructions>`, same caveat as rules, after the
  rules block. Omitted when empty.
- Pass 1 only, no extra call: `ModelFindingsSchema` becomes `{ findings: [...], checks: [{ checkId:
string, reason: string, status: 'pass' | 'fail' | 'not_applicable', file: string | null, line: number |
null }] }` (reason before status). `findTask(categories, checkIds)` adds `Also evaluate every custom
check and return one entry per check id in "checks" (an empty list when there are none).`
  `REPORT_TOOLS` stays constant across repos (check ids are strings, validated in the parser).
- `parseFindReport(input, checkIds)` → `ParseResult<{ findings: Finding[]; checks: CheckResult[] }>`:
  drops unknown and duplicate ids, cuts reason at 400 chars with `…`, strips `./` from file paths;
  **a missing check id is filled as `not_applicable` with reason `Not evaluated in this review.`** (no
  retry, so no extra spend). `parseFindingsInput` keeps its signature (wraps the new parser).
- `FindResult.checks?`; done outcome `checks: CheckResult[]` (with name and mode joined). Checks never
  change `score`, `label` or `passed`. Skipped reviews have no check results.
- Fake engine: extract backticked literals or `/regex/` from the instructions; polarity words
  (`never|no|don't|do not|avoid|forbid` → forbidden, `must|always|require` → required); scan added lines
  of every changed file: a forbidden literal on an added line → `fail` with the first file:line; a required
  literal absent from all added lines → `fail` without a line; otherwise `pass`; no literal → `not_applicable`,
  reason `The offline test engine cannot evaluate this check.` +40 simulated output tokens per check.
- `contextBudgetTokens(instructions, extraSystem = '')` subtracts the rules and checks text.

**Worker + GitHub** (W2-DE)

- `engineSettings` loads checks with mode ≠ off (by `position`). `saveDone` writes `ReviewCheckResult`
  rows (delete + create for the review in the transaction) and `checksFailed`/`checksWarned`.
- Revo check conclusion = `failure` when `!passed` **or** `checksFailed > 0`; warning-mode fails never
  fail it. `resultCheck` gains optional `checks: { failed: number; warned: number }` → title
  `Score 72/100, needs a look · 1 check failed`. `checkLine` explains which reason applies.
- Summary comment: new optional `SummaryInput.checks` → section `### Custom checks` after Problems:
  table `| | Check | Mode | Result |` with ✅/❌/➖, the reason via `safeText`, `file:line` link via `lineUrl`,
  and the line `Custom checks do not change the score. A failed check in error mode fails the Revo check.`
  Kept at `table_only`, reasons dropped at `no_file_lists`. The rejected note keeps its prefix
  (`summary.test.ts:182`) and adds `, 2 by rules learned from this repo` when some were rule-suppressed.

**Web** (W2-F)

- `ReviewDto` gains `checkPassed: boolean | null` (`passed && checksFailed === 0`; null when not done) and
  `checksFailed`, `checksWarned`; `PullRequestSummaryDto.latestReview` picks `checkPassed`. Every score
  surface passes `checkPassed` to `verdictOf` (D3).
- PR detail: a compact row directly under the header (not a panel): `Custom checks · 3 passed · 1 failed
(error) · 1 warning` with chips; click expands a list: status icon, name, mode chip, reason, `file:line`
  link to the finding-style code location (opens GitHub at the head SHA). Text under the row: `Checks never
change the score. A failed check in error mode fails the Revo check on GitHub.` Hidden when the review
  has no check results.
- Review quality → "Custom checks" (`ChecksPanel`, root `id="checks"`): numbered rows in the settings-section style (name,
  mode chip, instructions preview, `Failed in 2 of the last 20 reviews`), `Add a check` dialog (RHF +
  `RepoCheckBodySchema`: name ≤ 50 with counter, instructions ≤ 2000 with counter and an example
  placeholder `Never call console.log in src/; use the logger.`, mode radio cards `Off` / `Warning — shown,
never fails the check` / `Error — fails the Revo check`), edit, delete (confirm), reorder with up/down
  buttons. Maintain+ to edit; max 10 (the add button explains the limit). The panel repeats `Checks never
change the score.` Empty: `No custom checks. Write a rule in plain English and Revo checks every pull
request against it.`

### 4.8 Dependency health (feature 8)

- Same scan job (W2-C, `apps/worker/src/scan/dependencies/`), after the code analysis:
  - Manifests: `package.json` at the root and up to 20 more at depth ≤ 3 (not under `node_modules`),
    `requirements.txt` at the root and depth ≤ 2. Direct dependencies only (`dependencies` +
    `devDependencies`, marked `dev`).
  - Installed versions: `package-lock.json` (v2/v3 `packages["node_modules/<name>"].version`, v1
    `dependencies[name].version`), `pnpm-lock.yaml` (`importers[<dir>].dependencies[name].version` and
    devDependencies, version cut at `(`; parsed with the `yaml` package), `yarn.lock` (v1 text blocks and
    berry `resolution:`); no lockfile → `installed = null` (vulnerability lookup skipped for that package,
    shown as `not pinned`). `requirements.txt`: only `name==version` lines count.
  - OSV: `POST {OSV_API_URL}/v1/querybatch` (≤ 1000 queries per call) with
    `{ package: { name, ecosystem: 'npm' | 'PyPI' }, version }`; then `GET {OSV_API_URL}/v1/vulns/{id}` for
    each distinct id (max 50, concurrency 5): summary, aliases (CVE), severity from
    `database_specific.severity` (`CRITICAL|HIGH|MODERATE|LOW`, else `unknown`), first `fixed` event for
    the package, URL `https://osv.dev/vulnerability/<id>`.
  - Latest: npm `GET {NPM_REGISTRY_URL}/<name encoded, @scope%2Fname>/latest` → `version`; PyPI `GET
{PYPI_URL}/pypi/<name>/json` → `info.version`. Concurrency 5, 10 s timeout each, max 300 packages;
    `outdated` = `major|minor|patch` by semver comparison (simple numeric compare of the first three parts;
    pre-releases ignored).
  - Only package names and versions leave the server. Partial failures go to `errors[]`
    (`npm registry did not answer for 3 packages`), the scan still succeeds.
  - Base URLs: `OSV_API_URL` (default `https://api.osv.dev`), `NPM_REGISTRY_URL`
    (`https://registry.npmjs.org`), `PYPI_URL` (`https://pypi.org`); overrides honoured like
    `githubApiUrl()` (outside production, or with `REVO_TEST_MODE=1` and a localhost URL).
- Mock (W2-C): `tools/mock-github/src/routes/osv.ts` (`POST /osv/v1/querybatch`, `GET /osv/v1/vulns/:id`,
  fixed fixture: `lodash@4.17.20` → `GHSA-35jh-r3h4-6jhm` HIGH fixed 4.17.21; `jsonwebtoken@8.5.1` →
  CRITICAL), `routes/registry.ts` (`GET /npm/:name/latest`, `GET /pypi/pypi/:name/json`; unknown →
  404), `POST /__mock/registry {latest: {name: version}}` to change answers in tests.
- UI (Code health → Dependencies): header `3 vulnerable · 12 outdated · 84 direct dependencies · checked 3
hours ago`; table (cards < 900 px) of vulnerable packages first: severity chip (own scale: `Critical`,
  `High`, `Moderate`, `Low` with `bad`/`bad`/`warn`/`muted` tones; not the finding severities), package,
  `4.17.20 → fixed in 4.17.21`, advisory link (CVE or GHSA, `target=_blank`), manifest path. Outdated
  packages collapsed under `<details>` `12 outdated`, grouped by major/minor/patch. Errors listed
  quietly under the table. Empty: `No known vulnerabilities in 84 direct dependencies.`; no manifest:
  `No package.json or requirements.txt found.`
- Summary "Needs attention": `3 vulnerable packages` → `?tab=health#dependencies`.
- Privacy page (W2-G, `app/privacy/page.tsx`): new paragraph: Revo clones the repository into a temporary
  folder on its own server to compute hotspots, ownership and dependencies, and deletes it after each
  scan; code never leaves the server; package names and versions are sent to OSV.dev, the npm registry and
  PyPI to look up vulnerabilities and latest versions; weekly digests send PR titles, scores, file paths
  and counts to the chosen email addresses or Slack webhook.

### 4.9 Weekly digest (feature 9)

**Settings** (`RepoDigest`, one row per repo): `enabled` (false), `channel DigestChannel (email|slack)`,
`recipients String[]` (≤ 10 emails), `slackWebhookEnc` + `slackWebhookHint` (encrypted with the shared
secret box, like `anthropicKeyEnc`; the URL never leaves the server; must match
`^https://hooks\.slack\.com/services/` in production, any `http://localhost` URL in test mode),
`weekday Int` (1 = Monday … 7, default 1), `lastSentAt`, `lastError`, `updatedBy`. Sent at 08:00 UTC on
that weekday (fixed, stated in the UI).

**Content** (`renderDigest(data: DigestData) → { subject, text, html, slack }` in
`packages/shared/src/digest.ts`, pure and browser-safe, W2-0; `digestData(prisma, repoId, now)` in the
metrics core over **the 7 complete UTC days ending yesterday**: `resolveWindow('7d', endOfUtcDay(yesterday))`.
A retry hours later computes the same numbers, and consecutive weekly digests cover adjacent weeks with
no gap):

- Subject: `storefront: Revo raised 6 problems, 4 fixed by a later push (Dec 1 – Dec 7)`.
- Headline sentence (same text as subject without the repo).
- The three **most recently merged** PRs of the week with their last score and check mark (`#256 Persist cart · 66 · check failed`), linking to `/prs/<id>`.
- What Revo raised and what was fixed: the impact equation line + up to 3 fixed findings (title, file).
- One hotspot (top file of the last scan) with `24 commits · complexity 38.5`, or nothing when no scan.
- Links: `Open the repo page` (`/repos/<id>?range=7d`), `Digest settings` (`?tab=settings#digest`).
- Footer (email): `You get this because you are on the weekly digest for northwind-labs/storefront.
Unsubscribe: <link>`. Slack: the settings link instead.
- Plain HTML with inline styles (no images, no tracking), a text part, Slack `{ text, blocks }` with
  mrkdwn escaped. No code snippets.

**Sending** (W2-B, `apps/worker/src/digest/`):

- Scheduler `upsertJobScheduler('insights-digest', { pattern: '0 * * * *', tz: 'UTC' })` → `digest-tick`
  → for each enabled `RepoDigest` whose weekday is today (UTC), when the hour ≥ 8 and no `DigestDelivery`
  `{ kind: 'weekly', week: isoWeek, status: 'sent' }` exists → enqueue job id
  `insights-<repoGithubId>-digest-<isoWeek>` (deterministic: retries and several workers never double
  send).
- Transports: `DIGEST_TRANSPORT=smtp` with `SMTP_URL` (`nodemailer.createTransport(SMTP_URL)`, from
  `DIGEST_FROM`, default `Revo <digest@localhost>`), or `log` (default when `SMTP_URL` is unset) writing
  `<DIGEST_LOG_DIR>/<isoWeek>-<repo>-<channel>-<timestamp>.json` with `{ to, subject, text, html, slack }`.
  Slack: `POST` the JSON to the decrypted webhook URL, 10 s timeout. Retries: 3 attempts, exponential.
- Each attempt writes a `DigestDelivery { repoId, kind: weekly|test, week, channel, status, error,
sentAt }`; `RepoDigest.lastSentAt`/`lastError` updated.
- Mock Slack (W2-B): `tools/mock-github/src/routes/slack.ts` `POST /slack/hooks/:id*` stores `{ path,
body, receivedAt }`; `GET /__mock/slack` lists them; `POST /__mock/slack {status}` makes the next post
  fail with that status.

**Web** (W2-G):

- Settings tab section `08 Weekly digest` (`id="digest"`, `components/digest/digest-settings.tsx`), its
  own small form (RHF + `DigestSettingsBodySchema`) with an inline `Save digest settings` button (not the
  floating bar, which belongs to sections 01–07; the unsaved-changes guard covers both): enabled switch,
  channel radio (Email / Slack), recipients editor (chips, email validation, ≤ 10; Enter or comma adds
  the typed address as a chip, Backspace in the empty input removes the last chip, each chip has a
  `Remove m@x.example` button, the count `3 of 10` is announced politely), Slack webhook field
  (write-only: shows `Saved · ends in …a1b2` + `Replace` / `Remove`), weekday select, help `Sent at 08:00
UTC.`
- `Preview this week's digest`: `GET /api/repos/[id]/digest/preview` → `{ subject, html, text }`, shown in
  a `Dialog` (fits at 375 px) with the HTML in a sandboxed `<iframe title="Digest preview" srcDoc
sandbox="">` and a `Text` toggle.
- The digest form registers its dirty state as `digest:<repoId>` in the store (F17) and keeps a draft the
  same way, so the guard and `Discard and leave` cover both forms independently.
- `Send a test`: dialog with an email field (prefilled with the first recipient) for email, or a
  confirmation for Slack → `POST /api/repos/[id]/digest/test {email?}` → 202, rate limit
  `RATE_LIMITS.digestTest` (3 per hour per user and repo: the handler calls `assertRateLimit` with the key
  `digestTest:<userId>:<repoId>` itself, like refresh in 4.5); enqueues a `digest` job with `test: true` (job id
  `insights-<repoGithubId>-digesttest-<nonce>`). The section shows `Last test: sent 1 min ago` / `failed:
<error>` from `GET /api/repos/[id]/digest`.
- Unsubscribe: link `${APP_URL}/digest/unsubscribe?r=<repoId>&e=<base64url email>&t=<token>` where
  `token = base64url(HMAC-SHA256(AUTH_SECRET-derived key, "digest-unsubscribe:" + repoId + ":" + email))`
  (`createSigner` added to the Node-only `@revo/shared/secret-box`, W2-0). Public page
  `app/digest/unsubscribe/page.tsx` (added to `PUBLIC_PAGES` in `proxy.ts`) shows `Stop the weekly digest
for northwind-labs/storefront at m***@northwind-labs.example?` and a `Unsubscribe` button →
  `POST /api/digest/unsubscribe {r, e, t}` (public, rate limited per IP, constant-time verify) removes
  the email from `recipients`. No mutation on GET (mail scanners prefetch links).
- Editing needs maintain+; others see the settings read-only and can still preview.

**Acceptance:** worker test with `DIGEST_TRANSPORT=log` writes one file for the week and none on a second
tick; Slack test posts once to the mock; e2e opens the preview and sees the subject; unsubscribe page
removes the address.

---

## 5. Data model changes (wave 2, one migration)

All in `packages/db/prisma/schema.prisma`, additive (new nullable columns or defaults, new models, new
enums), one migration folder `<UTC stamp>_wave2_repo_insights` (stamp `YYYYMMDDHHMMSS`, later than the
newest existing folder), written **non-interactively** (agents have no TTY, and `migrate dev` stops to
ask on any drift or data-loss warning):

```sh
E2E_DATABASE_URL=$R node packages/db/scripts/migrate-scratch.mjs     # revo_rate at the latest existing migration
mkdir packages/db/prisma/migrations/<stamp>_wave2_repo_insights
DATABASE_URL=$R P --filter @revo/db exec prisma migrate diff \
  --from-config-datasource --to-schema prisma/schema.prisma --script \
  > packages/db/prisma/migrations/<stamp>_wave2_repo_insights/migration.sql
# read the SQL: only CREATE TYPE / CREATE TABLE / ALTER TABLE … ADD COLUMN / CREATE INDEX / ADD CONSTRAINT
E2E_DATABASE_URL=$R node packages/db/scripts/migrate-scratch.mjs     # deploys it to revo_rate
P db:test:prepare                                                    # revo_test
```

(Prisma 7.10: `--from-config-datasource` diffs the live `revo_rate` schema, so no shadow database is
needed.) Every child of `Repo` cascades on
delete (spec 14: uninstall deletes everything). Every new enum gets an `as const` tuple in
`packages/shared/src/constants.ts` and a row in `packages/db/src/enum-parity.ts`.

### 5.1 Enums

```prisma
/// Where a learned rule came from.
enum RuleSource {
  vote            // a Wrong vote in the dashboard
  github_vote     // a 👎 on GitHub by someone with write access in Revo
  github_resolved // a resolved Revo thread on GitHub (always created disabled: a suggestion)
  manual          // written by hand on the repo page
}
enum CheckMode { off warning error }
enum CheckStatus { pass fail not_applicable }
enum ScanKind { code dependencies }
enum ScanStatus { queued running done failed }
enum DigestChannel { email slack }
enum DigestKind { weekly test }
enum DeliveryStatus { sent failed }
```

Shared tuples: `RULE_SOURCES` (+ `RULE_SOURCE_LABELS`), `CHECK_MODES` (+ `CHECK_MODE_LABELS`: Off, Warning,
Error), `CHECK_STATUSES` (+ labels: Passed, Failed, Not applicable), `SCAN_KINDS`, `SCAN_STATUSES`,
`DIGEST_CHANNELS`, `DIGEST_KINDS`, `DELIVERY_STATUSES`; limits `MAX_REPO_CHECKS = 10`,
`MAX_PROMPT_RULES = 30`, `RULE_TEXT_MAX = 300`, `CHECK_NAME_MAX = 50`, `CHECK_INSTRUCTIONS_MAX = 2000`,
`CHECK_REASON_MAX = 400`, `DIGEST_MAX_RECIPIENTS = 10`, `MIN_SNAPSHOT_POINTS = 14` (need =
`min(14, RANGE_DAYS[range])`), `MIN_PRECISION_VOTES = 10`,
`STALE_PR_DAYS = 7`, `HOTSPOT_WINDOW_DAYS = 90`, `DIGEST_HOUR_UTC = 8`.

### 5.2 Changed models

```prisma
model Repo {
  // … existing fields and relations …
  rules            RepoRule[]
  checks           RepoCheck[]
  checkResults     ReviewCheckResult[]
  snapshots        RepoSnapshot[]
  scans            RepoScan[]
  digest           RepoDigest?
  digestDeliveries DigestDelivery[]
}

model PullRequest {
  // … existing …
  /// Lines added / deleted and files changed, from the pull_request payload or the live PR.
  additions          Int?
  deletions          Int?
  changedFiles       Int?
  /// GitHub's updated_at (payload or live PR). Activity for "stale"; never use the row's updatedAt.
  githubUpdatedAt    DateTime?
  /// Earliest review submitted by a person other than the author or a bot (GET pulls/:n/reviews).
  firstHumanReviewAt DateTime?
  /// Logins of people (not the author, not bots) who submitted a review.
  humanReviewers     String[]  @default([])
  reviewsSyncedAt    DateTime?
  rulesFrom          RepoRule[] @relation("RuleSourcePr")
}

model Review {
  // … existing …
  /// Error-mode custom checks that failed (they fail the Revo check, never the score).
  checksFailed Int @default(0)
  /// Warning-mode custom checks that failed.
  checksWarned Int @default(0)
  checkResults ReviewCheckResult[]
}

model Finding {
  // … existing …
  /// The learned rule that rejected this finding (pass 2 or the rule filter).
  suppressedByRuleId String?
  suppressedByRule   RepoRule?  @relation("RuleSuppressed", fields: [suppressedByRuleId], references: [id], onDelete: SetNull)
  rulesFrom          RepoRule[] @relation("RuleSourceFinding")

  @@index([suppressedByRuleId])
}
```

### 5.3 New models

```prisma
/// A rule Revo learned from a dismissal (or one written by hand). Sent to both review passes.
model RepoRule {
  id                  String     @id @default(cuid())
  repoId              String
  text                String
  /// Matcher used by the deterministic rule filter (null = any).
  category            String?
  pathGlob            String?
  titleKey            String?
  note                String?
  enabled             Boolean    @default(true)
  source              RuleSource
  /// The finding that was voted Wrong or resolved; null after that finding row is replaced.
  sourceFindingId     String?
  /// Copies kept for display when the finding row is gone.
  sourcePullRequestId String?
  sourceTitle         String?
  createdByUserId     String?
  createdByLogin      String?
  /// Reviews that were sent this rule.
  appliedCount        Int        @default(0)
  /// Set only by PATCH /api/repos/[id]/rules/[ruleId]. Null = never edited by a person.
  editedAt            DateTime?
  editedBy            String?
  createdAt           DateTime   @default(now())
  updatedAt           DateTime   @updatedAt

  repo              Repo         @relation(fields: [repoId], references: [id], onDelete: Cascade)
  sourceFinding     Finding?     @relation("RuleSourceFinding", fields: [sourceFindingId], references: [id], onDelete: SetNull)
  sourcePullRequest PullRequest? @relation("RuleSourcePr", fields: [sourcePullRequestId], references: [id], onDelete: SetNull)
  suppressed        Finding[]    @relation("RuleSuppressed")

  @@unique([repoId, sourceFindingId])
  @@index([repoId, enabled])
}

/// A plain-English check evaluated in pass 1 of every review.
model RepoCheck {
  id           String    @id @default(cuid())
  repoId       String
  name         String
  instructions String
  mode         CheckMode @default(warning)
  position     Int       @default(0)
  createdBy    String?
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt

  repo    Repo                @relation(fields: [repoId], references: [id], onDelete: Cascade)
  results ReviewCheckResult[]

  @@index([repoId, position])
}

/// One custom check's result in one review. Name and mode are copied so history survives edits.
model ReviewCheckResult {
  id        String      @id @default(cuid())
  reviewId  String
  repoId    String
  checkId   String?
  name      String
  mode      CheckMode
  status    CheckStatus
  reason    String
  file      String?
  line      Int?
  createdAt DateTime    @default(now())

  review Review     @relation(fields: [reviewId], references: [id], onDelete: Cascade)
  repo   Repo       @relation(fields: [repoId], references: [id], onDelete: Cascade)
  check  RepoCheck? @relation(fields: [checkId], references: [id], onDelete: SetNull)

  @@unique([reviewId, checkId])
  @@index([repoId, createdAt])
}

/// Metrics of one repo for one UTC day (7/30/90-day windows ending that day). data: RepoSnapshotDataSchema.
model RepoSnapshot {
  id        String   @id @default(cuid())
  repoId    String
  day       DateTime @db.Date
  version   Int      @default(1)
  data      Json
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  repo Repo @relation(fields: [repoId], references: [id], onDelete: Cascade)

  @@unique([repoId, day])
}

/// Latest clone-based scan of a repo per kind. data keeps the last good result when a scan fails.
model RepoScan {
  id            String     @id @default(cuid())
  repoId        String
  kind          ScanKind
  status        ScanStatus @default(queued)
  /// 'schedule' or 'manual'.
  trigger       String     @default("schedule")
  headSha       String?
  defaultBranch String?
  /// CodeScanDataSchema (code) or DependencyScanDataSchema (dependencies).
  data          Json?
  /// When `data` was produced.
  dataAt        DateTime?
  error         String?
  startedAt     DateTime?
  finishedAt    DateTime?
  createdAt     DateTime   @default(now())
  updatedAt     DateTime   @updatedAt

  repo Repo @relation(fields: [repoId], references: [id], onDelete: Cascade)

  @@unique([repoId, kind])
}

/// Weekly digest settings of a repo.
model RepoDigest {
  repoId           String        @id
  enabled          Boolean       @default(false)
  channel          DigestChannel @default(email)
  recipients       String[]      @default([])
  /// Slack incoming-webhook URL, AES-256-GCM encrypted (@revo/shared/secret-box).
  slackWebhookEnc  String?
  /// Last 4 characters of that URL, for display only.
  slackWebhookHint String?
  /// ISO weekday, 1 = Monday.
  weekday          Int           @default(1)
  lastSentAt       DateTime?
  lastError        String?
  updatedBy        String?
  createdAt        DateTime      @default(now())
  updatedAt        DateTime      @updatedAt

  repo Repo @relation(fields: [repoId], references: [id], onDelete: Cascade)
}

/// One digest send attempt (weekly or test). Weekly sends are unique per ISO week by job id.
model DigestDelivery {
  id        String         @id @default(cuid())
  repoId    String
  kind      DigestKind
  /// ISO week, e.g. 2026-W50.
  week      String
  channel   DigestChannel
  status    DeliveryStatus
  error     String?
  createdAt DateTime       @default(now())

  repo Repo @relation(fields: [repoId], references: [id], onDelete: Cascade)

  @@index([repoId, kind, week])
}
```

### 5.4 Zod schemas (`packages/shared/src/schemas/insights.ts`, W2-0)

`RepoSnapshotDataSchema` (4.5), `CodeScanDataSchema` (`{ version: 1, headSha, defaultBranch, since,
commits, truncated, thresholds: { commits, complexity }, files: HotspotFile[] ≤ 200, folders:
OwnershipFolder[] (depths 1–3), people: { key, login | null, name }[] }`), `DependencyScanDataSchema`
(4.8), `RepoRuleBodySchema` (`{ text 1..300 trimmed, pathGlob? (globError), category? (CategorySchema),
enabled? }`) and `RepoRulePatchSchema` (partial), `RepoCheckBodySchema` (`{ name 1..50, instructions
1..2000, mode }`) and patch + `RepoCheckMoveSchema` (`{ direction: 'up' | 'down' }`),
`DigestSettingsBodySchema` (`{ enabled, channel, recipients: email[] ≤ 10, weekday 1..7,
slackWebhookUrl?: url | null }` with a refine: slack channel needs a saved or given URL; email channel
needs ≥ 1 recipient when enabled), `DigestTestBodySchema` (`{ email?: email }`),
`UnsubscribeBodySchema` (`{ r, e, t }`), `RangeQuerySchema` (`{ range: enum INSIGHT_RANGES default '30d' }`).

---

## 6. API routes and DTOs

All routes use `route()`, scope by `access.repoIds()` (`assertRepo` → 404 for other repos). Writes need
`canEditRepoSettings` (maintain+) → 403 unless stated. DTO page aggregates in `apps/web/src/types/`;
entity DTOs (`RepoRuleDto`, `RepoCheckDto`, `ReviewCheckResultDto`) in `packages/shared/src/dto.ts`.

### 6.1 Wave 1

| Method + path                       | Query / body                    | Returns                                                                      | Owner       |
| ----------------------------------- | ------------------------------- | ---------------------------------------------------------------------------- | ----------- |
| `GET /api/overview`                 | `range` (`OverviewQuerySchema`) | `OverviewDto` (F4)                                                           | W1-B        |
| `GET /api/trends`                   | `range`, `repo`                 | `TrendsDto` + `scoreByRepoReviews`, `topFiles[].repoId`, `totals.reviewRuns` | W1-B        |
| `GET /api/repos/[id]`               | —                               | `RepoPageDto` (N1)                                                           | W1-A        |
| `GET /api/status`                   | —                               | `AppStatusDto` (F15)                                                         | W1-E        |
| `GET /api/prs`, `GET /api/prs/[id]` | unchanged                       | `latestReview.stale`, `ReviewDto.updatedAt/stale`                            | W1-0 / W1-C |

### 6.2 Wave 2

| Method + path                                 | Query / body                                                  | Returns                                                                                                                                                | Owner |
| --------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| `GET /api/repos/[id]/summary`                 | `range`                                                       | `RepoSummaryDto`                                                                                                                                       | W2-A  |
| `GET /api/repos/[id]/impact`                  | `range`                                                       | `RepoImpactDto`                                                                                                                                        | W2-A  |
| `GET /api/repos/[id]/findings`                | `range`, `kind=fixed\|dismissed\|open`, `cursor`, `take ≤ 20` | `Paginated<ImpactFindingDto>`                                                                                                                          | W2-A  |
| `GET /api/repos/[id]/flow`                    | `range`                                                       | `RepoFlowDto`                                                                                                                                          | W2-A  |
| `GET /api/repos/[id]/snapshots`               | `range`                                                       | `RepoSnapshotsDto`                                                                                                                                     | W2-A  |
| `GET /api/repos/[id]/health`                  | `depth` (1–3, default 2)                                      | `CodeHealthDto`                                                                                                                                        | W2-G  |
| `POST /api/repos/[id]/refresh`                | —                                                             | 202 `{ queued: { kind: 'snapshot' \| 'scan'; jobId: string }[] }`; 429 (per user and repo)                                                             | W2-G  |
| `GET /api/repos/[id]/rules`                   | —                                                             | `{ items: RepoRuleDto[]; canEdit }`                                                                                                                    | W2-F  |
| `POST /api/repos/[id]/rules`                  | `RepoRuleBodySchema`                                          | `RepoRuleDto` (201)                                                                                                                                    | W2-F  |
| `PATCH /api/repos/[id]/rules/[ruleId]`        | `RepoRulePatchSchema`                                         | `RepoRuleDto`                                                                                                                                          | W2-F  |
| `DELETE /api/repos/[id]/rules/[ruleId]`       | —                                                             | 204. Allowed for maintain+, or for the user who created it within 24 h (Undo)                                                                          | W2-F  |
| `GET /api/repos/[id]/checks`                  | —                                                             | `{ items: RepoCheckDto[]; canEdit; max: 10 }`                                                                                                          | W2-F  |
| `POST /api/repos/[id]/checks`                 | `RepoCheckBodySchema`                                         | `RepoCheckDto` (201); 422 over 10                                                                                                                      | W2-F  |
| `PATCH /api/repos/[id]/checks/[checkId]`      | patch or move                                                 | `RepoCheckDto`                                                                                                                                         | W2-F  |
| `DELETE /api/repos/[id]/checks/[checkId]`     | —                                                             | 204                                                                                                                                                    | W2-F  |
| `PUT /api/findings/[id]/feedback`             | unchanged                                                     | `FindingFeedbackDto & { rule: RepoRuleDto \| null; ruleSkippedReason: 'permission' \| null }`                                                          | W2-F  |
| `GET /api/reviews/[id]`                       | —                                                             | `ReviewDetailDto` + `checks: ReviewCheckResultDto[]`, `hiddenByRules: { count; rules: { id; text; count }[] }`, rejected `FindingDto.suppressedByRule` | W2-F  |
| `GET /api/repos/[id]/digest`                  | —                                                             | `DigestSettingsDto`                                                                                                                                    | W2-G  |
| `PUT /api/repos/[id]/digest`                  | `DigestSettingsBodySchema`                                    | `DigestSettingsDto`                                                                                                                                    | W2-G  |
| `DELETE /api/repos/[id]/digest/slack-webhook` | —                                                             | `DigestSettingsDto`                                                                                                                                    | W2-G  |
| `GET /api/repos/[id]/digest/preview`          | —                                                             | `{ subject; html; text }` (read access is enough)                                                                                                      | W2-G  |
| `POST /api/repos/[id]/digest/test`            | `DigestTestBodySchema`                                        | 202; 429 (`digestTest`)                                                                                                                                | W2-G  |
| `POST /api/digest/unsubscribe`                | `UnsubscribeBodySchema` (public)                              | 204; 400 bad token                                                                                                                                     | W2-G  |

### 6.3 Metrics core signatures (`@revo/db/insights`, W2-0)

```ts
type Db = Pick<PrismaClient, '$queryRaw' | 'pullRequest' | 'review' | 'finding' | 'repoScan' | 'repoRule' | 'repoSnapshot'>;
impact(db, repoId, w: ResolvedWindow): Promise<ImpactNumbers>            // {found, fixed, dismissed, open, fixRate, mergedPrs, costMergedUsd, costPerMergedPrUsd}
impactFindings(db, repoId, w, kind, { cursor?, take }): Promise<{ items: ImpactFindingRow[]; nextCursor: string | null }>
reviewNumbers(db, repoId, w): Promise<{ avgScore, reviewRuns, prsReviewed, costUsd, costPerPrUsd }>
precision(db, repoIds: string[], w): Promise<{ useful, wrong, rate }>
flow(db, repoId, w, now): Promise<FlowNumbers>                            // medians, p90s, n, sizes, perBucket, waiting
stalePrs(db, repoId, now, take): Promise<StalePrRow[]>                     // githubUpdatedAt / lastReviewedAt, never updatedAt
reviewBalance(db, repoId, w): Promise<{ login: string; given: number; received: number }[]>   // called with resolveWindow('30d', now)
attention(db, repoId, w, now): Promise<{ stale: number; vulnerable: number | null; topHotspot: HotspotFile | null; noisyRules: number; failedChecks: number /* in w */ }>
ruleStats(db, repoId, now): Promise<Map<ruleId, { suppressed: number; suppressed30d: number }>>
computeRepoSnapshot(db, repoId, day: Date): Promise<RepoSnapshotData>    // byRange: 3 windows ending endOfUtcDay(day)
digestData(db, repoId, now, appUrl): Promise<DigestData>                  // 7 complete days ending yesterday
endOfUtcDay(d: Date): Date                                                // 23:59:59.999 UTC
```

### 6.4 Page DTOs (wave 2, `apps/web/src/types/repo-insights.ts` unless noted)

```ts
/** points: byRange[range] values of the snapshots in the window (sparkline); delta: live, D1 previous window. */
type Trend = {
  points: { day: string; value: number | null }[];
  previous: number | null;
  delta: number | null;
  collecting: { have: number; need: number } | null;
};
type RepoSummaryDto = {
  range;
  window;
  impact: ImpactNumbers;
  tiles: {
    avgScore: { value: number | null; trend: Trend };
    precision: { useful; wrong; rate; trend: Trend };
    costPerMergedPr: { value; n; trend: Trend };
    prsReviewed: { value; trend: Trend };
  };
  attention: {
    stale;
    vulnerable;
    topHotspot: { path; commits; complexity } | null;
    noisyRules;
    failedChecks;
  };
  snapshotAsOf: string | null;
};
type RepoImpactDto = {
  range;
  window;
  impact: ImpactNumbers;
  precisionSeries: { day; rate: number | null; votes: number }[];
  ruleEvents: { day: string; count: number }[];
};
type ImpactFindingDto = {
  id;
  severity;
  category;
  title;
  file;
  lineStart;
  lineEnd;
  pr: { id; number; title };
  reviewId;
  resolvedSha: string | null;
  resolvedAt: string | null;
  foundAt: string;
};
type RepoFlowDto = {
  range;
  window;
  firstReview: { medianH; p90H; n; waiting };
  merge: { medianH; p90H; n };
  sizes: { bucket: 'XS' | 'S' | 'M' | 'L' | 'XL'; label: string; prs: number }[];
  unknownSize: number;
  perBucket: { date; opened; merged }[];
  stale: StalePrDto[];
};
type RepoSnapshotsDto = {
  range;
  need: number;
  points: ({ day: string } & WindowValues &
    Pick<RepoSnapshotData, 'stale' | 'rules' | 'deps' | 'hotspots'>)[];
};
// apps/web/src/types/code-health.ts (W2-G)
type CodeHealthDto = {
  canEdit;
  code: ScanStateDto<{
    hotspots: (HotspotFile & { findings: { count; prs: { id; number; title }[] } })[];
    thresholds;
    commits;
    truncated;
    since;
    folders: OwnershipFolder[];
  }>;
  dependencies: ScanStateDto<DependencyScanData>;
  /** Fixed 30-day window (Code health is not windowed). */
  reviewBalance: { login: string; given: number; received: number }[];
};
type ScanStateDto<T> = {
  status: ScanStatus | 'never';
  trigger;
  headSha;
  defaultBranch;
  startedAt;
  finishedAt;
  dataAt;
  error: string | null;
  data: T | null;
};
// apps/web/src/types/digest.ts (W2-G)
type DigestSettingsDto = {
  enabled;
  channel;
  recipients: string[];
  weekday;
  hourUtc: 8;
  slack: { saved: boolean; hint: string | null };
  lastSentAt;
  lastError;
  lastTest: { status: 'sent' | 'failed'; at: string; error: string | null } | null;
  canEdit;
};
// packages/shared/src/dto.ts (W2-0)
type RepoRuleDto = {
  id;
  repoId;
  text;
  category: Category | null;
  pathGlob;
  enabled;
  source: RuleSource;
  note;
  sourceFinding: {
    id: string | null;
    title: string | null;
    pullRequestId: string | null;
    prNumber: number | null;
  };
  createdByLogin;
  createdAt;
  updatedAt;
  editedAt: string | null;
  editedBy: string | null;
  suggested: boolean /* github_resolved && !enabled && !editedAt */;
  appliedCount;
  suppressedCount;
  suppressed30d;
  noisy: boolean;
};
type RepoCheckDto = {
  id;
  repoId;
  name;
  instructions;
  mode: CheckMode;
  position;
  failedRecent: { failed: number; of: number };
  updatedAt;
};
type ReviewCheckResultDto = {
  id;
  checkId: string | null;
  name;
  mode;
  status: CheckStatus;
  reason;
  file: string | null;
  line: number | null;
};
```

### 6.5 Query keys and rate limits (shared files, edited by W1-0 and W2-0 only)

- `qk.repos.detail(id)`, `qk.status()`, and `qk.overview(range?: InsightRange)` → `['overview', range]`
  (additive: no argument still returns `['overview']`, the prefix every invalidation uses) (W1-0);
  `qk.trends` keeps its current shape; `qk.repoInsights.{summary(id, range), impact(id, range),
findings(id, range, kind), flow(id, range), snapshots(id, range), health(id, depth)}`,
  `qk.rules(id)`, `qk.checks(id)`, `qk.digest(id)`, `qk.digestPreview(id)` (W2-0). Mutations invalidate:
  a feedback vote → `reviews.detail`, `overview`, `['trends']`, `rules(repoId)`, `['repoInsights', repoId]`;
  a rule or check change → its list + `['repoInsights', repoId]`.
- `RATE_LIMITS.repoRefresh` (3 / hour), `digestTest` (3 / hour), `digestUnsubscribe` (20 / min per IP)
  (W2-0). `repoRefresh` and `digestTest` are **per user and repo**: their handlers call `assertRateLimit`
  with `<name>:<userId>:<repoId>` themselves and do not use the `route()` `rateLimit` option (which keys
  `<name>:<userId>`). `digestUnsubscribe` uses the option (public route → keyed by IP). Every 429 carries
  `details.retryAfterSec` from `rateLimited()`; UIs show `N min` = `ceil(retryAfterSec / 60)`.

### 6.6 Job contract (`packages/shared/src/jobs.ts`, additive, W2-0)

```ts
export const INSIGHTS_QUEUE = 'insights';
export const InsightsJobPayloadSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('daily-tick') }),
  z.object({ kind: z.literal('digest-tick') }),
  z.object({
    kind: z.literal('snapshot'),
    repoId: z.string(),
    repoGithubId: z.number(),
    day: z.string() /* YYYY-MM-DD */,
  }),
  z.object({
    kind: z.literal('scan'),
    repoId: z.string(),
    repoGithubId: z.number(),
    installationGithubId: z.number(),
    repoFullName: z.string(),
    trigger: z.enum(['schedule', 'manual']),
  }),
  z.object({
    kind: z.literal('flow-sync'),
    repoId: z.string(),
    repoGithubId: z.number(),
    installationGithubId: z.number(),
    repoFullName: z.string(),
  }),
  z.object({
    kind: z.literal('digest'),
    repoId: z.string(),
    repoGithubId: z.number(),
    week: z.string(),
    test: z.object({ email: z.string().email().optional(), requestedByUserId: z.string() }).optional(),
  }),
]);
export const insightsJobIdPrefix = (repoGithubId: number) => `insights-${repoGithubId}-`;
/** Repo jobs only. Ticks come from upsertJobScheduler, which assigns its own ids. */
export function insightsJobId(
  p: Exclude<InsightsJobPayload, { kind: 'daily-tick' | 'digest-tick' }>,
  nonce?: string,
): string;
// snapshot: `insights-<repo>-snapshot-<YYYYMMDD>`, manual adds `-manual-<nonce>`; scan: `insights-<repo>-scan-<YYYYMMDD>` / `-manual-<nonce>`;
// flow: `insights-<repo>-flow-<YYYYMMDD>`; digest: `insights-<repo>-digest-<week>`; test: `insights-<repo>-digesttest-<nonce>`
export const INSIGHTS_SCHEDULERS = { daily: 'insights-daily', digest: 'insights-digest' } as const;
export const INSIGHTS_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 30_000 },
  removeOnComplete: { age: 7 * 86_400, count: 1000 },
  removeOnFail: { age: 30 * 86_400 },
};
```

No `:` in ids. Web producer (W2-0, `apps/web/src/server/queue/insights-queue.ts`), pinned so W2-G can
call it from the start:

```ts
export function insightsQueue(): Queue; // INSIGHTS_QUEUE, prefix REVO_QUEUE_PREFIX ?? 'revo', shared connection
export function enqueueInsights(payload: InsightsJobPayload, nonce?: string): Promise<{ jobId: string }>; // insightsJobId + INSIGHTS_JOB_OPTIONS
export function purgeInsightsJobs(repoGithubIds: number[]): Promise<void>; // removes waiting/delayed jobs with insightsJobIdPrefix
```

Uninstall and repo removal call `purgeInsightsJobs` (W2-0 adds the call to `forgetRepos`). Anything that
upserts the schedulers under a throwaway prefix (worker tests, W2-B's manual run, e2e) removes both with
`queue.removeJobScheduler(INSIGHTS_SCHEDULERS.daily | .digest)` on teardown, so nothing is left in Redis db 7.

### 6.7 Environment (W2-0 adds to `apps/worker/src/env.ts`, `.env.example`, both compose files, `deploy/ec2/.env.example`)

`INSIGHTS_CONCURRENCY` (1–4, default 1), `SCAN_MAX_REPO_MB` (300), `SCAN_TIMEOUT_MS` (120000),
`SCAN_FIXTURE_DIR` (test only, honoured like the URL overrides; 4.3),
`OSV_API_URL`, `NPM_REGISTRY_URL`, `PYPI_URL` (overrides honoured like `githubApiUrl()`),
`DIGEST_TRANSPORT` (`smtp|log`, default `log` without `SMTP_URL`), `SMTP_URL`, `DIGEST_FROM`,
`DIGEST_LOG_DIR` (default `$TMPDIR/revo-digests`). Worker dependencies (prod): `nodemailer`, `yaml`;
dev: `@types/nodemailer`. The worker network in compose is already not internal (outbound HTTPS works).

---

## 7. Seed changes

Seed file: `packages/db/prisma/seed/index.ts` + new `packages/db/prisma/seed/insights.ts` and
`templates.ts` additions. Rules:

- **Never against `revo_dev`** (guard from W1-0). Run against `revo_rate`.
- Keep the existing PRNG stream untouched: all new data is generated **after the PR loop** with its own
  `mulberry32(20261210)`, so the 42 PRs, their states, blockers and feedback stay identical (the e2e counts
  `of 42`, 10 latest reviews, storefront/api links).
- Dates relative to the same `now`.

Wave 1: only the guard. (The running review on the newest storefront PR becomes `Stalled` 30 minutes
after seeding, which is how revo_rate shows the stalled state in screenshots; W1-C's e2e sets
`Review.updatedAt` itself in both directions and restores it.)

Wave 2 (W2-0) populates everything new:

| Data                 | What the seed writes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR sizes             | `additions`/`deletions`/`changedFiles` for all 42 PRs: about 6 XS, 12 S, 14 M, 7 L, 3 XL; bot bumps are XS.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| First reviews        | `firstHumanReviewAt` for ~80% of non-draft PRs (0.5–30 h after opening, skewed short), `humanReviewers` from `DEMO_AUTHORS` minus the author, `reviewsSyncedAt = now`.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Activity / stale PRs | `githubUpdatedAt` for every PR = the latest of `openedAt`, `lastReviewedAt`, `mergedAt`, `closedAt`. **No PR state changes** (the 42 PRs, their states and `dashboard.spec.ts` counts stay as they are): the stale PRs are the seed's naturally old open non-draft PRs, today storefront #234 and mobile #170 (deterministic PRNG). W2-0 lists them in its hand-off from `stalePrs()` on revo_rate; W2-A's e2e asserts storefront's list contains #234.                                                                                                                                                                          |
| Fixes and dismissals | For PRs with ≥ 2 done reviews, per problem (`findingKey`): an earlier-review finding gets `resolution = 'fixed'` (`resolvedAt` = next review's `createdAt`, `resolvedSha` = next review's `headSha`) **only when its template is absent from the next review** (the seed already carries ≈ 40% of templates into the next review as new rows; a carried one is the same problem, still open); ≈ 10% of the absent ones get `'dismissed'` instead. Latest-review findings stay open. Storefront 30d should read roughly `40 raised · 22 fixed · 6 dismissed · 12 open`; W2-0 prints the actual equation per repo in its hand-off. |
| Rules                | storefront: 2 from Wrong votes (source `vote`, Maya, notes from `USEFUL_NOTES`-style text), 1 `github_resolved` **disabled suggestion** (resolved by jonas-weber, not the PR author), 1 manual `Do not report "parseInt without a radix" (Bug) in src/**.` (suppresses 3 rejected rows via `suppressedByRuleId`), 1 disabled manual rule, 1 vote rule with `editedAt` set; api: 1 manual; mobile: none (empty state). Realistic `appliedCount`. One storefront rule hides ≥ 5 findings in 30 days (noisy flag).                                                                                                                  |
| Custom checks        | storefront: `No console.log in src` (error, instructions with backticked `console.log`), `Prices in cents` (warning); api: `Validate input with Zod` (error), `No TODO comments` (off); mobile: none.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Check results        | `ReviewCheckResult` rows for every done review of storefront and api in the last 14 days: mostly pass; 2 error-mode fails (one on a review whose score passes, to show "score passes, check fails"), 3 warnings, a few not applicable; `Review.checksFailed/Warned` set to match.                                                                                                                                                                                                                                                                                                                                                |
| Hotspots + ownership | `RepoScan(code)` for storefront and api built from a deterministic file list in `templates.ts` (≈ 40 paths per repo, including every file used by `FINDINGS`), commits/complexity/quadrants, folders at depths 1–3 with at least two `Known by 1 person` folders; owners use `DEMO_AUTHORS` logins plus one unmapped `Sam Ortiz <sam@contractor.example>`. mobile: no scan (shows "not scanned yet").                                                                                                                                                                                                                            |
| Dependencies         | `RepoScan(dependencies)` storefront: 46 direct deps, 2 vulnerable (`lodash 4.17.20` HIGH fixed 4.17.21, `jsonwebtoken 8.5.1` CRITICAL fixed 9.0.0), 9 outdated (3 major), `checkedAt` 3 h ago; api: 31 deps, 0 vulnerable (clean state), 3 outdated, one `errors[]` entry.                                                                                                                                                                                                                                                                                                                                                       |
| Snapshots            | For each repo, `computeRepoSnapshot` for every day from today − 21 to yesterday (storefront and api: 21 points, enough for every range's `need`; mobile: only the last 5 days → "Collecting data, 5 of 14 days" at 30d, "5 of 7 days" at 7d). Computed from the seeded rows, so they match the live numbers. Seeded history starts ~30 days ago, so count sparklines (PRs reviewed) at 30d/90d still rise over the first points; deltas are live (D1) and unaffected.                                                                                                                                                            |
| Digest               | storefront: enabled, email, `['maya@northwind-labs.example']`, Monday, one `DigestDelivery` sent last Monday. api: enabled, Slack, webhook `http://localhost:4830/slack/hooks/T000/B000/demo` encrypted with the secret box when `TOKEN_ENCRYPTION_KEY` or `AUTH_SECRET` is set (else skipped with a log line). mobile: disabled.                                                                                                                                                                                                                                                                                                |

`wipe()` needs no change (all new tables cascade from `Installation`). After reseeding `revo_rate`, W2-0
runs `e2e/dashboard.spec.ts` once (inside the web lock, phase rules aside: W2-0 runs alone) to prove the
existing counts still hold.

---

## 8. Tests

### 8.1 Unit (Vitest, offline)

- `packages/shared/test/`: `windows`, `verdict`, `format`, `rules` (`ruleFromFinding`, `normaliseTitle`,
  `ruleMatches`), `digest` (render: subject, escaping, no code, unsubscribe link), `insights-schemas`,
  `jobs` (`insightsJobId` has no `:`, deterministic per week), `secret-box` (`createSigner`).
- `apps/web/src/components/revo/charts/ticks.test.ts`; `lib/format.test.ts` (re-export unchanged);
  `server/modules/trends/trends.shape.test.ts` (counts per repo).
- `packages/review/test/`: rules block rendering (omitted when empty), `applyLearnedRules`, pass 2
  `suppressedByRule` parsing (unknown id dropped, missing accepted), `parseFindReport` (unknown/duplicate
  ids, missing id → not_applicable, reason cut), strict tool schema still has no length keywords, fake
  engine checks (forbidden literal fails at file:line, required literal, no literal → not applicable),
  `contextBudgetTokens` with `extraSystem`, `reconcileWithPrior` drops a carried finding a new rule
  matches, existing `checkout.patch` expectations unchanged without rules/checks.
- `packages/github/test/`: summary custom-checks section (at each fit level), rejected note prefix kept,
  `resultCheck` with failed checks → failure + title suffix, warning only → success.
- `apps/worker/test/scan/`: `history` parsing (including a shallow fixture: the `.git/shallow` boundary
  commit contributes no commit, lines or author), `complexity` (indent unit detection, branching tokens),
  `hotspots` quadrants, `ownership` (noreply mapping, bots excluded, knownBy), lockfile parsers
  (package-lock v1/v3, pnpm-lock, yarn v1 and berry, requirements.txt), semver outdated.

### 8.2 Integration (revo_test, own rows, cleaned up)

- `packages/db/test/insights.test.ts`: impact equation (4.1 cases), flow medians/P90, stale (4.2 case:
  fresh `updatedAt`, old `githubUpdatedAt`), snapshot `byRange[r]` = live numbers for each range, windows at
  a fixed `now`.
- `apps/web/src/server/modules/status/status.integration.test.ts` (W1-E): the five banner cases of F15.
- `packages/db/test/cascade.test.ts`: uninstall deletes all new tables' rows.
- `apps/web/src/server/modules/dashboard.integration.test.ts` (W1-B): overview v2 numbers, trends counts,
  "PRs reviewed" equal on both for one window.
- `apps/web/src/server/modules/pull-requests/pull-requests.integration.test.ts` (W1-C): `stale` on list and
  detail.
- `apps/web/src/server/modules/repo-insights/repo-insights.integration.test.ts` (W2-A): summary, impact,
  flow, snapshots (last point = live value at end of yesterday, per range), 404 for another user's repo,
  and `/trends?repo=X&range=30d` totals (`trendsService`, imported) equal the repo Summary at 30d (PRs
  reviewed, review runs, average score).
- `apps/web/src/server/modules/rules/rules.api.test.ts` (W2-F, route handlers like
  `accounts.api.test.ts`): Wrong vote by writer creates a rule, by reader does not, Undo, un-voting deletes
  an unedited vote rule and keeps one with `editedAt` (even after an `appliedCount` increment), PATCH sets
  `editedAt`/`editedBy`, edit needs maintain (403), checks CRUD with the 10 limit (422), review detail
  `hiddenByRules`.
- `apps/web/src/server/modules/digest/digest.api.test.ts` (W2-G): settings round trip (Slack URL never in
  the DTO), preview, test 202 + rate limit 429, unsubscribe token.
- `apps/worker/test/` (W2-B, W2-C, W2-DE; real Redis db 7 with a random prefix, in-process mock):
  `insights.test.ts` (daily tick fans out, snapshot upsert idempotent, scheduler upsert idempotent),
  `digest.test.ts` (log transport writes once per week, Slack mock receives once, failure records
  `DigestDelivery failed`, window = 7 complete days ending yesterday), `scan.test.ts` (git fixture,
  cleanup removes the temp dir even on timeout, token not in argv: the spawn spy sees no `ghs_`,
  `SCAN_FIXTURE_DIR` path), `reviewers.test.ts`, `tracking.test.ts` additions (the four resolved-thread
  cases of 4.6), `review-job.test.ts` additions
  (rules sent to the engine, suppressed finding stored with rule id, check results stored, error-mode
  fail → check failure while `passed` stays true).
- `apps/web/src/server/modules/github/webhook.test.ts` (W2-DE): sizes stored from the payload.

### 8.3 End to end (Playwright on `revo_rate`)

One spec file per package (names in section 9). Run in phase 2 only (section 0) with:

```sh
until mkdir /tmp/revo-web.lock 2>/dev/null; do sleep 30; done    # see section 0 for the stale-lock rule
echo "<package> <port> $(date -u +%FT%TZ)" > /tmp/revo-web.lock/owner
DATABASE_URL=postgresql://user@localhost:5433/revo_rate npx -y pnpm@10.34.9 --filter @revo/web build
E2E_DATABASE_URL=postgresql://user@localhost:5433/revo_rate PLAYWRIGHT_BASE_URL=http://localhost:<port> \
  npx -y pnpm@10.34.9 --filter @revo/web test:e2e e2e/<your>.spec.ts
# stop the next server (and the mock if you started it), then:
rm -rf /tmp/revo-web.lock
```

Specs restore every change they make in `revo_rate` (votes, settings, rules, checks, digest), and remove
every insights job they queue (the refresh e2e removes the `jobId`s the 202 returned with
`Queue.remove`, under the `revo-e2e` prefix, in `afterAll`). The Z
packages run the whole suite including `dashboard.spec.ts`, `fixes.spec.ts`, `pipeline.spec.ts` (with
`REVO_QUEUE_PREFIX=revo-e2e`) and `auth.spec.ts`.

### 8.4 Screenshots

`apps/web/scripts/screens.mjs` (W1-0): `node apps/web/scripts/screens.mjs --base http://localhost:<port>
--out <scratch dir> --pages /overview,/prs,…` signs in through the mock (`Sign in with GitHub`), then for
each page × viewport (**1440×900, 1280×800, 768×1024, 390×844**; plus the 375×740 overflow check from
AGENTS.md) × colour scheme (light, dark) saves a full-page PNG and prints console errors and any
`scrollWidth > innerWidth`. Output goes to the package's scratch folder, never into the repo. Every
package screenshots the pages it changed and looks at them before handing off; the Z packages shoot the
whole matrix:

- Wave 1: `/overview` (7d, 30d), `/prs`, `/prs?blockers=yes`, PR #234, the stalled PR, a draft PR, an older
  review (`?review=`), `/repos`, `/repos/<storefront>` (Summary, Settings), `/trends?range=7d`, ⌘K open,
  a 404, the blocked banner.
- Wave 2: every repo tab for storefront, mobile (empty states) and api (Slack digest, clean deps), PR
  detail with checks and hidden-by-rules, digest preview dialog, unsubscribe page.

---

## 9. Work packages

Conventions for every package:

- `W` = web path prefix `apps/web/src/`. "Owns" = the only package in its wave allowed to create or edit
  those paths. Globs include new files. Anything not listed is read-only for you.
- The first package of a wave (`W1-0`, `W2-0`) runs **alone**; the parallel packages start when it hands
  off. The last package (`W1-Z`, `W2-Z`) runs alone after all parallel packages hand off. Ownership of a
  file passes from the 0 package to the parallel package that lists it.
- Hand-off report: files changed, shared-file log lines for AGENTS.md, e2e selectors you broke in specs you
  do not own (with the new selector), screenshots taken (paths), anything not done and why.
- Shorthand: `P = npx -y pnpm@10.34.9`, `R = postgresql://user@localhost:5433/revo_rate`. Browser steps
  run inside the web lock (section 0) on the package's port. `P --filter X typecheck lint test` is shorthand for running the three scripts one after another (`P --filter X typecheck && P --filter X lint && P --filter X test`).

### Wave 1 — navigation and fixes

#### W1-0 · Foundations (alone, first)

- **Goal:** every shared contract wave 1 needs, so the parallel packages never edit shared files.
- **Covers:** D1–D5 (shared definitions), F1 (primitive), F3 (`ScoreBars`), F7 (verdict + component
  props + `CheckMark`), F8 (breakpoint, table fade/region), F9 (DTO `updatedAt`/`stale`,
  `ReviewStatusChip stale`), F18, F20 and F21 (utilities + shared components), F23 (`CodeSnippet` fade,
  `--glass`, `--input`), N2 (`Breadcrumb`), F10 (`main tabIndex={-1}` focus target), F15 (`AppShell` `banner` prop), F17 + N2 (ui store fields: `dirtyForms`, `setFormDirty`, `hasUnsavedChanges`, `formDrafts`, `setFormDraft`, `pendingNavigation`, `setPendingNavigation`, `lastPrListSearch`, `setLastPrListSearch`), `qk.overview(range?)`, `ChartLegend` `href` (N5), `PageHeaderSkeleton` (F23), e2e and seed safety (section 0: playwright config, seed allowlist, `migrate-scratch.mjs`), screenshot script.
- **Owns:**
  - `packages/shared/src/{windows,metric-labels,verdict,format}.ts`, `packages/shared/src/index.ts`,
    `packages/shared/src/dto.ts`, `packages/shared/test/{windows,verdict,format}.test.ts`
  - `W/server/presenters/{review,pull-request}.presenter.ts` (only `updatedAt`/`stale`)
  - `W/lib/format.ts`, `W/lib/query-keys.ts`, `W/store/ui.store.ts`, `W/app/globals.css`
  - `W/components/revo/**` (incl. new `charts/**`), `W/components/ui/{switch,toggle-group,button,table,input-group}.tsx`,
    `W/components/layout/{breadcrumb.tsx,page-header.tsx,app-shell.tsx}`, `W/components/dashboard/chart-legend.tsx`
    (`href` only), `W/components/dev-kit/**`
  - `apps/web/playwright.config.ts`, `apps/web/e2e/pipeline.spec.ts` (line ~246 only), `apps/web/scripts/screens.mjs`
  - `packages/db/prisma/seed/index.ts` (guard call only), `packages/db/src/seed-guard.ts`,
    `packages/db/scripts/migrate-scratch.mjs`, `packages/db/test/seed-guard.test.ts`, `AGENTS.md`
- **Depends on:** nothing. Runs the section 0 pre-flight first (no `pnpm dev` running).
- **Verify:**
  ```sh
  P --filter @revo/shared test && P --filter @revo/shared typecheck
  P --filter @revo/web typecheck && P --filter @revo/web lint && P --filter @revo/web test
  P --filter @revo/db typecheck
  P --filter @revo/db test   # includes test/seed-guard.test.ts (pure function + list equality, no database)
  E2E_DATABASE_URL=$R node packages/db/scripts/migrate-scratch.mjs   # prints "revo_rate", no pending migration
  E2E_DATABASE_URL=postgresql://user@localhost:5433/revo_dev node packages/db/scripts/migrate-scratch.mjs; test $? -ne 0   # refused before any prisma call
  # web lock, port 3831: build with DATABASE_URL=$R, open /dev/kit (REVO_ENABLE_DEV_KIT=1) and screenshot the new chart primitives at 1440/390 light+dark
  ```
  **Never test the guard by running the seed against `revo_dev`.** The guard is a pure function tested
  with URL strings only.

#### W1-A · Navigation and repo page shell (port 3841)

- **Goal:** N1–N5 and the palette fixes.
- **Covers:** N1, N2 (switcher; PR breadcrumb is W1-C), N3, N4, N5 (palette rows), F10, F13 and F14 for
  `/repos/[id]`.
- **Owns:** `W/app/(app)/repos/[id]/**`, `W/app/api/repos/[id]/route.ts`,
  `W/server/modules/repos/repo-page.service.ts`, `W/types/repo-page.ts`, `W/services/api/repo-page.ts`,
  `W/hooks/repo-page.ts`, `W/components/repo-page/**`, `W/components/command/**`,
  `W/components/layout/command-menu.tsx`, `W/components/ui/command.tsx`, `apps/web/e2e/nav.spec.ts`.
- **Depends on:** W1-0. Uses `RepoSettingsTab` from W1-D (`components/repos/repo-settings-view.tsx`,
  props `{ repoId: string }`); until it exists, render the Settings tab with the current
  `RepoSettingsView id={id}` and switch when W1-D hands off (W1-Z checks).
- **Verify:** phase 1: `P --filter @revo/web typecheck lint test`. Phase 2 (web lock): `e2e/nav.spec.ts`
  (repo page h1, tabs in URL and Back, tabs activate on Enter not on arrow, switcher keeps tab,
  `/repos/<id>/settings#budget` redirect, palette repo item → repo page, palette navigation asks while
  settings are dirty, focus return to the Search button, `promo` matching, `/repos/nope` HTTP 404);
  screenshots of the repo page (Summary, Settings) and ⌘K at all sizes.

#### W1-B · Overview and Trends: windows, definitions, charts (port 3842)

- **Goal:** honest numbers and charts on Overview and Trends.
- **Covers:** F2, F3 (use), F4, F5 (incl. the Trends → repo page link), F6 (own files), F7 (latest
  reviews, hero bars), F9 (feed chips), N5 (latest reviews, trends legend and files, carrying `?range`),
  F23 (latest reviews on phones, `overview/loading.tsx` + `trends/loading.tsx`, zero buckets).
- **Owns:** `W/app/(app)/{overview,trends}/**`, `W/app/api/{overview,trends}/**`,
  `W/server/modules/{overview,trends}/**`, `W/types/{overview,trends}.ts`, `W/schemas/{overview,trends}.ts`,
  `W/services/api/{overview,trends}.ts`, `W/hooks/{overview,trends}.ts`, `W/components/{overview,trends}/**`,
  `W/lib/{metrics,time-buckets}.ts` (+ tests, additive), `W/server/modules/dashboard.integration.test.ts`,
  `apps/web/e2e/overview-trends.spec.ts`.
- **Depends on:** W1-0.
- **Verify:** phase 1: `P db:test:prepare` (revo_test) then `P --filter @revo/web test` (integration test
  updated); typecheck + lint. Phase 2 (web lock): `e2e/overview-trends.spec.ts` (range control changes
  every tile label, hero delta equals the chart sub-line, one tab stop per chart and ArrowRight reads a
  point, `Most flagged files`, repo links carry `?range`); screenshots of `/overview` (7d, 30d) and
  `/trends` (7d, 90d) at all sizes, light + dark.

#### W1-C · Pull requests and PR detail (port 3843)

- **Goal:** trustworthy PR list and PR page.
- **Covers:** F6 (own files), F7 (list, header, history, reason labels), F8 (PR cards), F9 (polling incl.
  the 60 s slow poll, stalled state and copy, previous result, run details, live region; no list SQL
  change), F11, F12, F13/F14 for `/prs/[id]`, F16, F20 (sort headers), F22, F23 (score sort, widths,
  draft chip, `/prs` page Suspense skeleton), N2 (PR breadcrumb, sets `lastPrListSearch`), N5 (PR rows).
- **Owns:** `W/app/(app)/prs/**`, `W/app/api/{prs,reviews,findings}/**`,
  `W/server/modules/{pull-requests,reviews,findings}/**`, `W/server/presenters/{pull-request,finding}.presenter.ts`,
  `W/types/{pull-request,review}.ts`, `W/services/api/{prs,reviews}.ts`, `W/hooks/{prs,reviews}.ts`,
  `W/components/{prs,pr-detail}/**`, `apps/web/e2e/prs.spec.ts`.
- **Depends on:** W1-0.
- **Verify:** phase 1: `P db:test:prepare`; `P --filter @revo/web test` (new
  `pull-requests.integration.test.ts`); typecheck + lint. Phase 2 (web lock): `e2e/prs.spec.ts`
  (Repo/State by keyboard, red ring + fail mark on `?blockers=yes`, `aria-disabled` Review again with
  description, stalled panel and no 5 s polling with `Review.updatedAt` set by `psql` and restored,
  previous result banner, older-review banner, first finding above the fold at 1280×800, PR title in
  `document.title`, HTTP 404 for a bad id, cards at 768, breadcrumb returns to the filtered list);
  screenshots.

#### W1-D · Repos list and settings (port 3844)

- **Goal:** the repos table and the settings tab.
- **Covers:** F7 (slider wording + bands + the below-70 note), F8 (repo cards < 900 px, 320 px), F17
  (drafts, per-form dirty keys, dialog), F19, F20 (stepper), F23 (repos columns, AI-access button, `/repos`
  page Suspense skeleton), N1 (`RepoSettingsTab` export), N5 (repo name link), D2 (`reposService.list`:
  `prsReviewed` over `resolveWindow('30d')`, labels `PRs reviewed · 30 days` / `Average score · 30 days`).
- **Owns:** `W/app/(app)/repos/page.tsx`, `W/app/api/repos/route.ts`, `W/app/api/repos/[id]/settings/**`,
  `W/server/modules/repos/{repos.service,budget,install-url}.ts`, `W/server/presenters/repo.presenter.ts`,
  `W/schemas/repo-settings.ts` (+ test), `W/types/repo.ts`, `W/services/api/repos.ts`, `W/hooks/repos.ts`,
  `W/components/{repos,accounts}/**`, `apps/web/e2e/repos-settings.spec.ts`.
- **Depends on:** W1-0. W1-A renders `RepoSettingsTab`; W1-D does not edit the repo page.
- **Verify:** phase 1: typecheck + lint + `P --filter @revo/web test`. Phase 2 (web lock):
  `e2e/repos-settings.spec.ts` (repo name link, pause + Undo, unsaved guard on nav and tab switch, edits
  kept across Back/Forward, save error inside the bar, `#budget` scroll, no overflow at 320 and 768);
  screenshots of `/repos` and the Settings tab.

#### W1-E · Shell, accessibility, blocked banner, 404 (port 3845)

- **Goal:** the app frame and global states.
- **Covers:** F14 (`(app)/not-found.tsx`, root 404, `headingLevel`), F15, F20 (nav, footer), F21 (panel
  eyebrows, nav icons), F23 (mobile nav focus, public skip links, error copy, tooltips; **no**
  `(app)/loading.tsx`, see F14), N5 (banner links).
- **Owns:** `W/app/(app)/{layout,not-found}.tsx`, `W/app/{not-found,error,page}.tsx`,
  `W/app/(auth)/**`, `W/app/{privacy,terms}/**`, `W/app/api/status/**`, `W/server/modules/status/**`,
  `W/types/status.ts`, `W/services/api/status.ts`, `W/hooks/status.ts`, `W/components/dashboard/**`,
  `W/components/marketing/**`, `W/components/shared/**`,
  `W/components/layout/{top-nav,app-shell,user-menu,theme-toggle,page-header,providers}.tsx`,
  `apps/web/e2e/a11y.spec.ts`.
- **Depends on:** W1-0.
- **Verify:** phase 1: typecheck + lint + `P db:test:prepare && P --filter @revo/web test` (includes
  `status.integration.test.ts`). Phase 2 (web lock): `e2e/a11y.spec.ts` (budget banner on four pages with
  storefront's budget set to $0 and restored, unknown route HTTP 404 with h1 inside the shell, skip link
  on `/` and `/privacy`, mobile sheet first focus, 44 px hit areas at 390 with `hasTouch`, one tab stop
  per chart on /trends); screenshots.

#### W1-Z · Wave 1 integration (alone, last; port 3831)

- **Goal:** one coherent, verified wave.
- **Owns:** `apps/web/e2e/{dashboard,fixes,auth,design-kit}.spec.ts`, `AGENTS.md`, `README.md`,
  `docs/screenshots/**` (only if the user later asks to refresh them), plus small integration fixes in
  any wave 1 file (it runs alone).
- **Does:** switch the Settings tab to `RepoSettingsTab`; apply every hand-off's broken-selector list to
  the old specs; add the `/repos` vs `/trends` PRs-reviewed equality case (D2) to
  `dashboard.integration.test.ts`; append all Shared changes log lines; update the AGENTS.md dashboard
  section (routes, `?tab`, `?range`, `/api/status`, `/api/repos/[id]`, definitions, colour model, e2e on
  revo_rate, the seed allowlist and `migrate-scratch.mjs`, the web lock and phases); `README.md`: the seed
  command for a newcomer's own database (`REVO_SEED_ALLOW=<name>`); confirm no `loading.tsx` sits above a
  dynamic route (`find apps/web/src/app -name loading.tsx`); run everything; shoot the full wave 1 matrix
  and look at every image.
- **Verify:**
  ```sh
  P install --frozen-lockfile=false   # only if a package added a dependency (none expected in wave 1)
  P check
  P db:test:prepare && P --filter @revo/web test
  # web lock, port 3831:
  DATABASE_URL=$R P --filter @revo/web build
  E2E_DATABASE_URL=$R P --filter @revo/web test:e2e        # whole suite, pipeline included; 404 status checks kept
  node apps/web/scripts/screens.mjs --base http://localhost:3831 --out "$TMPDIR/revo-wave1" --pages …
  grep -rn "connectNulls\|'monotone'\|formatUsd(" apps/web/src/components   # only legacy chartLine/dev kit allowed
  find apps/web/src/app -name loading.tsx                  # only overview/ and trends/
  ```

### Wave 2 — repo page features

#### W2-0 · Schema, shared contracts, metrics core, seed (alone, first)

- **Goal:** every model, enum, schema, DTO, job contract, env var, query key, rate limit, mock route file
  and placeholder that the parallel packages need, plus the seed and the metrics core.
- **Covers:** section 5 (all), 5.4, 6.3, 6.4 (shared entity DTOs), 6.5, 6.6, 6.7, section 7, the
  `@revo/shared` pieces of 4.6 (`rules.ts`), 4.9 (`digest.ts`, `createSigner`), `GithubApp.installationToken`,
  `listPullRequestReviews`, `PullRequestInfo.updatedAt` and `getRepository` (4.2, 4.3), the insights
  producer + purge (6.6, pinned signatures), `SCAN_FIXTURE_DIR` in the worker env.
- **Owns:**
  - `packages/db/**` (schema, the one migration, `src/insights/**` + `package.json` export `./insights`,
    `src/retention.ts`, `src/enum-parity.ts`, `src/index.ts`, `test/{cascade,insights}.test.ts`, `prisma/seed/**`)
  - `packages/shared/**` (constants tuples and limits, `dto.ts`, `schemas/insights.ts`, `rules.ts`,
    `digest.ts`, `metric-labels.ts`, `jobs.ts`, `secret-box.ts`, `index.ts`, tests)
  - `packages/github/src/{client,pulls,repos,index}.ts` (+ tests for the new functions; `repos.ts` is new)
  - `apps/worker/src/env.ts`, `apps/worker/test/env.test.ts`, `apps/worker/package.json`, `pnpm-lock.yaml`,
    `.env.example`, `docker-compose.yml`, `deploy/ec2/{docker-compose.yml,.env.example}`
  - `W/server/queue/insights-queue.ts`, `W/server/modules/github/installations.service.ts` (purge call),
    `W/lib/query-keys.ts`, `W/server/http/rate-limit.ts`, `W/proxy.ts`,
    `W/server/presenters/{review,pull-request,finding}.presenter.ts` (new DTO fields only)
  - `tools/mock-github/src/server.ts` + placeholder route files `tools/mock-github/src/routes/{slack,osv,registry}.ts`
    (each `export function xRoutes(): MockRoute[] { return []; }`)
  - Placeholders (each with the JSDoc `Placeholder replaced by W2-x (docs/specs/repo-insights.md §9).`):
    `apps/worker/src/scan/run.ts` (`runScanJob(payload, deps): Promise<void>` throwing
    `Error('scan not built')`, with the `ScanDeps` type of W2-C's contract),
    `apps/worker/src/scan/checkout.ts` (exports `CheckoutResult`, `RepoCheckout` and `ScanEnv` exactly as
    in 4.3 / W2-C, and `createGitCheckout(deps)` returning a checkout that throws `Error('checkout not
built')`), `apps/worker/src/review/reviewers.ts` (`syncPullRequestReviews(prisma, octokit, ref, pr,
opts?: { refreshPr?: boolean })` no-op),
    `W/components/rules/rules-panel.tsx` (`RulesPanel({ repoId, canEdit })` → null),
    `W/components/checks/checks-panel.tsx` (`ChecksPanel`), `W/components/code-health/code-health-tab.tsx`
    (`CodeHealthTab({ repoId, canEdit })`), `W/components/digest/digest-settings.tsx` (`DigestSettings({ repoId })`)
  - `AGENTS.md`
- **Depends on:** W1-Z done. Runs the section 0 pre-flight first (no `pnpm dev` running).
- **Verify:**
  ```sh
  P install
  # migration: the non-interactive recipe in section 5 (migrate-scratch → migrate diff → read SQL → migrate-scratch)
  P db:generate && P db:test:prepare
  P --filter @revo/db typecheck test && P --filter @revo/shared typecheck test && P --filter @revo/github test
  DATABASE_URL=$R P db:seed
  psql "$R" -Atc 'select count(*) from "RepoSnapshot"; select count(*) from "RepoRule"; select count(*) from "ReviewCheckResult"; select kind, status from "RepoScan"'
  P check   # must pass with the placeholders in place
  # web lock, port 3831: build with DATABASE_URL=$R, E2E_DATABASE_URL=$R P --filter @revo/web test:e2e e2e/dashboard.spec.ts (seed counts unchanged)
  ```
  Never touch `revo_dev`. **First line of the hand-off:** `Until you run "pnpm db:deploy" (your usual
.env, revo_dev), the dev app and worker on revo_dev fail: the Prisma client now expects the wave 2
columns.` Also list the stale PRs and the impact equation per repo that the seed produced.

#### W2-A · Repo page: Summary, Review quality, Flow (port 3851)

- **Goal:** the repo page tabs that read the metrics core.
- **Covers:** 4.0 tab registry (five tabs), range toggle (wave 2 only, own row below 640 px), Needs
  attention (targets, empty copy, windowed failed checks), `Compare with other repos on Trends` link, 4.1
  UI, 4.2 UI (incl. n = 0 and `waiting` copy), 4.5 tiles (live value + D1 delta + `byRange` sparkline +
  collecting rule), 4.6 precision-over-time chart (with its low-vote state), embedding `RulesPanel`,
  `ChecksPanel`, `CodeHealthTab`; N4 wave 2 palette actions.
- **Owns:** `W/app/(app)/repos/[id]/**`, `W/app/api/repos/[id]/{route.ts,summary,impact,findings,flow,snapshots}/**`,
  `W/server/modules/{repo-insights/**,repos/repo-page.service.ts}`, `W/types/{repo-page,repo-insights}.ts`,
  `W/services/api/{repo-page,repo-insights}.ts`, `W/hooks/{repo-page,repo-insights}.ts`,
  `W/components/{repo-page,command}/**`, `apps/web/e2e/repo-page.spec.ts`.
- **Depends on:** W2-0. Imports the placeholders' final versions from W2-F and W2-G by name only.
- **Verify:** phase 1: typecheck, lint, `P db:test:prepare && P --filter @revo/web test`
  (`repo-insights.integration.test.ts`, incl. the Trends equality and last-sparkline-point cases). Phase 2
  (web lock): `e2e/repo-page.spec.ts` on revo_rate (equation parts add up, counts link to lists, `?range`
  changes numbers and survives tab changes, storefront shows sparklines at 7d, mobile shows "Collecting
  data, 5 of 14 days" at 30d, Flow numbers and the stale list contains #234, chart tab stops); screenshots
  of every tab for storefront, api, mobile.

#### W2-B · Worker insights runtime and digest sending (no web port)

- **Goal:** the insights queue in the worker: schedulers, snapshots, flow sync, digest sending.
- **Covers:** 4.5 writer and schedulers, 4.2 daily flow sync (calls `syncPullRequestReviews`), 4.9
  sending, transports, Slack mock, heartbeat and shutdown, Dockerfile `git`.
- **Owns:** `apps/worker/src/{index.ts,insights-worker.ts,heartbeat.ts}`, `apps/worker/src/{insights,digest}/**`,
  `apps/worker/Dockerfile`, `apps/worker/test/{insights,digest,heartbeat}.test.ts`,
  `tools/mock-github/src/routes/slack.ts`, `tools/mock-github/test/slack.test.ts`.
- **Depends on:** W2-0 (contracts), W2-C (`runScanJob`) and W2-DE (`syncPullRequestReviews`) by signature
  only (placeholders exist).
- **Notes:** in `main()`: `const insightsQueue = new Queue(INSIGHTS_QUEUE, { connection, prefix })`,
  `upsertJobScheduler(INSIGHTS_SCHEDULERS.daily, …)` and `(INSIGHTS_SCHEDULERS.digest, …)`,
  `createInsightsWorker(deps, { concurrency: INSIGHTS_CONCURRENCY })` with
  `checkout: createGitCheckout({ github, apiUrl, maxRepoMb, timeoutMs, log, fixtureDir: env.SCAN_FIXTURE_DIR })`
  imported from `scan/checkout.ts` (W2-0 placeholder, W2-C's real version) — W2-B never edits `scan/**`;
  `healthy()` checks both workers; `shutdown()` closes both workers and the queue before
  `prisma.$disconnect()`; keep the `worker ready` log line after both are ready. Processor parses
  `InsightsJobPayloadSchema`; `scan` → `runScanJob`; `flow-sync` → `syncPullRequestReviews(…, { refreshPr:
true })` per PR; errors: network → retry, others `UnrecoverableError`. `snapshot-prune` added to the 6 h
  prune timer. Tests and the manual run remove both schedulers (`removeJobScheduler`) and obliterate their
  throwaway-prefix queues on teardown.
- **Verify:** `P --filter @revo/worker typecheck lint test` (Redis db 7, random prefix, revo_test);
  `P --filter @revo/mock-github test`; a manual run with `DATABASE_URL=$R REVO_ENGINE=fake
DIGEST_TRANSPORT=log REVO_QUEUE_PREFIX=revo-w2b P --filter @revo/worker dev` that enqueues one `digest`
  test job for storefront and shows the written file (the cron schedulers do not fire on start, so no scan
  runs); then stop the worker and remove the `revo-w2b` schedulers and jobs.

#### W2-C · Repo scan: clone, hotspots, ownership, dependencies (no web port)

- **Goal:** `runScanJob` and everything it needs.
- **Covers:** 4.3 clone + analysis (shallow boundary dropped, `SCAN_FIXTURE_DIR`, size gate through
  `getRepository`), 4.4 analysis, 4.8 worker side and mocks. Replaces both placeholders (`run.ts`,
  `checkout.ts`) keeping their exported names and types.
- **Owns:** `apps/worker/src/scan/**` (replaces the placeholder), `apps/worker/test/scan/**`,
  `apps/worker/test/support/git-fixture.ts`, `tools/mock-github/src/routes/{osv,registry}.ts`,
  `tools/mock-github/test/registry.test.ts`.
- **Depends on:** W2-0.
- **Contract:** `runScanJob(payload: Extract<InsightsJobPayload, { kind: 'scan' }>, deps: { prisma;
github: GithubApp; checkout: RepoCheckout; http: typeof fetch; env: ScanEnv; log; now? }): Promise<void>`
  — marks both `RepoScan` rows running, writes `data`/`dataAt`/`status`/`error` per kind, never throws
  for analysis errors (only for retryable network/GitHub errors), always cleans the temp dir.
- **Verify:** `P --filter @revo/worker test -- scan` and the whole worker suite; `P --filter
@revo/mock-github test`; a check that `ps`-visible argv of the spawned git never contains the token
  (spawn spy in the test).

#### W2-DE · Review pipeline: rules, checks, PR flow fields (no web port)

- **Goal:** learned rules and custom checks inside reviews, GitHub rendering, PR size and first-review
  data.
- **Covers:** 4.6 engine/worker/GitHub sides (incl. `resolvedBy` in `listReviewThreads` and the mock
  GraphQL, resolved threads → disabled suggestions only, App-resolved threads ignored, suggestion deleted
  on fix), 4.7 engine/worker/GitHub sides, 4.2 data (payload schema with sizes and `updated_at`, both PR
  writers store `githubUpdatedAt`, `syncPullRequestReviews` with `refreshPr`, mock `GET
…/pulls/:n/reviews`), mock `GET /repos/:owner/:repo` (4.3 size gate), eval cases.
- **Owns:** `packages/review/**`, `eval/**`, `packages/github/**` except `src/{client,repos}.ts` (after
  W2-0 hands off),
  `apps/worker/src/review/**` (incl. `reviewers.ts`), `apps/worker/test/{review-job,tracking,reviewers,checks}.test.ts`
  and `apps/worker/test/world.ts`, `W/server/modules/github/{pull-requests.service.ts,webhook.test.ts}`,
  `tools/mock-github/src/{app-state.ts,routes/app.ts,routes/app-debug.ts}`, `tools/mock-github/test/server.test.ts`.
- **Depends on:** W2-0.
- **Eval:** new folder `eval/cases-rules/` (keeps `eval/test/metrics.test.ts` counts) with 2 cases: one
  where a rule suppresses the fake engine's `Date parsed in the server timezone`, one with a forbidden
  `console.log` check failing; `EvalCaseSchema` gains optional `rules`, `checks`, `expectedChecks`,
  `expectedSuppressed`.
- **Verify:** `P --filter @revo/review test typecheck`, `P --filter @revo/github test`,
  `P --filter @revo/worker test`, `P eval --engine fake`, `P --filter @revo/web test` for the webhook test
  (`P db:test:prepare` first). Zero Claude calls: the Claude engine tests use the injected client.

#### W2-F · Web: rules, checks, PR detail, feedback (port 3852)

- **Goal:** rules and checks in the dashboard, and their trace on PR pages.
- **Covers:** 4.6 web (creation on vote, un-vote deletes only unedited vote rules via `editedAt`, PATCH
  sets `editedAt`/`editedBy`, Undo/Edit note, `RulesPanel` with the suggestions group and `id="rules"` /
  `id="rule-<id>"`, hidden-by-rules), 4.7 web (`ChecksPanel` with `id="checks"`, PR checks row,
  `checkPassed` on every score surface it owns, custom-check label and mark in `bad-ink`), F7 follow-up.
- **Owns:** `W/app/api/repos/[id]/{rules,checks}/**`, `W/app/api/{findings,reviews,prs}/**`,
  `W/server/modules/{rules,checks,findings,reviews,pull-requests,overview}/**`,
  `W/server/presenters/{rule,check}.presenter.ts`, `W/types/{review,pull-request,rules-checks,overview}.ts`,
  `W/services/api/{reviews,prs,rules,checks}.ts`, `W/hooks/{reviews,prs,rules,checks}.ts`,
  `W/components/{rules,checks,pr-detail,prs,overview}/**`, `apps/web/e2e/rules-checks.spec.ts`.
- **Depends on:** W2-0.
- **Verify:** phase 1: typecheck, lint, `P db:test:prepare && P --filter @revo/web test`
  (`rules.api.test.ts`). Phase 2 (web lock): `e2e/rules-checks.spec.ts` (Wrong vote → note → Undo; edit
  rule; toggle; turn on the seeded suggestion and turn it off again; add/delete a check; PR with a failed
  error-mode check shows the row, a red fail mark and `Check failed · custom check` next to the passing
  score; `N findings hidden by rules` expands; all changes restored); screenshots.

#### W2-G · Web: code health, digest, privacy (port 3853)

- **Goal:** the Code health tab and the digest settings.
- **Covers:** 4.3 UI (incl. in-progress and partial-failure states, quadrant text labels), 4.4 UI (review
  balance from the health endpoint, fixed 30 days), 4.8 UI + privacy, 4.9 web (settings section with its
  own dirty key and draft, chips editor keyboard, preview with iframe title, test with per-repo rate limit,
  unsubscribe), Settings section 09 `Rules and checks` links, `Refresh now` (per-repo rate limit, job ids
  in the 202, 30 s no-start stop).
- **Owns:** `W/app/api/repos/[id]/{health,refresh,digest}/**`, `W/app/api/digest/**`,
  `W/app/digest/**`, `W/app/privacy/**`, `W/server/modules/{code-health,digest}/**`,
  `W/types/{code-health,digest}.ts`, `W/services/api/{code-health,digest}.ts`,
  `W/hooks/{code-health,digest}.ts`, `W/components/{code-health,digest,repos}/**`,
  `apps/web/e2e/code-health-digest.spec.ts`.
- **Depends on:** W2-0.
- **Verify:** phase 1: typecheck, lint, `P db:test:prepare && P --filter @revo/web test`
  (`digest.api.test.ts`, incl. refresh 429 per repo: a second repo still gets 202). Phase 2 (web lock):
  `e2e/code-health-digest.spec.ts` (hotspot list + findings popover, scatter hidden at 390, ownership
  depth toggle, vulnerable first, outdated collapsed, mobile "not scanned yet", refresh → 202 then 429 and
  the queued jobs removed in `afterAll`, digest settings save and restore, preview dialog fits at 375,
  unsubscribe page flow); screenshots.

#### W2-Z · Wave 2 integration (alone, last; port 3831)

- **Owns:** `apps/web/e2e/{dashboard,fixes,pipeline,auth,design-kit}.spec.ts`, `AGENTS.md`, `README.md`,
  plus small integration fixes anywhere (runs alone).
- **Does:** confirm every placeholder is gone (`grep -rn "Placeholder replaced by W2" apps packages tools`
  is empty); add to AGENTS.md: models, enums, insights queue and schedulers, env vars, mock routes (Slack,
  OSV, registry, PR reviews), metrics core, rules and checks contracts, digest, data safety; append the
  log lines; run the pipeline e2e with a real worker on revo_rate (`REVO_QUEUE_PREFIX=revo-e2e`, and
  `SCAN_FIXTURE_DIR` set in `e2e/support/services.ts` `startWorker()` so any scan job uses the fixture)
  and check a custom check appears in the mock's summary comment; confirm no insights schedulers or jobs
  are left under `revo-e2e` afterwards; full screenshot matrix. First line of the final report: the
  `pnpm db:deploy` reminder (section 0).
- **Also owns:** `apps/web/e2e/support/**`.
- **Verify:** `P check`; `P db:test:prepare && P test`; `P eval --engine fake`; web lock: build with
  `DATABASE_URL=$R`, `E2E_DATABASE_URL=$R P --filter @revo/web test:e2e` (whole suite), screenshots.

### Ownership at a glance

| Path                                           |                W1-0                |     W1-A     | W1-B | W1-C | W1-D |               W1-E               | W1-Z |             W2-0             | W2-A | W2-B | W2-C |              W2-DE               |   W2-F   | W2-G | W2-Z |
| ---------------------------------------------- | :--------------------------------: | :----------: | :--: | :--: | :--: | :------------------------------: | :--: | :--------------------------: | :--: | :--: | :--: | :------------------------------: | :------: | :--: | :--: |
| `packages/shared/**`                           |                 ●                  |              |      |      |      |                                  |      |              ●               |      |      |      |                                  |          |      |      |
| `packages/db/**`                               |    seed guard, migrate-scratch     |              |      |      |      |                                  |      |              ●               |      |      |      |                                  |          |      |      |
| `packages/review/**`, `eval/**`                |                                    |              |      |      |      |                                  |      |                              |      |      |      |                ●                 |          |      |      |
| `packages/github/**`                           |                                    |              |      |      |      |                                  |      | client, pulls, repos, index  |      |      |      | rest (+ pulls, index after W2-0) |          |      |      |
| `apps/worker/src/review/**`                    |                                    |              |      |      |      |                                  |      |    reviewers placeholder     |      |      |      |                ●                 |          |      |      |
| `apps/worker/src/{index,insights,digest}`      |                                    |              |      |      |      |                                  |      |             env              |      |  ●   |      |                                  |          |      |      |
| `apps/worker/src/scan/**`                      |                                    |              |      |      |      |                                  |      | placeholders (run, checkout) |      |      |  ●   |                                  |          |      |      |
| `W/components/dashboard/chart-legend.tsx`      |               `href`               |              |      |      |      |                ●                 |      |                              |      |      |      |                                  |          |      |      |
| `W/app/(app)/{overview,trends}/loading.tsx`    |                                    |              |  ●   |      |      |                                  |      |                              |      |      |      |                                  |          |      |      |
| `apps/web/e2e/support/**`                      |                                    |              |      |      |      |                                  |      |                              |      |      |      |                                  |          |      |  ●   |
| `W/components/revo/**`, `ui/*` (listed)        |                 ●                  | command.tsx  |      |      |      |                                  |      |                              |      |      |      |                                  |          |      |      |
| `W/components/layout/**`                       | breadcrumb, page-header, app-shell | command-menu |      |      |      | all but command-menu, breadcrumb |      |                              |      |      |      |                                  |          |      |      |
| `W/components/repo-page/**`                    |                                    |      ●       |      |      |      |                                  |      |                              |  ●   |      |      |                                  |          |      |      |
| `W/components/{overview,trends}/**`            |                                    |              |  ●   |      |      |                                  |      |                              |      |      |      |                                  | overview |      |      |
| `W/components/{prs,pr-detail}/**`              |                                    |              |      |  ●   |      |                                  |      |                              |      |      |      |                                  |    ●     |      |      |
| `W/components/repos/**`                        |                                    |              |      |      |  ●   |                                  |      |                              |      |      |      |                                  |          |  ●   |      |
| `W/components/{dashboard,shared,marketing}/**` |                                    |              |      |      |      |                ●                 |      |                              |      |      |      |                                  |          |      |      |
| `apps/web/e2e/` old specs                      |       config, pipeline L246        |              |      |      |      |                                  |  ●   |                              |      |      |      |                                  |          |      |  ●   |
| `AGENTS.md`                                    |                 ●                  |              |      |      |      |                                  |  ●   |              ●               |      |      |      |                                  |          |      |  ●   |

---

## 10. Risks and open questions

### Risks

1. **Parallel edits in one tree.** Typecheck can fail because of another package's half-done file. Rule:
   never fix files you do not own; re-run later. The placeholders and the pinned signatures in this spec
   exist so imports compile from the start.
2. **`next build` collisions and memory.** Mitigated by the web lock (section 0). Packages will queue for
   it; keep browser runs short.
3. **`notFound()` under streaming** answers HTTP 200 once anything above the page streams. The spec
   forbids `loading.tsx` above dynamic routes (F14) and runs the server-side check before any `Suspense`;
   if the status is still 200, the visible 404 (h1 + link) is the fallback and the status is noted for the
   user.
4. **Recharts accessibility layer.** Turning it off and neutralising `tabindex` inside the surface is
   needed for one tab stop per chart; Recharts updates could re-add focusable nodes. `a11y.spec.ts` counts
   tab stops so a regression shows.
5. **Prompt cache and token cost.** Adding `checks` to the pass 1 tool schema changes `REPORT_TOOLS` for
   every repo (one cache miss after deploy) and adds output tokens per check (capped by 10 checks × 400
   chars). The tool schema stays identical across repos.
6. **Rules hiding real bugs.** Mitigated by visible rules, the noisy-rule flag, `hidden by rules` on PR
   pages, permission gates on creation, and Undo. Fuzzy title matching (Jaccard ≥ 0.6) may over-match;
   the threshold is a constant in `packages/shared/src/rules.ts` with tests.
7. **Clone cost and safety.** Large or busy repos make scans slow; mitigated by the size gate, shallow-since
   clone, timeouts, concurrency 1 and daily cadence. Git must be in the worker image; Docker cannot be run
   here, so the Dockerfile change is unverified.
8. **First-review data lag.** Without the `pull_request_review` event, first human review times update at
   the next Revo review or the nightly sync (≤ 24 h late). Stated in the Flow tab help.
9. **Seed realism vs determinism.** New data uses its own PRNG after the PR loop; if a W2-0 change touches
   the main stream, `dashboard.spec.ts` counts break. Checked by W2-Z.
10. **Digest deliverability.** SMTP is only as good as the configured server; tests use the log transport and
    the Slack mock, never a real provider.
11. **Overview DTO replacement** breaks `pipeline.spec.ts` (`/api/overview precision.useful`) and
    `dashboard.spec.ts` headings; W1-Z owns those updates.
12. **The user's dev setup during the work.** `pnpm dev` hot-reloads half-built code against `revo_dev`,
    and from W2-0 on the regenerated Prisma client breaks every query on `revo_dev` until `pnpm db:deploy`.
    Mitigated by the pre-flight (section 0) and the hand-off's first line.
13. **Snapshot storage triples the per-day computation** (three windows). The queries are small per-repo
    SQL; the nightly job runs at concurrency 1. If it ever matters, the 90d values can be dropped from
    `byRange` and the sparkline hidden at 90d.

### Open questions for the user (defaults chosen so work can start)

1. **Digest email addresses.** Revo has no user emails (GitHub App user tokens do not grant them). Default:
   recipients are typed in Settings, and "Send a test" asks for an address. Alternative: add the GitHub
   App "Email addresses" permission (needs every installation to approve it).
2. **Who can create rules by voting.** Default: write access or more (read/triage votes stay feedback);
   resolved GitHub threads only create disabled suggestions (4.6).
   Should read users' Wrong votes also create rules, perhaps disabled until a maintainer enables them?
3. **Applying the wave 2 migration to `revo_dev`.** Default: left to you (`pnpm db:deploy`, additive).
4. **Overview default window.** Default `7d` (matches today's hero). Repo page default `30d`.
5. **Scan limits.** Default 300 MB, 90 days, 10,000 commits, nightly. Larger repos are skipped with a
   message.
6. **Digest time.** Fixed 08:00 UTC on the chosen weekday. Per-repo hour or timezone later?
7. **Ecosystems.** npm and PyPI pins only. Go modules, Cargo, Maven later?
8. **Ownership feature.** Both judges rated it neutral-to-lowering (reads as surveillance). It is built as
   folder risk only, with review balance collapsed. Keep it, or hide the Ownership section behind a repo
   setting (off by default)?
