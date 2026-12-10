# Revo — agent guide

Revo is a GitHub App that reviews pull requests with Claude, gives each PR an
**explainable score out of 100**, posts one summary comment (plus inline
comments for majors and blockers), and shows everything in a dashboard: repos,
PRs, findings, trends, precision from feedback, and cost.

- **Spec:** Revo was built from a private product spec, written under another
  working name; the product is **Revo** everywhere: UI, code, packages `@revo/*`,
  check run `Revo`, marker `<!-- revo:summary -->`. Comments citing "spec 7.3"
  refer to its sections; the code and its tests are the reference here.
- **Differentiators:** few comments (pass 2 tries to disprove each finding, max 5
  posted), a fixed score formula, measured precision ("Useful"/"Wrong"), visible cost.
- The spec's Zod field `verdict` (confirmed/rejected) is named **`outcome`** here,
  and `Feedback.verdict` (useful/wrong) is `Feedback.outcome`.

## House rules

- Never commit, push or deploy. Never touch other folders in `asrar/` (read only).
- Never kill processes you did not start. Shared: Postgres 5433 and 5432, Redis
  6379, RabbitMQ, other apps' dev servers (3000, 3021, 3360, …).
- 16 GB machine: one web server per agent; stop every server, worker and browser
  you start before you finish.
- Real Claude spend for the whole project stays under ~$12. Default to
  `REVO_ENGINE=fake`. Never send code anywhere except the Claude API. Never print
  or log `ANTHROPIC_API_KEY`.
- Docker is not installed here: Dockerfiles and compose are written, not run.
- No TODOs, no dead code, no lorem ipsum. Typed end to end. Unit tests for pure logic.

## Ownership (parallel work)

Three agents work at the same time in this one folder. Stay in your area.

| Area                                       | Owner              | Paths                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A · Review engine + eval**               | agent A            | `packages/review/**` (internals free; see contract below), `eval/**`                                                                                                                                                                                                                                                                                                                                                                      |
| **B · GitHub App, webhook, queue, worker** | agent B            | `packages/github/**`, `apps/worker/**`, `apps/web/src/app/api/github/**`, `apps/web/src/server/modules/github/**`, `apps/web/src/server/queue/**`, `tools/mock-github/src/routes/app.ts` (new) + its registration in `tools/mock-github/src/server.ts`, `docker-compose.yml`, `apps/*/Dockerfile`                                                                                                                                         |
| **C · Dashboard**                          | agent C            | `apps/web/src/app/(app)/**`, `apps/web/src/app/(auth)/**`, `apps/web/src/app/api/**` except `auth/` and `github/`, `apps/web/src/server/modules/<feature>/**`, `apps/web/src/server/presenters/**` (new files), `apps/web/src/schemas/**`, `apps/web/src/types/**` (new files), `apps/web/src/services/api/**` (new files), `apps/web/src/hooks/**` (new files), `apps/web/src/components/<feature>/**`, `apps/web/e2e/<feature>.spec.ts` |
| **Shared (foundation)**                    | nobody exclusively | `packages/shared/**`, `packages/db/**`, `apps/web/src/components/{ui,layout,revo,shared,brand,dev-kit}/**`, `apps/web/src/app/{layout.tsx,globals.css,dev/**,api/auth/**}`, `apps/web/src/lib/**`, `apps/web/src/server/{config,http,auth,security}/**`, `apps/web/src/proxy.ts`, root configs                                                                                                                                            |

**Shared files: additive changes only.** Add exports, fields, tokens, keys,
components or variants; never rename, remove or change the meaning of existing
ones. Edit with small targeted edits (never rewrite a whole shared file: another
agent may be editing it). **Note every shared change in the "Shared changes log"
at the end of this file** (who, what, why).

**Database changes:** add fields/models to `packages/db/prisma/schema.prisma`
with small edits (additive, with defaults or nullable), then
`pnpm --filter @revo/db exec prisma migrate dev --name <a|b|c>-<what>` and
`pnpm db:generate`, and log it below. Keep `@revo/shared` constants and Prisma
enums equal (`packages/db/src/enum-parity.ts` fails typecheck otherwise).

## Layout

```
revo/
├─ apps/
│  ├─ web/        Next.js 16.3 (App Router): dashboard, webhook route, Auth.js — port 3830 dev, 3831 prod test
│  └─ worker/     BullMQ worker (Node + TS, tsx in dev, tsup bundle for prod)
├─ packages/
│  ├─ shared/     constants, Zod schemas, DTO types, job contract, diff parser (browser-safe)
│  ├─ db/         Prisma 7 schema, migrations, client factory, seed, demo fixtures
│  ├─ review/     review pipeline + score + pricing + fake engine (no GitHub code)
│  └─ github/     Octokit helpers (agent B)
├─ tools/mock-github/  stand-in for github.com + api.github.com (port 4830)
├─ eval/          eval cases + runner (pnpm eval)
├─ docker-compose.yml  Traefik + Let's Encrypt, Postgres, Redis, migrate, web, worker
└─ .env           single env file for everything (gitignored); .env.example documents it
```

Workspace packages ship **TypeScript source** (`exports: "./src/index.ts"`):
Next transpiles them (`transpilePackages`), tsx runs them, tsup bundles the
worker. Imports inside packages are relative; `apps/web` uses `~/*` → `src/*`.

## Commands

pnpm is not on PATH and `corepack enable` fails (permissions). Use:

```sh
alias pnpm="npx -y pnpm@10.34.9"   # do not start two `npx pnpm` at the same instant (npx cache race)
pnpm install
pnpm dev               # web (3830) + worker
pnpm check             # turbo: typecheck + lint + test, every package
pnpm build             # turbo build (web + worker)
pnpm db:migrate        # prisma migrate dev (revo_dev)
pnpm db:seed           # wipe + demo data (northwind-labs, 42 PRs over 30 days); scratch databases only (see Data safety)
pnpm db:test:prepare   # prisma migrate deploy on revo_test (migrate reset is blocked for agents)
pnpm db:generate       # regenerate the Prisma client
pnpm review:local --diff change.patch [--repo ./checkout] [--model id] [--fake | --engine claude|claude-subscription] [--effort high] [--title t] [--body b] [--instructions i] [--json]
pnpm eval [--engine fake|claude] [--model claude-sonnet-5-5,claude-haiku-5-5] [--only 001,101] [--effort high] [--concurrency 3] [--max-spend 3] [--label name]
pnpm bench [--engine claude-subscription|fake] [--model id] [--only 01,15] [--effort high] [--label name] [--source ../dropwave] [--work-dir dir]   # bench/README.md
pnpm mock:github       # mock GitHub on 4830
pnpm setup:local       # first run: writes .env for the mock GitHub with fresh secrets (never overwrites)
pnpm test:e2e          # web build + Playwright (starts mock 4830 + next start 3831 + its own worker)
pnpm --filter @revo/web test:e2e [e2e/pipeline.spec.ts]   # Playwright only (needs a web build)
pnpm test:claude       # one PR through the real Claude API (REVO_E2E_CLAUDE=1; needs ANTHROPIC_API_KEY)
pnpm github:app --url https://revo.example.com [--org o]  # register the GitHub App from a manifest (DEPLOY.md)
pnpm format            # prettier
```

Per package: `pnpm --filter @revo/<name> <typecheck|lint|test|build|dev>`.

## Ports and services

| What                | Where                                                                    |
| ------------------- | ------------------------------------------------------------------------ |
| web dev             | http://localhost:3830 (`pnpm --filter @revo/web dev`)                    |
| web production test | http://localhost:3831 (`pnpm --filter @revo/web build && … start`)       |
| mock GitHub         | http://localhost:4830                                                    |
| Postgres            | Homebrew on 5433, role `user`, no password; DBs `revo_dev`, `revo_test`  |
| Redis               | `redis://localhost:6379/7` (db 7), BullMQ prefix `revo`, queue `reviews` |

Next 16 dev with Turbopack can reload in loops when watched parent folders
change: prefer a production build + `next start -p 3831` for browser checks.
Delete `.next/dev` caches you create when they grow.

## Environment

All variables are in `.env.example`. Highlights:

- `DATABASE_URL`, `TEST_DATABASE_URL`, `REDIS_URL`, `APP_URL`
- `AUTH_SECRET` (Auth.js), `TOKEN_ENCRYPTION_KEY` (GitHub user tokens and accounts' Anthropic keys at rest;
  defaults to a key derived from `AUTH_SECRET`; **web and worker must have the same value**)
- AI access per account: `FREE_REVIEWS_PER_MONTH` (20), `FREE_MONTHLY_CAP_USD` (50), `REVO_OWNER_ACCOUNTS`
  (comma-separated logins, no free limits), `REVO_ALLOW_CLAUDE_SUBSCRIPTION` (off), `CONTACT_EMAIL` (web)
- `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_APP_SLUG`
- `GITHUB_OAUTH_BASE_URL`, `GITHUB_API_URL`: mock GitHub. Honoured outside production; in a production build only with `REVO_TEST_MODE=1` and a localhost URL.
- `ANTHROPIC_API_KEY`, `REVO_ENGINE=claude|fake` (defaults to `claude` when a key is set)
- `REVIEW_DEBOUNCE_SECONDS` (90), `LOG_LEVEL`, `WORKER_CONCURRENCY`, `REVO_ENABLE_DEV_KIT`
- Never put `NODE_ENV` in `.env` (it breaks `next build`).

## Contracts

### `@revo/shared` (browser-safe)

- **Constants** (`constants.ts`): `CATEGORIES`, `CATEGORY_LABELS`, `CATEGORY_DESCRIPTIONS`,
  `SEVERITIES`, `SEVERITY_LABELS`, `SEVERITY_DESCRIPTIONS`, `SEVERITY_RANK`, `SEVERITY_POINTS`,
  `MINOR_POINTS_CAP`, `DEFAULT_THRESHOLD`, `SCORE_LABELS`, `SCORE_LABEL_TEXT`, `SCORE_BANDS`,
  `SCORE_LABEL_TONE`, `scoreLabel(score)`, `scoreTone(score)`, `PR_STATES`, `REVIEW_STATUSES`,
  `SKIP_REASONS` (+ `_LABELS`), `REVIEW_TRIGGERS`, `FEEDBACK_OUTCOMES`, `ACCOUNT_TYPES`,
  `REVIEW_LIMITS`, `DEFAULT_REVIEW_DEBOUNCE_SECONDS`, `REPO_ACCESS_TTL_MS`, `KNOWN_BOT_LOGINS`,
  `isBotLogin()`, `BUILT_IN_IGNORE_GLOBS`, `CHECK_RUN_NAME = 'Revo'`, `SUMMARY_MARKER = '<!-- revo:summary -->'`.
- **Models** (`models.ts`): `MODEL_IDS` (`claude-sonnet-5-5` default, `claude-haiku-5-5`, `claude-opus-5-5`),
  `MODELS[id].{name,shortName,description}`, `modelName(id)`, `ENGINE_KINDS`.
- **Schemas**: `FindingSchema`, `VerificationSchema` (`outcome: confirmed|rejected`),
  `FindingsToolInputSchema`, `VerificationsToolInputSchema`, `CategorySchema`, `SeveritySchema`,
  `RepoSettingsSchema` / `RepoSettingsPatchSchema` / `DEFAULT_REPO_SETTINGS` (includes `enabled`,
  stored on `Repo.enabled`), `FeedbackBodySchema`, `PullRequestListQuerySchema`, `IdParamsSchema`,
  `ApiErrorBody`, `API_ERROR_CODES`, `Paginated<T>`, `pageMeta()`.
- **DTOs** (`dto.ts`): `UserDto`, `InstallationDto`, `RepoDto`, `RepoSettingsDto`, `FindingDto`,
  `FeedbackDto`, `ReviewDto`, `PullRequestSummaryDto`, `ScoreBreakdownRow`, `SeverityCounts`.
  Page aggregates (overview, trends) go in `apps/web/src/types/`.
- **Job contract** (`jobs.ts`): `REVIEW_QUEUE = 'reviews'`, `QUEUE_PREFIX = 'revo'`, `REVIEW_JOB_NAME = 'review'`,
  `ReviewJobPayloadSchema` / `ReviewJobPayload` (`installationGithubId, repoGithubId, repoFullName, prNumber,
headSha, trigger: auto|manual, requestedByUserId?, deliveryId?, enqueuedAt`),
  `reviewJobId(p, nonce)` (`review-<repo>-<pr>-<sha>-<trigger>-<nonce>`, unique per enqueue; idempotency per
  head SHA is the Review row), `reviewJobIdPrefix(repo)` (purge on uninstall),
  `reviewDebounceKey(repo, pr)` (`pr-<repo>-<pr>`), `REVIEW_JOB_OPTIONS` (3 attempts, exponential backoff),
  `reviewJobAddOptions(payload, debounceMs, nonce)` (BullMQ `deduplication: { id, replace, keepLastIfActive }` + `delay` for auto).
- **Globs** (`glob.ts`): `createGlobMatcher(globs)` (no regex: cost ≤ pattern × path per alternative, so a repo's
  patterns can never freeze the worker), `expandBraces`, `globError(pattern)` (form, API and worker rules),
  `GLOB_MAX_ALTERNATIVES = 32`. `@revo/review` `createIgnoreMatcher` uses it (picomatch is gone).
- **Access:** `REPO_PERMISSIONS` (`read|triage|write|maintain|admin`), `repoPermissionFrom(githubFlags)`,
  `canEditRepoSettings` (maintain+), `canRequestReview` (write+). `REVIEW_STALE_AFTER_MS` (30 min) +
  `isStaleInFlight(review)`: a queued/running review that has not moved lost its job and may be queued again.
- **Diff** (`diff.ts`): `parsePatch(patch) → DiffHunk[]`, `commentableLines(patch)`, `addedLines(patch)`,
  `changedLineCount(patch)`, `rangesOverlap()`. **Files**: `languageForPath(path)`, `splitFullName()`.

### `@revo/review` (agent A owns internals; `src/index.ts` exports are the contract)

```ts
reviewChanges(input: ReviewInput): Promise<ReviewOutcome>
type ReviewInput = { pr: { title, body }, files: ChangedFile[], related: RelatedFile[],
                     settings: ReviewSettingsInput, engine: ReviewEngine }
type ChangedFile = { path, previousPath?, status, patch?, additions, deletions, newContent? }
type ReviewSettingsInput = Pick<RepoSettings, 'model'|'categories'|'ignoreGlobs'|'threshold'|'maxFindings'|'instructions'>
interface ReviewEngine { kind: EngineKind; find(ctx): Promise<{ findings, usage }>;
                         verify(ctx, findings): Promise<{ verifications, usage }> }
type ReviewOutcome =
  | { status: 'done', findings: ReviewedFinding[] /* confirmed, deduped, sorted, ≤ maxFindings */,
      rejected: ReviewedFinding[], score, label, passed, counts, breakdown,
      usage: { inputTokens, outputTokens, cachedTokens, cacheWriteTokens, costUsd },
      model, engine, filesReviewed, filesSkipped, skippedFiles: { path, reason }[], notes, durationMs }
  | { status: 'skipped', skipReason: 'no_reviewable_files', …same metadata }
type ReviewedFinding = Finding & { index, originalSeverity, reason, snippet, snippetStartLine }
```

Also: `computeScore(findings, threshold)` (spec 9, `score.ts`), `MODEL_PRICES`, `callCostUsd(model, usage)`,
`addUsage`, `CallUsage`, `fakeEngine` (deterministic, offline; `REVO_ENGINE=fake`), `filterFiles`,
`selectFiles` (size limits + risk tiers), `riskTier`, `applyVerifications`, `dedupeFindings`,
`selectConfirmed`, `buildSnippet`, `parseGitDiff`. Engines throw on failure; the worker marks the
review `failed` and BullMQ retries. Agent A adds the Claude engine (export e.g. `createClaudeEngine({ apiKey })`),
registers it in `src/cli/review-local.ts` and `eval/src/run.ts`, and may add `@anthropic-ai/sdk`.

**Claude engine and context (agent A, 2026-11-21; all additive):**

- `createClaudeEngine({ apiKey?, client?, effort? = 'high', maxTokens? = 16000, onCall? })` → `ReviewEngine`
  (`kind: 'claude'`). Model = `settings.model`. Both passes send the same tools, cached system prompt, repo
  instructions and cached context (pass 2 reads pass 1's cache); adaptive thinking at a pinned effort;
  server-side refusal fallback (`fallbacks: 'default'`, beta `server-side-fallback-2026-07-01`). `onCall(event)`
  gives `{ pass, attempt, model, servedBy, stopReason, durationMs, usage }` per API call (no code) for pino.
- Errors: `ReviewEngineError { code, retryable, pass, usage, message }`, `isReviewEngineError(err)`,
  `REVIEW_ENGINE_ERROR_CODES` = `refusal | max_tokens | invalid_output | rate_limited | unavailable | auth | bad_request`,
  `REVIEW_ENGINE_ERROR_MESSAGES[code]` (short user-facing text). **Worker:** retry only when `err.retryable`
  (else BullMQ `UnrecoverableError`); store `err.message`; `err.usage?.costUsd` is spend already billed.
- `ReviewInput.readFile?: (path) => Promise<string | null>` (repo file at the PR head; null when missing).
  **Worker: pass a GitHub contents reader** (`repos.getContent` at `headSha`, decode base64, null on 404). The
  pipeline then collects up to 5 related files (relative imports, tsconfig `paths`, the Prisma schema when a
  changed file uses Prisma) for the files kept after size limits; ≤ 60 reads per review. Also give
  `ChangedFile.newContent` for changed files (fetch at `headSha`) for full-file context and snippets.
- `ReviewOutcome` skipped `skipReason` may now be `'too_large'` (not even one file fits the per-pass token
  limit, `REVIEW_LIMITS.maxInputTokensPerPass`; maps to `SkipReason.too_large`). Files dropped for the token
  budget appear in `skippedFiles` with `reason: 'token_budget'` (over the line/file limits: `'size_limit'`)
  and the note `Large PR: reviewed X of Y files.`
- **Limits and incremental reviews (2026-11-22):** `REVIEW_LIMITS` = 10,000 changed lines, 100 files,
  400k tokens per pass (`max_tokens` 32k above 150k context tokens, 10-min request timeout).
  `ChangedFile.sinceLastReview?: { patch? }` marks files changed since the PR's last done review (worker:
  `lastReviewedSha` + `compareCommits`, null on force-push, rebase or a merge commit in the range): reviewed
  first (`compareFilePriority`), shown with `changed_since_last_review="true"` and `<latest_push_diff>`, note
  `recentNote(n)`. Removed names (`usages.ts`): renamed keys (deleted key line replaced by a new key at the
  same indent in the same hunk), removed exports and methods; users in the context listed in
  `<removed_names>`; `ReviewInput.searchUsages` (worker: `searchCodePaths`, GitHub code search) adds up to
  3 outside users as related files with a `reason`, note `usageNote(paths)`. Callers (`callers.ts`): for the
  functions and methods whose bodies the diff touches, up to 3 files outside the PR that import the changed
  module (search for its file name, re-checked at the head) and call one of them, as related files with a
  `reason`; note `callerNote(paths)`.
- `CallUsage.costUsd?` (exact cost when the engine computed it, e.g. a fallback model ran); `usageCostUsd(model, usage)`,
  `priceOf(model)`, `FALLBACK_MODEL_PRICES`. `outcome.usage.costUsd` already includes this.
- Also exported: `buildReviewContext`, `ReviewContext` (`EngineContext.context`), `contextBudgetTokens`,
  `collectRelatedFiles`, `parseImportSpecifiers`, `loadTsPaths`, `matchTsPaths`, `parseJsonc`, `usesPrisma`,
  `candidateFiles`, `FileReader`, `applyPatch`, `isPatchApplied`, `renderNumberedPatch`, `renderNumberedLines`,
  `estimateTokens`, `CHARS_PER_TOKEN`, `SYSTEM_PROMPT`, `looksBinary`, `looksGenerated`, `looksMinified`,
  `compareFilePriority`, `largePrNote`, `fileChangedLines`, `responseUsage`.
- Node-only subpath `@revo/review/node`: `createDirectoryReader(root, overlay?)` (local `FileReader`; used by the CLI and eval).
- **Claude subscription engine (2026-11-22):** `createClaudeSubscriptionEngine({ effort?, onCall?, query?, timeoutMs?,
pathToClaudeCodeExecutable?, env? })` in `@revo/review/node` → `ReviewEngine` (`kind: 'claude'`): the two passes through
  Claude Code (`@anthropic-ai/claude-agent-sdk`, loaded on first use) with the machine's Claude login. Same system
  prompt, instructions, context and task; the answer is the SDK's structured output (`outputFormat` = the report tool's
  input schema, `REPORT_INPUT_SCHEMAS`, plus `structuredOutputNote`), parsed by the same `tool-schemas.ts` parsers with
  one retry. No tools, MCP servers, settings or skills, `verbatimPrompts`, `persistSession: false`, an empty temp cwd
  per run, API keys and secrets stripped from its env (`subscriptionEnv`). Tokens from `modelUsage`, cost $0. Errors:
  signed out → `auth`, usage limit → `rate_limited`, refusal, outages; `SUBSCRIPTION_ERROR_MESSAGES` (main entry)
  words them for the worker. Tests inject `query`; never the real SDK.
- Eval: `eval/demo-repo` (Harbor Goods, Next-style API + Prisma) and `eval/cases/<id>/{case.json,change.patch}`
  (10 bug PRs, 5 clean). Results in `eval/results/<stamp>-<engine>[-label].{json,md}`; real spend appended to
  `eval/results/spend.jsonl`. `eval/demo-repo` is in `.prettierignore` (patches depend on its exact bytes).

### `@revo/db`

- `createPrismaClient({ connectionString?, log? })`, everything from the generated client
  (`PrismaClient`, `Prisma`, model types, enums), `@revo/db/enums` (enum objects only),
  `@revo/db/fixtures` (demo ids: `DEMO_INSTALLATION`, `DEMO_REPOS`, `DEMO_USER`, `DEMO_USER_LIMITED`,
  `DEMO_ACCESS`, `DEMO_AUTHORS`), helpers `decimalToNumber`, `bigintToNumber`, `startOfUtcMonth`.
- Models: `User` (encrypted GitHub token columns, `accessCheckedAt`), `RepoAccess {userId, repoId, checkedAt}`,
  `Installation`, `Repo` (`enabled`), `RepoSettings`, `PullRequest`, `Review` (denormalised `repoId`,
  `@@unique([pullRequestId, headSha])`, `skippedFiles`, `notes`, `trigger`), `Finding`
  (`index`, `originalSeverity`, `snippetStartLine`, `verified`), `Feedback {outcome, note}`, `WebhookDelivery`.
- Enums (Prisma = shared): `AccountType`, `PrState`, `ReviewStatus`, `SkipReason`, `ReviewTrigger`,
  `ScoreLabel`, `Severity`, `FeedbackOutcome`. `Finding.category` and `RepoSettings.categories` are
  strings validated with `CategorySchema`. GitHub ids are `BigInt` (`bigintToNumber` in presenters).
  Money is `Decimal` (`decimalToNumber`).
- `onDelete: Cascade` from `Installation` down to `Feedback` and `RepoAccess` (spec 14).
- **Free-tier ledger** `FreeTierUsage` (no foreign keys, survives uninstall, repo removal and transfer; billing counters
  only): one row per run billed to Revo's key (`freeTierUsageEntry`, written with the ReviewCost row), keyed by
  `Installation.accountGithubId` (`installation.account.id`, stable across reinstalls) with the login as fallback.
  `accountFreeReviewsUsed(prisma, account, now?, { excludeReviewId? })` = this month's rows + the account's free runs
  `running`; the worker decides and marks `running` inside `lockFreeTierAccount` (`pg_advisory_xact_lock`).
  `freeTierSpendUsd` sums the ledger (owners excluded; in-flight runs can pass the cap by their own cost).
  `pruneFreeTierUsage` keeps this and last UTC month (worker prune timer).

### `apps/web` server

- `~/server/config/env` (`env`, `githubSignInEnabled`, `devKitEnabled`), `~/server/config/prisma`
  (`prisma` singleton), `~/server/config/logger` (pino; never log tokens or code).
- `~/server/http/route` — `route({ auth?: 'user'|'public', params?, query?, body?, status?, rateLimit? }, handler)`.
  Handler ctx: `{ req, user, access: { repoIds(), assertRepo(repoId) }, params, query, body }`.
  Return a value (JSON), `undefined` (204) or a `Response`. Errors become `ApiErrorBody`.
- `~/server/http/errors` — `HttpError`, `badRequest`, `unauthorized`, `forbidden`, `notFound(what)`,
  `conflict`, `unprocessable`, `rateLimited`, `budgetReached`. `~/server/http/rate-limit` —
  `assertRateLimit(key, max, windowMs)`, `RATE_LIMITS.{webhook, reviewAgain, mutation}`.
- `~/server/auth/auth` — Auth.js v5 `{ handlers, auth, signIn, signOut }` (JWT sessions; no adapter tables).
  `~/server/auth/session` — `getSessionUser()` (per-request cache), `requireUser()` (redirects).
  `~/server/auth/repo-access` — `accessibleRepoIds(userId)` (refreshes from GitHub when older than 1 h),
  `refreshRepoAccess(userId)`, `assertRepoAccess(userId, repoId)` (404, never 403).
  **Every dashboard query filters by `await access.repoIds()`.** Feedback and "Review again" check access too.
- `~/server/security/crypto` — `encryptSecret`, `decryptSecret` (AES-256-GCM, through `@revo/shared/secret-box`).
- `~/server/queue/review-queue` — `reviewQueue()`, `enqueueReview(payload, manualNonce?)` (agent B owns it).
- "Review again" — `pullRequestsService.reviewAgain(id, repoIds, userId)` (`server/modules/pull-requests`):
  checks access (404), the block reasons (in progress / suspended / disabled / not open → 409, budget → 402),
  then `queueReview()` from `server/modules/github/review-start.service.ts` (agent B): marks the head commit's
  Review row queued (`trigger: 'manual'`), shows a fresh "Revo: reviewing…" check, enqueues with a nonce.
  Returns `{ reviewId, queuedAt }`. (The former `reviews/enqueue.ts` duplicate was removed in integration.)
- Layers: route handler (thin) → `server/modules/<feature>/<feature>.service.ts` (logic + Prisma) →
  `server/presenters/<model>.presenter.ts` (DTO) → `services/api/<feature>.ts` → `hooks/<feature>.ts`
  (React Query; keys in `lib/query-keys.ts` → `qk`) → components. No server actions for data
  (auth's sign-in form is the only server action). Zustand (`store/ui.store.ts`) for UI state only,
  nuqs for URL state (filters, tabs), react-hook-form + Zod for forms.
- `proxy.ts` is an optimistic cookie gate for pages (everything except `/sign-in`, `/dev/*`, `/api/*`).
  `(app)/layout.tsx` does the real check.

### GitHub pipeline (agent B)

Spec 3, 6, 7.1, 7.8, 7.9, 10, 13, 14. Code: `packages/github`, `apps/web/src/app/api/github/webhook`,
`apps/web/src/server/modules/github`, `apps/web/src/server/queue`, `apps/worker`, `tools/mock-github`.

- **`@revo/github`** (no DB code): `createGithubApp({ appId, privateKey, apiUrl })` → `installation(id)`
  (Octokit core + pagination, installation tokens via `@octokit/app`); `githubAppConfigFromEnv`,
  `GithubAppConfigSchema`; `repoRef(fullName)`; `githubErrorStatus(err)`. REST: `getPullRequest`,
  `listPullRequestFiles` (paginated), `getFileContent` (≤ 200 KB, text only, null when missing),
  `createCheckRun` / `updateCheckRun`, `upsertSummaryComment` (stored id → marker search → create),
  `findSummaryComment`, `listPostedFindingComments`, `createInlineReview` (one PR review, event COMMENT,
  `line`/`side: RIGHT`/`start_line`). Pure: `renderSummaryComment` / `renderCheckSummary` (spec 10,
  self-sufficient: headline with tone + "partial review", check passed/failed and why, partial-review
  warning, reviewed commit + previous score delta, counts table, score equation, problems table with
  line links at the head SHA, one `<details>` per problem (location, confidence, "lowered from",
  inline-thread link, explanation, ≤16-line excerpt from the stored snippet, fix), maxFindings note,
  dismissed count only (never listed), coverage with reviewed / not-reviewed file lists, scoring help
  with the repo's categories, footer model · trigger · time · tokens in/out · cost · links; drops detail
  in steps to stay under 60,000 chars), `partialCoverage()` (check title suffix), `inlineTarget(patch, start, end)` (lines of the
  diff only, multi-line inside one hunk, else first added line, else null = summary only),
  `renderInlineComment` (+ hidden `<!-- revo:finding <key> -->`), `findingKey` (file + title + category),
  check presentations `reviewingCheck` ("Revo: reviewing…"), `resultCheck` ("Score 72/100, needs a look",
  success/failure), `skippedCheck(reason)` (neutral, e.g. "Monthly budget reached"), `failedCheck`
  ("Revo couldn't review this PR"), `supersededCheck`, `closedCheck`; webhook `createWebhookVerifier`,
  payload Zod schemas, `isReviewAction`; rules `skipReasonFor` (disabled → draft → bot → budget),
  `REEVALUATED_SKIP_REASONS`. No raw-size hard skip (spec 7.3: lockfiles and generated files are filtered
  first, then `selectFiles` reviews the riskiest files; `too_large` only when not one file fits the token limit).
  Comments: `isAppComment(c, identity)` and `GithubApp.identity()` (`GET /app` → `<slug>[bot]`): Revo markers
  are trusted only in the App's own comments. `isGithubRateLimit(err)`: a 403 is retried only when it is a rate
  limit. `safeText` strips mentions, images, raw HTML and non-https links outside code spans; `codeSpan(path)`.
- **Webhook** `POST /api/github/webhook` (not `route()`: raw body): rate limit per IP → signature
  (`X-Hub-Signature-256`, 401 otherwise) → `WebhookDelivery` by `X-GitHub-Delivery` (repeat = no-op,
  a failed one may be redelivered) → events. `installation` created/deleted/suspend/unsuspend,
  `installation_repositories` added/removed (deleted = cascade delete, spec 14; repo changes mark every
  user's access snapshot stale). `pull_request`: every action upserts the PR row; `closed` sets
  merged/closed; opened/synchronize/reopened/ready_for_review → **one Review row per (PR, head SHA)**:
  skipped (draft/bot/disabled/budget, neutral check) or queued + "Revo: reviewing…" check + job.
  A row skipped for draft/bot/disabled/budget is re-evaluated by later events (ready_for_review).
- **Queue:** job id unique per enqueue (a commit can be queued again after its job finished), `deduplication { id: pr key, replace, keepLastIfActive }`
  - `delay = REVIEW_DEBOUNCE_SECONDS`: a push replaces the waiting job; a push during a running review
    runs after it. 3 attempts (1 + 2 retries), exponential backoff. Prefix `REVO_QUEUE_PREFIX` (default `revo`).
- **Worker** (`apps/worker`, `runReviewJob`): loads repo + settings → fetches the PR **live** and reviews
  its current head (queued rows of older commits are deleted, their checks closed as superseded; a
  closed PR drops its queued row) → skip rules again (manual re-runs ignore draft/bot) →
  "reviewing" check → files (+ full content of the selected files) → `reviewChanges` with
  `readFile` at the head SHA → inline comments for blockers/majors in the diff, not repeated across
  pushes (marker on GitHub) → summary comment linking those threads (edited in place, id on
  `PullRequest.summaryCommentId`; the fake engine shows as "Offline test engine (no AI)") →
  check success/failure → saves Review (status, score, label, passed, tokens, cost, duration, files,
  `skippedFiles` paths, notes) and Findings (confirmed with `posted`/`githubCommentId`, rejected with
  `rejectReason`). Tokens and cost **add up** across runs of one commit (budget). Failed attempt:
  row back to `queued` with `error`; last attempt (or a non-retryable error such as a refusal or
  GitHub 404/422): `failed` + neutral check. Links: `${APP_URL}/prs/<PullRequest.id>`.
- **Repo access refresh:** on demand with a 1 h TTL in `~/server/auth/repo-access` (foundation); the
  webhook nulls `User.accessCheckedAt` when an installation's repos change. No worker job for it.
- **Schema changes:** none by agent B.

### Dashboard (agent C)

- **Landing** `app/page.tsx` (public, `components/marketing/`; `robots.txt` allows only `/`). **Pages** (`app/(app)/`): `/overview`
  (`?range=7d|30d|90d`, default `7d`, `history: replace`), `/prs` (filters in the URL: `q, repo, author, state, min, max,
blockers=yes, sort=lastReviewed|score|number, dir, page`; first click on Score sorts lowest first), `/prs/[id]`
  (`?review=<id>` opens an older review; default latest; HTTP 404 from the server page for an unknown or hidden PR),
  `/repos`, `/repos/[id]` (repo page, `components/repo-page/`: breadcrumb `Repos / owner / name ▾` with the repo
  switcher, status line, tabs in the URL `?tab=summary|settings` with `history: push` and manual activation, only the
  active panel mounted; HTTP 404 for an unknown or hidden repo; title `owner/name`, the client adds the tab),
  `/repos/[id]/settings` (redirects to `/repos/[id]?tab=settings`; the browser keeps `#budget`), `/trends`
  (`?range=7d|30d|90d&repo=<id>`). Links to a repo page: `repoPageHref(id, { tab?, range? })`
  (`components/repo-page/repo-href.ts`); Overview and Trends links carry their `range`, other links open the default
  window. Signed-out `/sign-in` is the mini landing. `app/(app)/not-found.tsx` (inside the shell) and the root
  `app/not-found.tsx` say `Page not found`. **No `loading.tsx` above a dynamic route** (it streams a 200 before
  `notFound()` can answer 404): only `overview/loading.tsx` and `trends/loading.tsx`; `/prs` and `/repos` wrap their
  views in `<Suspense>` with `PageHeaderSkeleton`.
- **API** (all `route()`, every query scoped by `access.repoIds()`; other repos answer 404):
  `GET /api/overview?range=` (`schemas/overview.ts`) → `OverviewDto` (spec F4: `range`, `window`, `score {current,
previous, reviews, buckets, days}`, `prsReviewed`, `reviewRuns`, `precision`, `costPerPr`, `month`, `budgetReached`,
  `latestReviews` with `repoId` and `stale`); `GET /api/status` → `AppStatusDto` (`blocked`: `free_limit`,
  `free_paused`, `budget`, `suspended`; `server/modules/status`, drives the `ReviewsBlockedBanner` under the nav on every
  app page, dismissible per session); `GET /api/repos/[id]` → `RepoPageDto` (`types/repo-page.ts`: the `/repos` row
  from `reposService.list([id])`, installation, permission, `canEdit`, threshold, `paidBy`;
  `server/modules/repos/repo-page.service.ts`, hook `useRepoPage(id)` on `qk.repos.detail(id)`); `GET /api/repos` → `ReposDto`; `GET|PATCH /api/repos/[id]/settings`
  (`RepoSettingsBodySchema` = shared patch schema + glob validation; `enabled` goes to `Repo.enabled`) →
  `RepoSettingsPageDto` / `RepoSettingsDto`; `GET /api/prs` (`PullRequestListQuerySchema`) →
  `Paginated<PullRequestSummaryDto>`; `GET /api/prs/filters`; `GET /api/prs/[id]` → `PullRequestDetailDto`
  (reviews newest first, `budget`, `reviewAgain: { allowed, block, reason }`); `POST /api/prs/[id]/review-again`
  (rate limit `reviewAgain`, 202 `{ reviewId, queuedAt }`, 403 without write access on GitHub, 402
  `BUDGET_REACHED`, 409 when not open / disabled / suspended / already queued or running (unless stuck 30 min);
  `queueReview()` with `trigger: 'manual'`); settings `PATCH` needs maintain/admin (403), `GET` returns `canEdit`
  (the form turns view only); `GET /api/reviews/[id]` → `ReviewDetailDto` (confirmed `findings`, `rejected`, `breakdown`,
  `previousScore`, `threshold`); `PUT|DELETE /api/findings/[id]/feedback` (confirmed findings only, 422 otherwise)
  → `FindingFeedbackDto`; `GET /api/trends?range&repo` → `TrendsDto`.
- **AI access (2026-11-22):** `GET /api/accounts` → `AccountsDto` (each visible installation: `aiAccess`, `effective`
  (`effectiveAiAccess`: free | owner | own_key | subscription), `keyHint` (last 4 only, the key never leaves the server),
  `freeTier { used, limit, resetsAt, paused }`, `canEdit`, `updatedAt/By`); `PUT /api/accounts/[id]/anthropic-key
{apiKey}` (rate limit `anthropicKey`, 5 per 10 min) checks the key with one `models.list` call
  (`server/modules/accounts/anthropic-key.ts`, official SDK; refused → 422, no answer → 503, nothing saved), then stores
  it encrypted and switches to `own_key`; `DELETE` removes it (back to free); `PATCH /api/accounts/[id]/ai-access
{aiAccess}` (own_key needs a saved key, subscription needs `REVO_ALLOW_CLAUDE_SUBSCRIPTION`, else 422). Changes need
  **Admin** on at least one of the account's repos (403), other accounts answer 404. UI: "AI access" section at the
  bottom of `/repos` (`#ai-access`, `components/accounts/`). Free tier in the dashboard: settings `PATCH` refuses
  switching to a model outside `FREE_TIER_MODELS` (422; a model saved earlier may stay, the worker clamps it), the form
  shows Opus disabled ("Needs your own API key"); "Review again" is blocked with `free_limit` / `free_paused` (409);
  run details show "Paid by" (`components/pr-detail/paid-by.ts`: queued/skipped → "—"; `ReviewDto.aiSource` when set;
  null with tokens or cost = Free tier (older rows); null with nothing billed = "—", failed before an engine was chosen). Public `/privacy` and `/terms`
  (`components/marketing/legal-page.tsx`, `CONTACT_EMAIL`), landing "Install on GitHub" + free-tier line, `SiteFooter`.
  Tests: `server/modules/accounts/accounts.api.test.ts` (route handlers, revo_test, stubbed session/access/key check),
  `anthropic-key.test.ts` (SDK against the mock's `/anthropic/v1/models`). Offline key checks in a browser: start the web
  app with `ANTHROPIC_BASE_URL=http://localhost:4830/anthropic` (keys starting `sk-ant-mock-` pass).
- **Definitions:** "latest review" = newest `Review.createdAt` of the PR (any status); list score filters and
  blockers use it. Every windowed number uses `resolveWindow(range, now)` (calendar days, today partial) and every
  delta the previous window cut at the same elapsed time ("vs the previous 7 days"); labels and footnotes come from
  `METRICS` (`windowedLabel`: `Average score · 30 days`), and each page ends with a "How these are counted"
  `<details>`. Overview and Trends count the same PRs reviewed, review runs, average score and precision for one
  window; `/repos` and the repo page use the fixed 30-day window (`PRs reviewed · 30 days`, equal to
  `/trends?repo=<id>&range=30d`). Precision = useful ÷ (useful + wrong) votes in the window ("Precision" is votes,
  "Fix rate" is pushes). Spend = `sum(ReviewCost.costUsd)` by `spentAt` since the 1st of the UTC month (`Spent ·
December`, never a 7-day label) vs the budgets of repos that are enabled or have spend; a repo's budget is reached
  when spend ≥ `monthlyBudgetUsd` (so $0 stops at once). Trends: daily for 7d, ISO weeks (Monday,
  `date_trunc('week')`) for 30d/90d; all aggregation is SQL (`$queryRaw`). Money always through `formatMoney`.
- **Pass/fail colour:** every score surface goes through `verdictOf` (`ScoreBadge`/`ScoreDial` `passed`, `blockers`,
  `threshold`; `CheckMark`): a failed check is red with its reason (`Check failed · 1 blocker`, `· below 75`), a
  passing PR is at worst amber. Hero bars under the threshold are `bad`.
- **Reviews in flight:** `ReviewDto.stale` (queued/running untouched 30 min) shows `Stalled`; the PR page polls every
  5 s while a review is in flight, then every 60 s plus on window focus once stalled, and keeps the previous finished
  review on screen with a banner. "Review again" is one `aria-disabled` button with a described reason; merged and
  closed PRs show `Merged PRs are not reviewed again.` instead.
- **Settings tab** (`RepoSettingsTab`, `components/repos/repo-settings-view.tsx`): edits survive leaving
  (`formDrafts['settings:<id>'] = { base, values }`; `restorableDraft` lays only the edited fields over the values
  saved now, and a save PATCHes only the edited fields, so a pause from `/repos` is never undone;
  `Unsaved changes kept from earlier`), `UnsavedChangesGuard` asks before same-origin
  link clicks, tab switches, the repo switcher and ⌘K items (`usePaletteNavigate`); `⌘S` saves.
- **Code:** services in `server/modules/{overview,repos,pull-requests,reviews,findings,trends}`, presenters
  `server/presenters/{repo,review,finding,pull-request}.presenter.ts`, DTOs `types/*.ts`, schemas
  `schemas/{repo-settings,trends}.ts`, client `services/api/*` + `hooks/*`, components
  `components/{overview,prs,pr-detail,repos,trends,dashboard,command}`. `installUrlFor(slug)` in
  `server/modules/repos/install-url.ts`.
- **Tests:** `src/server/modules/dashboard.integration.test.ts` (revo_test, own rows, cleans up; overview v2,
  trends, overview = trends for one window, `/repos` = trends for 30 days), `pull-requests.integration.test.ts`,
  `repos/{repos,repo-page}.integration.test.ts`, `status/status.integration.test.ts`; e2e on seeded `revo_rate`
  (each spec undoes its votes and settings; switches users with `POST /__mock/user`): `dashboard`, `nav` (repo page,
  tabs, switcher, palette), `overview-trends`, `prs`, `repos-settings`, `a11y` (banner, 404, skip link, 44 px hit
  boxes at 390 with touch, one tab stop per chart).
- **Schema changes:** none by agent C.

## Design system — "editorial precision"

Distinct from the user's earlier Raycast/Linear/Dub-like apps: **paper and ink**.
Look at `/dev/kit` (served in dev; in a prod build with `REVO_ENABLE_DEV_KIT=1`). It sets the bar.

- **Colours only through tokens** (`apps/web/src/app/globals.css`, light `:root` + `.dark`); no hex in components.
  - Surfaces: `background` (paper #faf9f6 / ink #121110), `card`, `popover`, `paper-sunken`, `muted`,
    `secondary`, `accent` (hover surface), `border`, `hairline`, `input`, `glass` (nav), `scrim` (overlays).
  - Text: `foreground`, `ink-soft`, `muted-foreground` (AA on every surface).
  - The one accent: `accent-brand` (ultramarine fill, white text), `accent-brand-ink` (accent as text),
    `accent-brand-soft`, `ring`. Use it for the primary action, focus, selection, the active data series.
  - Meaning only: tones `good|warn|bad` (+ `-ink` for text, `-soft` for backgrounds); severities
    `sev-blocker|sev-major|sev-minor` (+ `-ink`, `-soft`); code `code`, `code-highlight`, `code-gutter`;
    diff `diff-add(-ink)`, `diff-del(-ink)`; syntax `code-fg|comment|keyword|string|number|function|type|property|punctuation`
    (AA on `code` and `code-highlight`, used by the Shiki theme in `highlighter.ts`); charts `chart-1` (the accent
    series) and `series-1..6` (categorical: ink, plum, steel, sand, slate, stone; never accent or good/warn/bad),
    `chart-neutral`, `chart-grid`. Shadows: `shadow-card`, `shadow-float`, `shadow-elevated`.
- **Type:** `display` class / `font-display` = Instrument Serif for big numbers and page titles
  (sparingly, large); `font-sans` = Geist for UI; `font-mono` = Geist Mono for files, lines, SHAs,
  costs, metadata. `eyebrow` class = mono uppercase tracked label. `tabular` for aligned numbers.
- **Layout:** no sidebar. Floating pill top nav (`components/layout/top-nav.tsx`), content in
  `page-frame` (max-w-6xl, 16px gutters on phones), `PageHeader` (+ `MetaItem`) on every page,
  bento grids of `StatCard`s, generous whitespace, hairline borders, rounded-3xl cards.
- **Components** (`components/revo/`): `ScoreDial` (sm|md|lg|xl, `score: null` for no score),
  `ScoreBadge`, `ScoreDelta`, `SeverityChip`, `SeverityTally`, `CategoryChip`, `PrStateChip`,
  `ReviewStatusChip`, `CheckChip`, `StatCard` (+ `emphasis` ink tile), `Delta`, `Meter`
  (`kind="budget"` turns warn/bad), `Sparkline`, `CodeSnippet` (Shiki, both themes, line numbers,
  highlighted range), chart theme (`chartAxis`, `chartYAxis`, `chartGrid`, `chartLine`, `chartCursor`,
  `ChartTooltip`, `CHART_COLORS`, `SERIES_COLORS`, `CATEGORY_COLORS`), `tone.ts` class maps.
  `components/shared/`: `EmptyState`, `ErrorState`, `UserAvatar`, `DatePicker`.
  `components/layout/`: `AppShell`, `TopNav`, `CommandMenu` (⌘K; add groups via `extra`),
  `ThemeToggle`, `UserMenu`, `PageHeader`, `MetaItem`, `Providers`. `components/brand/`: `Wordmark`,
  `RevoMark`, `GithubMark` (sign-in button only).
- **shadcn/ui** primitives in `components/ui/` (radix-vega, restyled: pill buttons incl. `variant="accent"`,
  rounded-3xl cards). Change tokens, not primitives, for theming.
- **Icons:** `iconsax-react`, Bulk variant only (postinstall patch makes Bulk + currentColor the default;
  size with classes). Never lucide (ESLint blocks it).
- **Charts:** Recharts with the chart theme: thin 2px lines, dashed recessive horizontal grid, mono ticks,
  one axis, legend for ≥2 series, categories keep their colour (`CATEGORY_COLORS`), tooltips on hover.
- **Motion:** `motion/react`, short and tasteful; `MotionConfig reducedMotion="user"`; CSS respects
  `prefers-reduced-motion`.
- **Rules:** WCAG AA; labelled controls; visible focus; keyboard paths; never `<input type="date|time">`
  (use `DatePicker`); dialogs and sheets fit at 375 px with no sideways scroll (`DialogContent` already
  has `w-[calc(100%-2rem)] grid-cols-[minmax(0,1fr)]`); skeletons in content, spinners only in buttons;
  every list has an empty state and an error state with retry; calm microcopy, no exclamation marks.

## Testing recipes

- **Unit:** Vitest in every package (`pnpm test`). Pure logic is tested offline.
  `packages/db` integration tests use `TEST_DATABASE_URL` (run `pnpm db:test:prepare` first) and clean up
  their rows. `apps/web` unit tests stub `server-only` and get dummy env from `vitest.config.ts`.
- **Fake engine:** `REVO_ENGINE=fake` (default without a key). Same input → same findings, score and
  simulated tokens/cost. Patterns it reports: SQL interpolation, secrets, user id from body, query in a
  loop, swallowed errors, `<=` length loops, discount subtracted after tax, `Math.random` tokens,
  unchecked `JSON.parse`, local-time dates, missing tests for new exported functions; it rejects
  `parseInt` without radix and non-null `.find()!` (so "rejected by verification" has data).
- **Mock GitHub (4830):** OAuth authorize/token (incl. refresh), `/user`, `/user/emails`,
  `/user/installations`, `/user/installations/:id/repositories`, `/avatars/:login.svg`, `/health`.
  `POST /__mock/user` with `login=jonas-weber` makes the next sign-in that user (access to
  `northwind-labs/storefront` only); default `maya-chen` (all three repos).
  **GitHub App side** (`src/routes/app.ts`, state in `src/app-state.ts`, app id `MOCK_APP_ID = 1`, any RSA
  key): `POST /app/installations/:id/access_tokens`, `GET /repos/:o/:r/pulls/:n`, `…/pulls/:n/files`,
  `GET /repos/:o/:r/contents/:path?ref=`, `POST|PATCH …/check-runs`, `GET …/commits/:sha/check-runs`,
  `GET|POST …/issues/:n/comments`, `PATCH …/issues/comments/:id`, `GET …/pulls/:n/comments`,
  `POST …/pulls/:n/reviews` (422 when a line is not in the diff), `GET …/reviews/:id/comments`.
  The demo installation (northwind-labs, 3 repos) exists at start; mock PR numbers start at 1000.
  **Test hooks** (`src/routes/app-debug.ts`, each sends the signed webhook to `MOCK_WEBHOOK_URL` or
  `APP_URL/api/github/webhook`, secret `GITHUB_WEBHOOK_SECRET` from `.env`): `POST /__mock/webhook
{url, secret}`, `POST /__mock/installations {id, login, repos:[{id,name}]}`,
  `POST /__mock/installations/:id/{install|uninstall|suspend|unsuspend}`,
  `POST /__mock/installations/:id/repositories {add, remove}`, `POST /__mock/repos/:o/:r/pulls
{title, body?, author?, authorType?, draft?, files:[{path, after, before?}]}`,
  `POST …/pulls/:n/commits {files}` (synchronize), `…/close {merge}`, `…/reopen`, `…/ready`,
  `GET …/pulls/:n/activity` (checks, comments, reviews), `GET /__mock/deliveries`.
  In-process: `createMockGithubServer()` returns `{ server, state, app }`; `app.openPull()`,
  `app.pushCommit()`, `app.pullRequestEvent()`, `app.webhookRequest()` build the same data.
  **User side follows the App state:** `/user/installations` and `…/repositories` list the App installations a
  user can see (demo installation: `DEMO_ACCESS`; others: `members`, default `maya-chen`; pass
  `members: [login]` to `POST /__mock/installations`). Webhook delivery ids are random GUIDs (Revo stores
  them, so they must stay unique across mock restarts).
  **Failing Claude API** (`src/routes/anthropic.ts`): `POST /anthropic/v1/messages` always errors
  (`POST /__mock/anthropic {status}`: 401 default, 429, 500, 529). Worker with `REVO_ENGINE=claude
ANTHROPIC_BASE_URL=http://localhost:4830/anthropic` → "Revo couldn't review this PR".
  **App manifest flow** (`src/routes/manifest.ts`): `POST /settings/apps/new` and
  `/organizations/:org/settings/apps/new` (redirect with code + state), `POST /app-manifests/:code/conversions`
  (one use). `GITHUB_WEB_URL=http://localhost:4830 GITHUB_API_URL=http://localhost:4830 pnpm github:app --url …`.
- **Pipeline end to end locally:** `.env` has `GITHUB_APP_ID=1` and a dev key. Start the mock, the web
  app and `pnpm --filter @revo/worker dev` with `REVIEW_DEBOUNCE_SECONDS=3`, then
  `POST /__mock/installations` and `POST /__mock/repos/<owner>/<repo>/pulls`: the check, the summary
  comment and the inline comments appear in `GET …/activity`. Integration tests: `apps/web`
  `src/server/modules/github/webhook.test.ts` (revo_test + Redis db 7 with a random prefix + in-process
  mock), `apps/worker/test/{review-job,queue}.test.ts` (same; run serially).
- **Sign in during tests:** start the mock, run web with `GITHUB_OAUTH_BASE_URL`/`GITHUB_API_URL` at
  4830 (a production build also needs `REVO_TEST_MODE=1`), click "Sign in with GitHub". The root `.env` may point
  sign-in at the real github.com: `playwright.config.ts` forces both to the mock, but a `next start` you run yourself
  (browser checks, `screens.mjs`) needs `GITHUB_OAUTH_BASE_URL=http://localhost:4830 GITHUB_API_URL=http://localhost:4830`
  on its command line, or "Sign in with GitHub" leaves for github.com (add `GITHUB_APP_ID=1` when the page must reach the
  mock App). Seeded users have no token; the mock sign-in stores an encrypted one and
  refreshes `RepoAccess`.
- **E2E:** `apps/web/playwright.config.ts` (Chrome channel, headless; runs on `E2E_DATABASE_URL`, default
  `revo_rate`, and throws for any database outside the seed guard's `SCRATCH_DATABASES`; sets `DATABASE_URL`, `REVO_QUEUE_PREFIX ??= revo-e2e`,
  `REVO_OWNER_ACCOUNTS=northwind-labs`, `GITHUB_OAUTH_BASE_URL`/`GITHUB_API_URL` = the mock and the mock App (`GITHUB_APP_ID=1`, a
  throwaway key) for everything it starts; always starts its own `next start` on the
  port of `PLAYWRIGHT_BASE_URL` (default 3831, `reuseExistingServer: false`: a taken port fails the run) with
  `REVIEW_DEBOUNCE_SECONDS=2`, `APP_URL` and webhooks to it; reuses a running mock on 4830). The pipeline spec and
  BullMQ need Redis on 6379. Specs: `auth`, `dashboard` (seeded revo_rate; counts 42 PRs), `nav`, `overview-trends`,
  `prs`, `repos-settings`, `a11y`, `design-kit`, `pipeline` (the whole product: own
  installation with a random id, spawns its own worker through `e2e/support/services.ts` `startWorker()`,
  swaps to a failing Claude API, uninstalls at the end, even on failure), `claude` (skipped unless
  `REVO_E2E_CLAUDE=1` + a key). Helpers: `e2e/support/{services,pull-request}.ts`. One command:
  `pnpm test:e2e`. Never use the Playwright MCP browser tools.
- **Repo access refresh:** `src/server/auth/repo-access.test.ts` (revo_test + in-process mock): fresh
  snapshot kept for an hour, refreshed after, refresh token used when the 8-hour token expired, roles
  stored, **fails closed** when GitHub rejects the token (rows and tokens deleted, 401; pages redirect to
  `/sign-in?reauth=1`), last snapshot kept ≤ 24 h only while GitHub is unreachable (then 503), one refresh
  shared by concurrent requests.
- **Screenshots:** `node apps/web/scripts/screens.mjs --base http://localhost:<port> --out <scratch dir>
--pages /overview,/prs,… [--viewports 1440,390] [--schemes light,dark] [--no-sign-in]` signs in through
  the mock, saves full-page PNGs at 1440×900, 1280×800, 768×1024, 390×844 in light and dark, checks
  375×740 for overflow, prints console errors and `scrollWidth > innerWidth` (exit 1 on any). Output in
  your scratch folder, never the repo; look at every image.

## Integration and deployment (integration agent, 2026-11-21)

- **Docker:** `apps/web/Dockerfile`, `apps/worker/Dockerfile`, `packages/db/Dockerfile` all start with
  `turbo prune <pkg> --docker` (pruned lockfile, `pnpm install --frozen-lockfile`), build, and run as a non-root
  user. Web: Next standalone (~63 MB app). Worker: tsup bundle (the `@revo/*` packages are inlined, so they are
  **devDependencies** of `@revo/worker`) + `pnpm deploy --prod --ignore-scripts --config.auto-install-peers=false`.
  Migrate: `prisma migrate deploy`. Each Dockerfile's steps were run by hand outside Docker; Docker itself is not
  installed here.
- **Compose:** Traefik (Let's Encrypt HTTP challenge, ping healthcheck, HSTS), Postgres 17, Redis 8 (AOF,
  noeviction), one-shot `migrate` that web and worker wait for, healthchecks and `restart: unless-stopped`
  everywhere, networks `revo_edge` (Traefik ↔ web) and `revo_backend`, log rotation, per-service secret scoping
  (web gets no Claude key; worker gets no sign-in secrets). Validated against the Compose JSON schema.
- **Worker heartbeat:** `apps/worker/src/heartbeat.ts` touches `$TMPDIR/revo-worker.heartbeat` every 15 s while
  BullMQ runs and Postgres answers; the container healthcheck reads its age. The worker warns when it runs
  the fake engine in production; an empty `REVO_ENGINE` means "unset".
- **GitHub App manifest:** `packages/github/src/manifest.ts` (`buildAppManifest`, `manifestFormAction`,
  `convertManifestCode`, `credentialsEnvBlock`; spec 6 permissions and events) and the CLI
  `packages/github/src/cli/create-app.ts` (`pnpm github:app`, local page on :3832, writes `.env.github-app`).
- **Docs:** `README.md` (screenshots in `docs/screenshots/`), `DEPLOY.md` (EC2 step by step).

## Repo insights, wave 1 foundations (W1-0, 2026-12-10)

Spec: `docs/specs/repo-insights.md` (§0 data safety, §D shared definitions, §9 work packages).

### Data safety

- `revo_dev` holds the user's real data: never seed it, never run e2e or browser checks on it, never
  `migrate dev|deploy|reset` it (no bare `prisma migrate …`, no `pnpm db:migrate`/`db:deploy`/`db:reset`:
  `db:reset` now runs `scripts/assert-seed-target.ts` first, so it refuses non-scratch databases, but agents still never run it). Before the
  first edit of a wave: `lsof -nP -iTCP:3830 -sTCP:LISTEN; pgrep -fl 'apps/worker|@revo/worker'` must print
  nothing (else the user stops `pnpm dev`).
- **Seed guard** `packages/db/src/seed-guard.ts`: `SCRATCH_DATABASES` (`revo_rate`, `revo_test`, `revo_shots`),
  `databaseName(url)`, `seedRefusal(url, allow)` (pure), `assertSeedTarget(url, allow = REVO_SEED_ALLOW)`
  (prints `Refusing to seed <name>: …` and exits 1), called first in `prisma/seed/index.ts`. A newcomer's own
  fresh database: `REVO_SEED_ALLOW=<name>`. Agents never set it.
- **Scratch migrations** `packages/db/scripts/migrate-scratch.mjs`: needs `E2E_DATABASE_URL` naming one of
  the scratch databases (its own `SCRATCH_DATABASES` copy, checked equal by `test/seed-guard.test.ts`; no
  `REVO_SEED_ALLOW`), refuses anything else before any Prisma call, prints `prisma migrate status` and the
  name, then `prisma migrate deploy`.
  ```sh
  export R=postgresql://user@localhost:5433/revo_rate
  E2E_DATABASE_URL=$R node packages/db/scripts/migrate-scratch.mjs
  DATABASE_URL=$R npx -y pnpm@10.34.9 db:seed
  ```
- Browser checks, screenshots and e2e use `revo_rate` (env vars win over the root `.env`). **Web lock:**
  anything that runs `next build`/`next typegen`/`next start`/Playwright holds `mkdir /tmp/revo-web.lock`
  (owner line `<package> <port> <ISO time>` in `/tmp/revo-web.lock/owner`, released with `rm -rf`, stale
  after 20 min with no listener on its port).

### Shared definitions (`@revo/shared`)

- **Windows** (`windows.ts`): `INSIGHT_RANGES` (`7d|30d|90d`), `InsightRange`, `RANGE_DAYS`, `RANGE_LABELS`
  (`7 days`…), `resolveWindow(range, now?)` → `{ range, days, from (UTC midnight, today = day N), to = now,
previousFrom, previousTo (same length, cut at the same elapsed time), bucket: day (7d) | week (30d/90d) }`.
  Every windowed number and every delta uses it; `from` equals `windowStart(days, now)` of `lib/time-buckets`.
- **Glossary** (`metric-labels.ts`): `METRICS[key].{label, unit, definition}` for `avgScore`, `prsReviewed`,
  `reviewRuns`, `precision`, `costPerPr`, `spentMonth` (`MetricKey`); `windowedLabel(key, range)` →
  `Average score · 30 days`. "Precision" = votes, "Fix rate" = pushes.
- **Verdict** (`verdict.ts`): `verdictOf({ score, passed, checkPassed?, blockers?, threshold? })` →
  `{ tone: Tone | 'none', failed, reason: blocker|score|custom_check|null, label }`. A failed check is red
  (`Check failed · 1 blocker`, `Check failed · below 75`, `Check failed`); a passing PR is at worst amber with
  the GitHub words; a failed custom check keeps the score tone with `failed` (render the label and
  `CheckMark` in `bad-ink`). `CHECK_FAILED_TEXT`, `NO_SCORE_TEXT`.
- **Formatting** (`format.ts`, re-exported by `~/lib/format`): `formatMoney` (`$0.00`, `<$0.01`, `$1,204.50`;
  every new money display), `formatPercentValue(ratio)` (`"87"`, render `%` at full size),
  `formatHours` (`<1 h`, `5 h`, `2.5 d`). `formatUsd` stays for old code only.
- **Freshness:** `ReviewDto.updatedAt` + `ReviewDto.stale`, `PullRequestSummaryDto.latestReview.stale`;
  presenters `presentReview(r, now = new Date())` and `presentPullRequestSummary(p, now = new Date())` compute
  it with `isStaleInFlight` (pass one `now` when presenting a list; never `rows.map(presentReview)`, which
  passes the index as `now`).

### Web foundations

- **Chart primitives** `~/components/revo/charts` (use them for every chart; no `monotone`, no `connectNulls`):
  - `ChartFrame({ label, summary, table, height, legend?, summaryClassName?, children: (activeIndex) => … })`:
    one tab stop (`role="group"`, named, described by the visible summary), tabindex neutralised inside,
    ArrowLeft/Right/Home/End move over the points and show the tooltip, a polite live line reads the table
    row (`rowText`), Escape clears; `ChartTable = { caption, columns: { key, label, named? }[], rows }` as an
    sr-only table (one row per point, chart order).
  - `TimeSeriesChart({ label, summary, data: TimeSeriesPoint[] ({ date: 'YYYY-MM-DD', …number|null }), series:
{ key, label, color?, countKey?, href? }[], yAxis: 'score'|'percent' (ratios 0–1)|'zero', bucket?,
valueFormat?, countLabel?(n, point, key), lowCount = 3, threshold?, area?, height?, emptyText? })`: straight
    lines, gaps on null, dots (faded under `lowCount`), `Fails below N` line, legend (links) from 2 series.
  - `BarSeriesChart({ label, summary, data, bars: { key, label, color?, stackId?, href? }[], xKey = 'date',
bucket?, xFormat?(v, 'tick'|'long'), valueFormat?, countKey?, countLabel?, labels?, threshold?: { value,
label }, height? })`: from 0 to a nice max, totals on stacks, 1 px stub for 0.
  - `ScoreBars({ buckets: { date, avgScore, reviews }[], threshold, bucket, surface: 'raised'|'card', height?,
label?, span? })`: hero bars 0–100, values on top, `—` + dashed stub without reviews, under-threshold bars `bad`,
    summary from `scoreBarsSummary(buckets, bucket, span?)` (`span` = the window, `30 days`; pass it). Narrow
    bars (14 weeks on a phone) label every n-th bar from the newest (`labelStep`, `isLabelled` in `ticks.ts`).
    `raised` = the `StatCard emphasis` tile.
  - Helpers: `niceTicks(min, max, maxTicks = 5)`, `scoreAxis(values, threshold)`, `tickDate`, `pointDate`
    (`Tue Dec 9`, `Week of Nov 24`), `barDate` (`Fri 5`), `pointValue`, `formatScoreValue`.
  - `chart-theme.tsx` adds `chartLinear`, `failLine(value)`, `ChartTooltip` `formatValue(v, name, key, point)`,
    `formatDetail(key, point)`, `footer(point)`, rows with `tooltipType="none"` hidden. `chartLine` is legacy.
    `ChartLegend` items take `href`. `Sparkline` takes `(number | null)[]` (gaps), linear.
- **Score surfaces:** `ScoreBadge` and `ScoreDial` take `passed?`, `checkPassed?`, `blockers?`, `threshold?`
  (without them: score-only look as before); `ScoreDial responsiveSize={{ base, sm }}` = one dial that
  resizes at `sm` (box in CSS, one face drawn for the matching size with `useMediaQuery(SM_UP)` from
  `~/hooks/use-media-query`). The PR header passes `threshold` only for a review created after
  `PullRequestDetailDto.thresholdSince` (settings `updatedAt`): reviews do not store the threshold they ran with. `scoreVisual(score, props)` in `tone.ts`. `CheckMark({ passed })` (16 px, sr text, null →
  nothing) and `ReviewStatusChip stale` (`Stalled`, warn, no ping) in `chips.tsx`. `StatCard` label is 13 px
  sentence case (states its window), `definition` (label tooltip), `unitSize: 'full'` (`89%`), dark
  `emphasis` is a raised card with an accent border. `Delta` keeps its number on one line.
- **Layout:** `Breadcrumb({ items: { label, href? }[] })` (`components/layout/breadcrumb.tsx`), `PageHeader
breadcrumb` (replaces the eyebrow), `PageHeaderSkeleton`, `MetaItem` label 12 px sans, `AppShell banner`
  (under the nav), `main#content tabIndex={-1}` (focus target after ⌘K and the skip link).
- **Primitives:** `Table fade label` (right-edge fade while it scrolls; a focusable named region only while it
  overflows) and `useOverflowFade()` (`components/ui/table.tsx`, also used by `CodeSnippet`); `TableHead` is
  12 px sans. `hit-area` on `ToggleGroupItem`, `Toggle`, every `Button` size but `lg` (already 44 px),
  breadcrumb links, legend links and the code copy button; `Switch` grows its own `after:` area on coarse pointers.
- **CSS** (`globals.css`): `tablet:` / `max-tablet:` (900 px, `--breakpoint-tablet`); utilities `hit-area`
  (44 px `::before` on coarse pointers; `position: relative` sits in the base layer so `absolute` wins; never
  on the switch, tabs (use `pointer-coarse:min-h-11`) or row-overlay links), `icon-crisp` (Bulk secondary layer
  at .7: for line icons such as `SearchNormal1`; not for mark-on-shape icons like `TickCircle`),
  `overflow-fade`. Tokens: light `--glass` .86, light `--input` #979084 (≥ 3:1 on card and background), dark
  `--card` #1d1c1a and `--popover` #22201e.
- **UI store** (`store/ui.store.ts`): `dirtyForms` + `setFormDirty(key, dirty)` + `hasUnsavedChanges()` (one
  key per form: `settings:<repoId>`, `digest:<repoId>`), `formDrafts` + `setFormDraft(key, values | null)`
  (memory only), `pendingNavigation` + `setPendingNavigation(fn | null)` (the unsaved-changes dialog runs it),
  `lastPrListSearch` (default `/prs`) + `setLastPrListSearch(s)` (ignores anything but `/prs` or `/prs?…`;
  `isPrListPath`).
- **Query keys:** `qk.overview(range?)` (`['overview', range]`; no argument = the `['overview']` prefix),
  `qk.status()`, `qk.repos.detail(id)` (`['repos', id, 'detail']`).
- `/dev/kit` shows all of the above (sections 01, 02, 05, 06, 11).

### How a wave runs (spec §0, §9)

- First package alone (shared contracts), then the parallel packages in **two phases**: phase 1 all at once (code,
  typecheck, lint, unit and integration tests; no `next build`, no browser), phase 2 one package at a time under the
  web lock on its own port (e2e spec + screenshots, fixes only in its own files). The last package runs alone: old
  spec selectors, cross-package fixes, the whole suite, the full screenshot matrix, this file and `README.md`.
- Only the first and the last package edit this file; the others hand their log lines over in their reports.

## Shared changes log

Append one line per change to shared files: `date · agent · file · what · why`.

- 2026-11-21 · foundation · everything above · initial foundation.
- 2026-11-21 · C · `apps/web/src/components/layout/app-shell.tsx` · optional `commandExtra` prop passed to `CommandMenu extra` · ⌘K PR/repo search from `(app)/layout.tsx`.
- 2026-11-21 · C · `apps/web/src/lib/query-keys.ts` · added `qk.prs.filters()` · PR list filter options.
- 2026-11-21 · C · `apps/web/src/lib/{metrics,time-buckets,markdown}.ts` (new, tested) · `precisionRate`, `mean`, `roundTo`, `delta`, `trendDirection`, `scoreAxisFloor`; UTC day/week buckets matching Postgres `date_trunc` (`bucketStart`, `bucketKeys`, `windowStart`, `fillBuckets`, `formatBucket`); safe Markdown subset parser for finding suggestions (`parseMarkdown`, `parseInline`) · dashboard aggregation and rendering.
- 2026-11-21 · A · `.prettierignore` · added `eval/demo-repo` · eval patches are made against the demo repo's exact bytes; formatting it would break them.
- 2026-11-21 · A · `packages/review` contract · Claude engine, errors, `readFile` related files, `too_large` skip, exact `costUsd` (see "Claude engine and context" above) · additive; no shared package or schema changed.
- 2026-11-21 · B · `packages/shared/src/jobs.ts` · `reviewJobAddOptions` deduplication is now `{ id, replace: true, keepLastIfActive: true }` (was `ttl`/`extend`) · same meaning (debounce per PR), plus a push during a running review is kept and runs after it instead of being dropped.
- 2026-11-21 · B · `apps/web/src/server/config/env.ts` · added optional `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `REVO_QUEUE_PREFIX` · webhook creates check runs as the app; tests use a throwaway queue prefix.
- 2026-11-21 · B · `packages/db/src/budget.ts` (new) + export · `repoMonthSpendUsd(prisma, repoId, now?)` · budget checks in the webhook, "Review again" and the worker (dashboard may reuse it).
- 2026-11-21 · B · `apps/web/next.config.ts` · `@revo/github` in `transpilePackages` · webhook route imports it.
- 2026-11-21 · B · `apps/web/package.json` · dep `@revo/github`, devDep `@revo/mock-github`; `apps/worker` devDep `@revo/mock-github`; `tools/mock-github` devDep `@revo/shared` · webhook code and integration tests.
- 2026-11-21 · B · `tools/mock-github/src/{router,server,main}.ts` · router: `:param*` wildcard, URL-decoded params, handler errors → GitHub-style JSON; server registers the App + debug routes and returns `app`; main loads the root `.env` and sets the webhook target · GitHub App mock.
- 2026-11-21 · B · `.env.example` · `REVO_QUEUE_PREFIX`, `MOCK_WEBHOOK_URL`, mock app id/key note; local `.env` got `GITHUB_APP_ID=1` + a generated dev RSA key · local pipeline runs against the mock.
- 2026-11-21 · B · `apps/web/Dockerfile`, `apps/worker/Dockerfile`, `docker-compose.yml` · copy the new workspace manifests; worker `stop_grace_period: 2m` · not run (no Docker here).
- 2026-11-21 · integration · `apps/web/src/server/modules/pull-requests/pull-requests.service.ts`, `types/pull-request.ts` · "Review again" calls `queueReview()` (row queued + immediate check) and returns `{ reviewId, queuedAt }`; removed the duplicate `server/modules/reviews/enqueue.ts` (its test now calls the service) · one implementation, the page shows "Queued" at once.
- 2026-11-21 · integration · `apps/web/src/server/auth/repo-access.ts` · concurrent stale-access refreshes for one user share one GitHub round trip (+ integration test) · a page load fires several API calls at once.
- 2026-11-21 · integration · `tools/mock-github` · user routes read the App state (new installations visible to `members`), random webhook delivery ids, failing Claude API stand-in, App manifest flow · end-to-end tests of install, failure and registration.
- 2026-11-21 · integration · `apps/worker` · `@revo/*` moved to devDependencies (bundled by tsup), heartbeat + healthcheck, empty `REVO_ENGINE` = unset, warning for fake engine in production · small production image, container health.
- 2026-11-21 · integration · `packages/github` · `manifest.ts` + `cli/create-app.ts` + `app:create` script (devDep `tsx`) · GitHub App registration from a manifest.
- 2026-11-21 · integration · root · `package.json` scripts `setup:local`, `test:e2e`, `test:claude`, `github:app`; `scripts/setup-local-env.mjs`; `.env.example` rewritten (documented, production-safe `REVO_ENGINE`); `docker-compose.yml` and the three Dockerfiles rewritten; `README.md`, `DEPLOY.md`, `docs/screenshots/` · deployment and docs (spec scope 7).
- 2026-11-21 · integration · `apps/web/playwright.config.ts`, `apps/web/e2e/{pipeline,claude}.spec.ts`, `e2e/support/*` · product-flow e2e and the opt-in real-Claude run.
- 2026-11-21 · fix (review findings) · `packages/shared` · `glob.ts` (linear glob engine + `globError`), `REPO_PERMISSIONS`/`repoPermissionFrom`/`canEditRepoSettings`/`canRequestReview`, `REVIEW_STALE_AFTER_MS`/`isStaleInFlight`, `reviewJobId(p, nonce)` now unique per enqueue + `reviewJobIdPrefix`, `API_ERROR_CODES` + `PAYLOAD_TOO_LARGE`, `ReviewDto.cacheWriteTokens` · ReDoS, permissions, lost jobs, body limit, token accounting.
- 2026-11-21 · fix · `packages/db` · migration `fix_access_costs`: `RepoPermission` enum + `RepoAccess.permission`, `Review.cacheWriteTokens`, `ReviewCost` ledger (backfilled), access snapshots marked stale; `repoMonthSpendUsd` sums the ledger by `spentAt`; `reviewCostEntry`, `pruneWebhookDeliveries` (30 days); seed: per-finding "Wrong" notes, ledger rows, realistic cache usage, demo roles (`DEMO_PERMISSION`: Maya admin, Jonas read) · budget by spend date, explainable tokens, coherent demo data.
- 2026-11-21 · fix · `apps/web/src/server/{auth,http}` · repo access fails closed (`revokeAccess`, 401, 503 after 24 h), `needsGithubSignIn`, `repoPermission`, `AccessScope.permission`; `http/body.ts` bounded body reads (webhook 25 MB, JSON 256 KB) used by `route()` and the webhook; `lib/safe-callback.ts` (sign-in return path by origin) · security review.
- 2026-11-21 · fix · `apps/web/src/components/{ui,revo,shared}`, `globals.css` · `Slider` `thumbLabel`/`thumbValueText`; `Sparkline` inert; `SeverityTally` sr-only text (`severityCountsText`); `StatCard` one-line eyebrow; Shiki theme from `--code-*` tokens (`tokenStyle`), `CodeSnippet` scroll region focusable; `series-1..6` replace `chart-2..6`; `thresholdLine()` · a11y and chart colour findings.
- 2026-11-21 · fix · root `turbo.json` · check/build tasks also depend on the package's own `db:generate` · `pnpm check` raced Prisma generation in parallel.
- 2026-11-21 · fix · `tools/mock-github` · `GET /app`, comment authors (+ `POST /__mock/repos/:o/:r/pulls/:n/comments`, 403 when the App edits someone else's comment), failure injection (`app.failNext`, `POST /__mock/fail {method,path,status,times}`), repo `permissions` per user · tests of forged markers, GitHub outages and roles.
- 2026-11-21 · user request · `packages/github` (`summary.ts`, `checks.ts` partial title, `inline.ts` `safeText` CommonMark-correct spans, fenced blocks, reference images/definitions, lone CR), `apps/worker` (`publish.ts` `SummaryContext`, `job.ts` inline comments before the summary) · richer, self-sufficient PR comment.
- 2026-11-22 · user request · `packages/shared` (`REVIEW_LIMITS` 10k lines / 100 files / 400k tokens, `maxUsageFiles`, `maxUsageSearches`), `packages/review` (`usages.ts`, `ChangedFile.sinceLastReview`, `RelatedFile.reason`, `ReviewInput.searchUsages`, `SkippedFileReason` `token_budget`, prompt, scaled `max_tokens`), `packages/github` (`compareCommits`, `searchCodePaths`, `token_budget` wording), `apps/worker` (`lastReviewedSha`, `markRecent`, `codeSearcher`), `tools/mock-github` (compare, `/search/code`, `mergeCommits`) · large PRs reviewed in full, new pushes looked at first, renamed fields checked against their users.
- 2026-11-22 · user request · `apps/web` · public landing page at `/` (`components/marketing/`, `constants/site.ts`), overview moved to `/overview` (nav, proxy, `DEFAULT_AFTER_SIGN_IN`, e2e), `ScoreDial` hydrates the same with reduced motion · landing page for the open-source release.
- 2026-11-22 · user request · `packages/review` (`callers.ts`, `callerNote`, prompt), `packages/shared` (`maxCallerFiles`, `maxCallerSearches`), `packages/github` (`searchCodePaths` takes module names, exact phrase), `tools/mock-github` (quoted search) · a changed function's callers outside the PR are reviewed with it (the CSV header bug was dismissed without them).
- 2026-11-22 · user request · `apps/web` (`src/instrumentation-client.ts`, `next.config.ts` `/ingest` rewrites, proxy matcher skips `ingest`, Dockerfile build args), `.github/workflows/deploy.yml` (`vars.NEXT_PUBLIC_POSTHOG_KEY`), `.env.example` · optional PostHog analytics like the portfolio: anonymous, no session recordings, no element text or attributes, query strings stripped from URLs.
- 2026-11-22 · AI access (data + worker) · `packages/shared` · `ai-access.ts` (`AI_ACCESS`, `AI_SOURCES` + labels, `FREE_TIER_MODELS`, `freeTierModel()` clamp + note, `DEFAULT_FREE_*`, `parseOwnerAccounts`, `isOwnerAccount`, `startOfNextUtcMonth`, `formatUtcDate`, `freeLimitText`, `FREE_PAUSED_TEXT`, `freeTierUsageText`, `accountKeyRefusedText`, `SUBSCRIPTION_TERMS_NOTE`), `SKIP_REASONS` + `free_limit`/`free_paused` (+ labels), Node-only subpath `@revo/shared/secret-box` (`createSecretBox`, `hasSecretKeyMaterial`, `secretHint`; the AES-GCM scheme moved from the web app, same format and key derivation) · who pays for Claude per account; the worker decrypts accounts' keys.
- 2026-11-22 · AI access · `packages/db` · migration `ai_access`: enums `AiAccess`, `AiSource`; `Installation.{aiAccess, anthropicKeyEnc, anthropicKeyHint, aiAccessUpdatedAt, aiAccessUpdatedBy}`; `Review.aiSource`, `ReviewCost.aiSource` (null = revo); `SkipReason` + `free_limit`, `free_paused`; `reviewCostEntry({ aiSource })`; `free-tier.ts` `accountFreeReviewsUsed` (ledger rows paid by Revo this UTC month: every billed run, "Review again" and billed failed attempts included), `freeTierSpendUsd(prisma, owners)` (global, owners excluded), `freeTierUsage()` for the dashboard meter; enum parity · free tier counters.
- 2026-11-22 · AI access · `packages/github` · `skippedCheck(reason, { accountLogin, resetsAt })` texts for the free skips, `SkipDetail`; `REEVALUATED_SKIP_REASONS` + `free_limit`/`free_paused` (a new month or an own key lifts them); `SummaryInput.paidBy` (footer "on Revo's free tier (3 of 20 reviews this month)") · neutral checks that say what to do.
- 2026-11-22 · AI access · `apps/worker` · `review/ai-access.ts` `chooseEngine()` (own key → `accountEngine(key)`, aiSource `account`, a key that cannot be decrypted or a 401 fails at once with "The Anthropic API key saved for <login> was refused…"; subscription only with `REVO_ALLOW_CLAUDE_SUBSCRIPTION` and `ReviewDeps.subscriptionEngine`, else free with a warning; owners: host key, no limits; free: per-account and global limits → `free_limit`/`free_paused` skips, Opus → Sonnet + note); `ReviewDeps.{accountEngine, subscriptionEngine?, ai}`; `engines.ts` `createAccountEngines` (cached by key hash; fake with `REVO_ENGINE=fake`); env knobs + `TOKEN_ENCRYPTION_KEY`/`AUTH_SECRET`; aiSource stored on Review and ReviewCost · per-account payer. An explicit own key or subscription wins over owner status.
- 2026-11-22 · AI access · `apps/web` (`server/security/crypto.ts` uses the shared secret box; `server/config/env.ts` + the AI knobs and `CONTACT_EMAIL`; `review-state.tsx` free skip texts), `docker-compose.yml` + `deploy/ec2/docker-compose.yml` (worker keeps `TOKEN_ENCRYPTION_KEY`/`AUTH_SECRET`, still no `GITHUB_CLIENT_SECRET`), `.env.example`, `deploy/ec2/{.env.example,README.md}` · same key on both sides, documented knobs.
- 2026-11-22 · AI access (subscription engine) · `packages/review` (`engines/claude-subscription.ts`, exported from `@revo/review/node`; `SUBSCRIPTION_ERROR_MESSAGES`; `review:local --engine claude-subscription`; dependency `@anthropic-ai/claude-agent-sdk`), `apps/worker` (`engines.ts` `createSubscriptionEngine` (fake with `REVO_ENGINE=fake`), passed as `subscriptionEngine` when `REVO_ALLOW_CLAUDE_SUBSCRIPTION` is on; `describeFailure(…, { subscription })`; the SDK is a devDependency and tsup `external`, so it is loaded from node_modules and left out of the Docker image), `.env.example`, `deploy/ec2/README.md` · accounts set to the Claude subscription review through Claude Code on the owner's machine.
- 2026-11-22 · AI access (web) · `packages/shared` (`effectiveAiAccess`, `EffectiveAiAccess`, `EFFECTIVE_AI_ACCESS_LABELS`, `modelAllowedFor`, `maskedKey`; `ReviewDto.aiSource`), `apps/web/src/server/config/env.ts` (`ANTHROPIC_BASE_URL`, honoured like the GitHub overrides; the localhost override now allows one path segment), `server/http/rate-limit.ts` (`RATE_LIMITS.anthropicKey`), `lib/query-keys.ts` (`qk.accounts()`), `proxy.ts` (`/privacy`, `/terms` public), `public/robots.txt`, `apps/web/package.json` (dep `@anthropic-ai/sdk`), `tools/mock-github` (`GET /anthropic/v1/models`, `MOCK_VALID_KEY_PREFIX`) · accounts choose who pays in the dashboard; keys checked with Anthropic before saving; legal pages for the public launch.
- 2026-11-22 · AI access (web) · `.env.example`, `deploy/ec2/README.md` · key check needs outbound HTTPS from web, Admin-only changes, `CONTACT_EMAIL`, making the GitHub App public, offline key checks with the mock.
- 2026-11-22 · AI access (review fixes) · `packages/db` (migration `ai_access_ledger`: `Installation.accountGithubId`, `FreeTierUsage` ledger with no foreign keys + backfill of last and this month; `free-tier.ts` counts the ledger by GitHub account plus in-flight free runs, `freeTierUsageEntry`, `lockFreeTierAccount`, `pruneFreeTierUsage`; seed wipes and fills it; fixture `DEMO_INSTALLATION.accountGithubId`), `packages/github` (`AccountSchema.id`), `apps/web` (`upsertInstallation` stores `accountGithubId`; `freeTierState(account)`; `#ai-access` on an always-rendered wrapper + scroll after load; subscription terms note beside the option; `paidBy` helper; privacy page lists PR description, avatar, feedback note and the kept usage counter), `apps/worker` (engine choice + `markRunning` in one locked transaction, ledger rows in `saveDone`/`markAttemptFailed`, `markSkipped` clears `aiSource`, ledger prune), `tools/mock-github` (demo account id from the fixture) · uninstalling, removing or moving a repo no longer resets the free quota or the global cap; parallel jobs cannot pass the quota.
- 2026-11-23 · user request · `apps/web` (`server/auth/actions.ts` `signInWithGithub`; landing hero, header and footer submit it instead of linking to `/sign-in`; `/sign-in` is now a small card that keeps `callbackUrl`, Auth.js errors and the re-auth notice; sign-out goes to `/`; e2e `auth.spec.ts`) · one click from the landing page to GitHub, no repeated marketing page.
- 2026-11-23 · user request · `packages/shared` (`FindingSchema.replacement`, `VerificationSchema.replacementSafe`, `REPLACEMENT_MAX_CHARS`/`_LINES`, `FEEDBACK_SOURCES`, `FINDING_RESOLUTIONS`; `FeedbackDto.source`; `FindingDto.{feedbackFrom, replacement, openSince, resolution, resolvedSha}`), `packages/db` (migration `one_click_fixes_github_feedback_tracking`: enums `FeedbackSource`, `FindingResolution`; `Finding.{replacement, openSince, resolution, resolvedAt, resolvedSha}` + index on `githubCommentId`; `Feedback.userId` nullable, `Feedback.{source, githubUserId, githubLogin}` + unique `(findingId, githubUserId)`; `PullRequest.feedbackSyncedAt`; enum parity), `packages/review` (prompt + report tools ask for `replacement`, pass 2 vouches with `replacementSafe`, `usableReplacement`; `track.ts` `locateFinding`/`reconcileWithPrior`; `ReviewedFinding.openSince`; fake engine fixes the `<=` loop), `packages/github` (`suggestionBlock`, `coversFinding`, `renderInlineComment(f, target)`; `threads.ts` GraphQL `listReviewThreads`, `resolveReviewThread`, `reactionFeedback`; summary `changeDiff`, "Fixed since the last review", "still open"), `apps/worker` (`feedback.ts` `syncPullRequestFeedback` + `feedbackDue`, `track.ts` priors/locate/resolve/`sweepFeedback`, 10-min sweep timer, job reconciles with the previous review before posting), `apps/web` (finding card: suggested change, status chip, feedback sources; PR page "Fixed by this commit"; review DTO `fixed`), `tools/mock-github` (`POST /graphql` for threads/reactions/resolve, `…/comments/:id/reactions` and `…/resolve` hooks, `threads` in activity, `mockUserId`) · one-click fixes (GitHub suggested changes), 👍/👎 and resolved threads as feedback, problems tracked across pushes (fixed threads resolved by Revo, open ones carried and scored, dismissed ones never raised again). No new GitHub App permission or event (pull_requests: write covers GraphQL threads). E2E on a machine running `pnpm dev`: set `REVO_QUEUE_PREFIX=revo-e2e` so the dev worker does not take the jobs.
- 2026-11-25 · user request · `apps/web` (`src/proxy.ts` now forwards `/ingest` to PostHog itself, with `X-Forwarded-For` set from Cloudflare's `CF-Connecting-IP` and cookies dropped; `next.config.ts` `/ingest` rewrites removed) · behind Cloudflare PostHog geolocated the Cloudflare edge (Madrid for Morocco), so every visit looked US or European.
- 2026-11-27 · bench · root `package.json` (`bench` script), `pnpm-workspace.yaml` (+ `bench`), `pnpm-lock.yaml` (bench importer), `.prettierignore` (`bench/results`), `README.md` (one link), new package `bench/` (`@revo/bench`) · real-world benchmark on dropwave (planted bugs + clean commits) on the Claude subscription: catch rate, false alarms, tokens, cost, time; docs in `bench/README.md`.
- 2026-11-27 · newcomer test · `scripts/setup-local-env.mjs` (`--database-url`/`--redis-url`, role = OS user, `TEST_DATABASE_URL` follows, `REVO_OWNER_ACCOUNTS=northwind-labs`, `REVIEW_DEBOUNCE_SECONDS=5`, warns when nothing answers on the Postgres/Redis ports), `tools/mock-github/src/main.ts` (empty `MOCK_WEBHOOK_URL=` no longer drops the webhook target), `packages/review/src/cli/review-local.ts` (empty `REVO_ENGINE=` = unset), `apps/worker/src/worker.ts` (Redis connection errors logged with their code instead of `""`), `README.md` (hosted link, prerequisites, troubleshooting, `review:local` on your own code), `.env.example`, `DEPLOY.md` (`REVO_OWNER_ACCOUNTS`) · a fresh clone following the README got no webhook, then "Free reviews used up this month" on the demo PR.
- 2026-12-10 · W1-0 · `packages/shared` (`windows.ts`, `metric-labels.ts`, `verdict.ts`, `format.ts` + index exports and tests; `dto.ts` `ReviewDto.updatedAt/stale`, `latestReview.stale`) · one window model, one glossary, one pass/fail model, one number format (repo-insights spec D1–D5).
- 2026-12-10 · W1-0 · `apps/web/src/server/presenters/{review,pull-request}.presenter.ts` · `presentReview(r, now)`, `presentPullRequestSummary(p, now)` set `updatedAt`/`stale` · stalled reviews (F9). Callers must not pass the presenter straight to `.map`.
- 2026-12-10 · W1-0 · `apps/web/src/components/revo/charts/**` (new), `chart-theme.tsx` (`chartLinear`, `failLine`, tooltip detail/footer), `sparkline.tsx` (nulls, linear), `score-badge.tsx`/`score-dial.tsx` (verdict props, `responsiveSize`), `tone.ts` (`scoreVisual`), `chips.tsx` (`CheckMark`, `ReviewStatusChip stale`), `stat-card.tsx` (label, `definition`, `unitSize`, dark emphasis, `Delta` wrap), `code-snippet.tsx` (fade, hit area), `components/dashboard/chart-legend.tsx` (`href`) · honest, accessible charts and one colour model (F1, F3, F6, F7, F9, F18, F21, F23).
- 2026-12-10 · W1-0 · `apps/web/src/components/ui/{table,button,toggle-group,switch,input-group}.tsx`, `components/layout/{breadcrumb,page-header,app-shell}.tsx`, `app/globals.css`, `store/ui.store.ts`, `lib/{format,query-keys}.ts`, `components/dev-kit/**` · tablet tables, touch targets, crisp icons, breadcrumb, header skeleton, banner slot, focus target, unsaved-changes and PR-list state, query keys, token tweaks (F8, F10, F15, F17, F20, F21, F23, N2).
- 2026-12-10 · W1-0 · `packages/db/src/seed-guard.ts`, `packages/db/scripts/migrate-scratch.mjs`, `packages/db/test/seed-guard.test.ts`, `prisma/seed/index.ts` (guard call), `apps/web/playwright.config.ts` (`E2E_DATABASE_URL`, no reuse of the web server, port from `PLAYWRIGHT_BASE_URL`), `apps/web/e2e/pipeline.spec.ts` (psql on `process.env.DATABASE_URL`), `apps/web/scripts/screens.mjs` · revo_dev holds real data: seed, migrations, e2e and screenshots only on scratch databases (§0, §8.4).
- 2026-12-10 · W1-A · `apps/web/src/components/ui/command.tsx` · `CommandDialog` `contentProps` (forwarded to the dialog content, e.g. `onCloseAutoFocus`) and `commandProps` (cmdk root, e.g. `filter`); the overlay is `w-screen` over the scrollbar gutter; `showCloseButton` dropped (no caller) · ⌘K returns focus where it was, strict token matching (F10).
- 2026-12-10 · W1-A · `components/layout/command-menu.tsx`, `components/command/**` (`match.ts` `commandMatch`: every search token a substring; `palette-navigation.tsx` `PaletteNavigationContext`/`usePaletteNavigate()`: navigation through the unsaved-changes check, focus to `#content` after) · repos group with the 30-day `ScoreBadge`, per-repo `Pull requests`/`Settings` actions while searching, key hints, live result count, `No pull request, repo or page matches "<q>".` (N4, F10).
- 2026-12-10 · W1-A · `app/(app)/repos/[id]/**`, `app/api/repos/[id]/route.ts`, `server/modules/repos/repo-page.service.ts`, `types/repo-page.ts`, `services/api/repo-page.ts`, `hooks/repo-page.ts`, `components/repo-page/**` (`repoPageHref`, `REPO_TABS`, `RepoSwitcher`, `RepoSummary`, `RepoPageSkeleton`) · repo page `/repos/[id]` with Summary and Settings tabs in the URL, breadcrumb switcher, server 404 + title; `/repos/[id]/settings` redirects (N1–N3, F13, F14).
- 2026-12-10 · W1-B · `types/overview.ts` (`OverviewDto` v2, `ScoreBucketDto`; old fields removed), `schemas/overview.ts` (`OverviewQuerySchema`), `server/modules/overview/{overview.service,overview.shape}.ts`, `types/trends.ts` (`scoreByRepoReviews`, `topFiles[].repoId`, totals), `lib/metrics.ts` `scoreChangeText(current, previous, span)` · one window model on Overview and Trends, deltas vs the previous window, the same counts on both pages (F4, F5).
- 2026-12-10 · W1-B · `components/overview/**` (`RangeToggle`, `HowCounted`, `OverviewSkeleton`, `blocked-note.ts` `blockedDaysNote(blocked, days, repos?)`), `components/trends/**` (`use-narrow.ts` `useNarrow()` + `useWide()` (lg), `TrendsSkeleton`, Most flagged files), `app/(app)/{overview,trends}/loading.tsx` · charts on the shared primitives, chart summaries name blocked days (F2, F3, F15, F23); Overview no longer renders its own `BudgetBanner`.
- 2026-12-10 · W1-C · `apps/web/src/types/pull-request.ts` (`PullRequestDetailDto.blockersByReview`, `.threshold`; `PullRequestHeadlineDto`), `pull-requests.service.ts` (headline, one `now` per list/detail), `/prs/[id]` server 404 + `not-found.tsx` + `generateMetadata` · trustworthy PR page (F7, F13, F14).
- 2026-12-10 · W1-C · `components/prs/**`, `components/pr-detail/**` (`shown-review.ts` `shownReviewIndex`/`pullRequestTitle`, `review-again.ts` `useReviewAgainAction`, `pull-request-not-found.tsx`), `hooks/prs.ts` (5 s / 60 s + focus polling) · PR cards under 900 px, keyboard facet filters, verdict colours, stalled panel and previous result, older-review banner, compact breakdown, one dial (F8, F9, F11, F12, F16, F22, F23).
- 2026-12-10 · W1-D · `server/modules/repos/repos.service.ts` (`prsReviewed`/`avgScore` over `resolveWindow('30d')`), `components/repos/**` (`RepoSettingsTab` replaces `RepoSettingsView`, `UnsavedChangesGuard`, `ScoreBands`, `threshold.ts`), `components/accounts/ai-access-panel.tsx` (outline action), `schemas/repo-settings.ts` · repo cards under 900 px, pause with Undo, unsaved-changes guard and drafts, `Fail the GitHub check below` slider with bands (D2, F7, F8, F17, F19, F23).
- 2026-12-10 · W1-D · `hooks/repos.ts` · `useUpdateRepoSettings` is `meta: { silent: true }` and no longer invalidates the settings key it just wrote; callers toast their own errors (settings form at top-center, clear of the save bar) · F17 reset bug.
- 2026-12-10 · W1-E · `app/(app)/{layout,not-found}.tsx`, `app/{not-found,error,page}.tsx`, `app/(auth)/**`, `app/api/status/**`, `server/modules/status/**`, `types/status.ts`, `services/api/status.ts`, `hooks/status.ts` (`useAppStatus`), `components/dashboard/{reviews-blocked-banner.tsx,reviews-blocked.ts,dashboard-shell.tsx}` · blocked banner on every app page (`AppStatusDto`), real 404 inside the shell (F14, F15).
- 2026-12-10 · W1-E · `components/shared/{heading,skip-link,not-found-view,describe-error}.tsx|ts` (new: `Heading`, `SkipLink`, `NotFoundView`, `describeError` + `SERVER_ERROR_TEXT`), `EmptyState`/`ErrorState` `headingLevel`, `date-picker.tsx` (hit area), `components/layout/{top-nav,theme-toggle,user-menu}.tsx` (`SEARCH_ICON_RING`: the Bulk search lens drawn as a ring; first focus on the first link in the phone sheet; tooltips close on blur), `components/dashboard/reviews-blocked-banner.tsx` (icon in `warn-ink`), `components/marketing/**` (skip link on public pages) · F20, F21, F23.
- 2026-12-10 · W1-Z · `components/revo/charts/chart-frame.tsx` (also takes Recharts' `g.recharts-zIndex-layer_*` portal layers out of the tab order: Chrome stopped Tab on them), `bar-series-chart.tsx` (a 1 px cap bar per stack carries the total label on every stack and is the visible stub of an all-zero bucket), `time-series-chart.tsx` (a point with no neighbour stays full size, hollow when its sample is low; no `allowDataOverflow`: the domain always covers the data, so dots on the plot edges are no longer cut in half) · one tab stop per chart, honest zero weeks (F1, F23).
- 2026-12-10 · W1-Z · `components/ui/{button,toggle}.tsx` (`hit-area` on the default and `icon-lg` Button sizes and on `Toggle`), `components/ui/slider.tsx` (`thumbLabel` may be `string[]`, one name per thumb), `components/revo/score-dial.tsx` (`Check failed · 1 blocker` puts the reason on its own line instead of wrapping at the dot), `app/globals.css` (paper grain `absolute` over the whole body instead of `fixed`: full-page captures showed a band at one screen height); in package files: `hit-area` on the repo links of PR rows and latest reviews, the "Show the table" and "How these are counted" summaries and the Trends repo selects, and `score-filter.tsx` names its thumbs `Minimum score` / `Maximum score` · F11, F20, D3.
- 2026-12-10 · W1-Z · `components/layout/command-menu.tsx` (`KeepOneSelected`: the palette keeps one item highlighted when server-searched PR items replace the highlighted one, so Enter always opens something; the selection is controlled and reset on open) · F10.
- 2026-12-10 · W1-Z · `apps/web/playwright.config.ts` (GitHub sign-in, API and App forced to the mock: `GITHUB_OAUTH_BASE_URL`/`GITHUB_API_URL` at 4830, `GITHUB_APP_ID=1` and a throwaway RSA key, whatever the root `.env` says), `e2e/{dashboard,pipeline,design-kit}.spec.ts` (selectors for the new labels, PR-row links, `Score filter`, `aria-disabled` Review again, overflow measured against `clientWidth` with the scrollbar gutter), `dashboard.integration.test.ts` (`/repos` = Trends 30 days), `README.md` (`REVO_SEED_ALLOW` for a newcomer's fresh database, preparing `revo_rate` for e2e) · wave 1 integration.
- 2026-12-10 · W1-Z review fixes · `components/revo/charts/{score-bars,ticks,bar-series-chart}.tsx|ts` (`ScoreBars` thins x labels and values on narrow bars with `labelStep`/`isLabelled`, takes `span` for its summary; `BarSeriesChart` x axis `preserveStartEnd` + 20 px right margin), `components/revo/score-dial.tsx` (one face in the DOM, size from `useMediaQuery`), `hooks/use-media-query.ts` (new, `useMediaQuery`, `SM_UP`; `trends/use-narrow.ts` uses it), `components/layout/command-menu.tsx` (`KeepTopSelected`: the highlight follows the top item until the user moves it), `apps/web/playwright.config.ts` (scratch-database allowlist from `seed-guard.ts`), `scripts/screens.mjs` (refuses port 3830), `vitest.config.ts` (`REVO_ALLOW_CLAUDE_SUBSCRIPTION` off in tests) · two wave 1 reviews.
- 2026-12-10 · W1-Z review fixes · `types/pull-request.ts` (`thresholdSince`), `schemas/repo-settings.ts` (`changedFields`, `SettingsDraftSchema`, drafts are `{ base, values }`), Overview latest-review links without `?review=`, blocked-days note `No reviews on Dec 9–10. Reviews are blocked now: …` · two wave 1 reviews.
