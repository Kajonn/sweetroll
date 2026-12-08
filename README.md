# Sweetroll

Sweetroll is the modular TypeScript application described in `design_v2.md`.

## Design and implementation plan

- [Product design and delivery increments](design_v2.md)
- [Agreed post-tag migration strategy](docs/superpowers/plans/2026-10-27-application-migration-policy.md): plan now; implement transitions and their tests only after the first application release Git tag.
- [Release-phase version policy](design_v2.md#170-release-status-and-application-version-policy): app-version migrations and backward compatibility are required only after the first application release Git tag (`v*.*.*`); pre-release test databases/profiles can be recreated.
- [GUI integration plan](docs/superpowers/plans/2026-09-08-gui-integration.md): I4a frontend integration, I5-I7 view rollout, and I7b simple scenes/player display.
- [Dynamic items, spells, and abilities design](docs/superpowers/specs/2026-09-26-dynamic-sheet-objects-design.md), [implementation plan](docs/superpowers/plans/2026-09-26-dynamic-objects.md), and [acceptance evidence](docs/acceptance/dynamic-objects-2026-09-26.md).

## Requirements

- Node.js 24
- npm
- Docker with Compose

## Local development

1. Run `npm ci`.
2. Run `docker compose up -d postgres`.
3. Run `cp .env.example .env`, then `set -a; . ./.env; set +a` to export its values for the current shell.
4. Run `npm run db:init`.
5. Run `npm run dev:http`.

The HTTP process exposes liveness at `/health/live`, PostgreSQL readiness at
`/health/ready` (200 only when the database is reachable and initialized), and
Prometheus-format metrics at `/metrics`.

### Database connection settings

The HTTP process's request pool reads these optional variables (milliseconds
for timeouts; `0` leaves a timeout to the PostgreSQL server or role default):

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_POOL_MAX` | `10` | Connections per process (1-1000). |
| `DATABASE_CONNECT_TIMEOUT_MS` | `250` | Wait for a free or new connection (1-60000). |
| `DATABASE_STATEMENT_TIMEOUT_MS` | `30000` | PostgreSQL `statement_timeout` per pooled session. |
| `DATABASE_LOCK_TIMEOUT_MS` | `10000` | PostgreSQL `lock_timeout` per pooled session. |
| `DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS` | `60000` | PostgreSQL `idle_in_transaction_session_timeout` per pooled session. |

`npm run db:init` and the scene-event `LISTEN` connection use their own
connections without these timeouts. See design Section 12.5.
Tests open every PostgreSQL connection with the default timeouts above
(`PGOPTIONS` in `vitest.config.ts`), so code that needs longer fails in tests
too.

### Package cache settings

Each HTTP process caches decoded published system packages in memory (design
Section 11.5). Sizes are the packages' JSON length; decoded objects take a few
times that in heap.

| Variable | Default | Meaning |
| --- | --- | --- |
| `SWEETROLL_PACKAGE_CACHE_MAX_ENTRIES` | `256` | Cached packages and compositions (0-100000; `0` disables the cache). |
| `SWEETROLL_PACKAGE_CACHE_MAX_BYTES` | `33554432` | Total approximate JSON bytes (32 MiB). A package larger than this is not cached. |

## Public API

See the [public API v1 quickstart](docs/api/v1.md) for creating systems and
standalone characters with curl or Python.

## Verification

Run `npm test`, `npm run test:integration`, `npm run typecheck`, and `npm run build`.

The integration command runs test files sequentially so database setup and other
suites do not compete with the session-burst test's latency measurements. The
load and concurrency tests still issue concurrent requests internally; their
workloads, correctness assertions, and latency budgets remain unchanged.

## Browser E2E (canonical)

Run the full browser suite through the isolated runner from `web/`:

1. `E2E_DATABASE_ADMIN_URL=postgres://sweetroll:sweetroll@localhost:5432/sweetroll npm run test:e2e`

The admin URL is a test-service connection with CREATE DATABASE permission,
not a database to reset. The runner creates one run-scoped journey database
and one visual database, initializes through the existing Playwright webServer
command, runs journeys (`SWEETROLL_E2E_SUITE=journeys`, every spec except
`visual.spec.ts`) then visuals (`SWEETROLL_E2E_SUITE=visual`, only
`visual.spec.ts`), and drops only the databases it created. Each phase writes
to its own run-scoped directory under ignored `web/test-results/<runId>/`;
failure traces survive database cleanup. Extra Playwright selection flags
forward to both phases (for example `--repeat-each=5`), except a single
`--output` path, which the runner rejects. Large repeat counts accumulate
fixtures per database and may push catalog fixtures past the first page;
use targeted direct runs with isolated resources for large repeats instead.

Pass `--suite=journeys` or `--suite=visual` to run one phase. Playwright
arguments remain available after that runner option, for example
`npm run test:e2e -- --suite=journeys --shard=2/3`. Each invocation creates
and drops only its selected suite database. Because that database is
ephemeral, journey tests skip best-effort system deletion; direct Playwright
runs against caller-managed databases retain their normal cleanup.

For targeted investigation with caller-managed resources, invoke Playwright
directly (for example `npx playwright test tests/e2e/campaignJourney.spec.ts`)
with `DATABASE_URL`, `CI=1`, and dedicated ports/databases.

CI runs three journey shards plus one visual matrix entry through the same
canonical entry point. Every entry has its own PostgreSQL service and
run-scoped database, so the full campaign/GM/player, smoke, acceptance,
character-sheet, and visual coverage runs concurrently without shared state.
Each entry has a ten-minute job limit. On failure CI uploads its own named
`browser-failure-evidence-*` artifact (7-day retention); traces contain
deterministic test data only.

## Container modes

Build one image with `docker build -t sweetroll .`.
The default command runs HTTP. Initialize an empty database from the same image with
`docker run --rm --env-file .env sweetroll npm run start:db:init`.

## Railway deployment

See [Railway setup](docs/operations/railway.md) for GitHub integration, PostgreSQL,
media storage, environment variables, and the outstanding application-login gate.

## Unreleased database development

The app runs only in test environments and has no users. `npm run db:init` creates
the current schema and inserts missing reference templates. After schema changes,
recreate the test database. Startup never upgrades or resets data. Application
and database versions are not migrated before the first release tag. Moving a
character or campaign to a later non-breaking version of its rules system, with a
preview and a one-step revert, is supported (design Section 6.7). See
[development database policy](database/README.md).
