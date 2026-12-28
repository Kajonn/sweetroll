# Rewrite P0–P1: implementation plan

Status: **owner instruction 2026-12-15: "Write a plan for this on a branch and
start implementation."** This plan implements phases P0 (the parts that need no
people) and P1 of the [clean-slate rewrite plan](2026-12-02-clean-slate-rewrite.md).
Progress is recorded in Section 6.

## 1. Decisions taken

The owner's instruction to start implementation takes the parent plan's
recommendations for W1–W14:

| ID | Taken as |
|---|---|
| W1 | Parallel rewrite with reuse. The old app is frozen to bug fixes. |
| W2 | Keep every capability in `design_v2.md` as of 2026-12-02; screens may change. |
| W3–W11 | As recommended: one API, invalidation events, in-process read limits, shared kernel tables, cache-and-outbox client, CI budgets, `spec/` documentation, same repository, separate runtime database role. |
| W12 | The Section 2 targets of the parent plan are cutover gates. |
| W13 | Task-first screens. The glossary and wireframes still need owner approval (P0.5, P0.6). |
| W14 | Rules-owned versioned documents and registries. |

Still open, because they need people: the P0 playtest (P0.4), wireframe approval
(P0.5) and glossary approval (P0.6). They gate the P6 screens and the P7 cutover,
not P1. The owner can still change any decision or target number.

**One change to the parent plan's layout.** The new code lives in `next/` until
cutover (`next/packages/*`, `next/apps/*`, `next/spec/`), with its own
`package.json`, lockfile and CI workflow. The old app's install, CI, Docker image
and Railway deployment stay exactly as they are. P7 moves `next/*` to the
repository root.

## 2. Toolchain

| Concern | Choice | Why |
|---|---|---|
| Runtime | Node.js 24 (`.nvmrc`) | Same as the old app |
| Packages | npm workspaces in `next/` | No new tool |
| Language | TypeScript 5.9, `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly` | Node 24 runs `.ts` files directly by stripping types, so the server has no build step; `tsc` only type-checks. Imports name `.ts` files |
| Format and lint | Biome | One fast tool for both (W8) |
| Tests | Vitest 4 with real PostgreSQL for database tests | Same as the old app |
| Server | Fastify 5, `pg`, TypeBox, Ajv | Same libraries; the old app's knowledge carries over |
| Web (P6) | Vite, React, TanStack Query and Router | Chosen again in P6 against the bundle budget |
| Budgets | `next/tools/check-budgets.ts` | File size (500 lines for source files), later bundle and request budgets |
| Browser measurements | `playwright-core` (Chromium only) in `next/tools/baseline/` | The same Chromium and the DevTools protocol for throttling; no browser download on install |

## 3. P0: decide, measure, design

| Task | Work | Done when |
|---|---|---|
| P0.1 Baseline script | `next/tools/baseline/`: a Playwright script that measures the Section 2.1 numbers against any base URL (sheet open on the throttled profile, first-screen JavaScript, API calls per sheet open, idle GM requests) and writes JSON. | It reproduces the 2026-12-02 numbers on the old app. |
| P0.2 Parity inventory | `next/spec/parity-inventory.md`, generated from both OpenAPI files, the scenario list and the e2e list, then mapped by hand to design sections and new tests. | Every old API operation and every e2e journey has a row with a planned proving test. |
| P0.3 Spec skeleton | `next/spec/`: product, domain, api, rules language, offline, security and glossary files, written in the present tense from `design_v2.md`. | Each design section is either carried into `spec/` or recorded as superseded by a decision. |
| P0.4 Playtest | One GM and three players play one session on the current app. Rank the problems found. | Needs people. |
| P0.5 Wireframes | Player sheet (Play and Manage views), GM session view, system builder. | Needs owner approval. |
| P0.6 Glossary approval | The user-facing terms in `spec/glossary.md`. | Needs owner approval. |

## 4. P1: foundations

Each task ends with its tests green, formatting and lint clean, and budgets met.

### P1.1 Workspace scaffold

- `next/package.json` (workspaces `packages/*`, `apps/*`), `tsconfig.base.json`,
  `biome.json`, `vitest.workspace.ts`, `tools/check-budgets.mjs`.
- `.github/workflows/next.yml`: runs on changes under `next/`; installs, checks
  format and lint, typechecks, runs budgets and tests with a PostgreSQL service.
  Actions pinned to commit SHAs, as in the old workflows.
- Done when: `npm run check` in `next/` passes on an empty workspace.

### P1.2 `packages/rules`: port

Move the pure rules code with its tests, changing only import paths and the
platform dependencies listed below. Behaviour must not change.

| From `src/systems/` | To `next/packages/rules/src/` |
|---|---|
| `implementation/rules/*` | `language/` |
| `implementation/package/*` (schema, codec, canonical, structural, compatibility, limits, diagnostics, extension, fixtures) | `package/` |
| `implementation/runtime/*` except `package-loader`, `package-cache`, `composition-loader` | `engine/` |
| `implementation/authoring/assess.ts` | `package/assess.ts` |
| `runtime.ts` (types, `createSystemRuntime`, composition helpers) | `engine/runtime.ts` |
| `physical-dice/*` | `dice/physical/` |
| `templates.ts` | `package/templates.ts` |

Platform dependencies are replaced:

- `ImageDescriptorSchema` (`platform/image-attachment.ts`) moves into
  `package/schema/image.ts`; it is part of the package contract.
- `ErrorReporter` becomes an optional `report(operation, error)` callback.
- The PostgreSQL package loaders and the package cache stay in the server
  (P1.4). The engine receives loader functions, as it does today.

Done when all ported tests pass in `next/` and the old copies are unchanged.

### P1.3 `packages/rules`: registries and documents

After the port is green, in separate commits:

- A capability registry: each rules capability (custom dice, pools, named groups,
  outcomes, push, opposed and targeted rolls, decks, datasets) registers its
  schema fragment, type checks, evaluation and result shape in one place.
- A field-type registry for sheet fields.
- Versioned result documents (`RollResultV1`, `CharacterStateV1`,
  `CharacterViewV1`) with TypeBox schemas exported for `packages/contracts`.
- Done when the ported tests still pass and adding a capability touches only its
  own folder and the registry list.

### P1.4 `apps/server`: platform

Config from the environment (validated), PostgreSQL pool with the #103 timeouts,
`withTransaction`, PostgreSQL error mapping to `temporarily_unavailable`, a logger
with the error-field allow-list, Prometheus metrics, `/health/live` and
`/health/ready`, the package cache and loaders. Ported from the old `platform/`
where it already fits. Done when unit and PostgreSQL tests pass.

### P1.5 `apps/server`: HTTP kernel

One Fastify app under `/api`: request IDs, the error envelope, a principal from
a cookie session or a bearer token (with scopes), the Origin check for cookie
writes, security headers, in-process read limits and PostgreSQL write limits,
`503` with `Retry-After` when PostgreSQL is unavailable.

### P1.6 `apps/server`: command kernel

`runCommand` (parent plan Section 5.3) with `command_receipts`, `audit_log`,
`activity` and `pg_notify`, plus `assets` and `asset_refs`. `schema.sql` baseline
v0 with a separate runtime role (W11). Tests: replay with the same input, mismatch
with different input, revision conflict, rollback leaves nothing behind, notify
only after commit.

### P1.7 Identity

Users, external identities, sessions, dev sign-in, personal access tokens with
scopes, preferences, and `GET /api/v1/session` (user and preferences in one call).

### P1.8 Parity runner

The scenario runner gets a base-URL mode that signs in and issues tokens over
HTTP. The 13 scenarios run unchanged against the old app in that mode.

### P1 exit gate

The parity suite is green against the old app; the identity scenarios are green
against the new app; `next.yml` is green.

## 5. Working rules for `next/`

- No plan or task IDs in code comments. Comments explain why, in the present tense.
- Source files stay under 500 lines; test files under 1,000.
- Every task lands as small commits with its tests.
- Old-app fixes after 2026-12-15 also add a parity test (parent plan Section 7).

## 6. Progress

| Task | State |
|---|---|
| P0.1 | Done. `next/tools/baseline/measure.ts` measures the Section 2.1 browser numbers against a base URL and reproduces the 2026-12-02 baselines on the current app ([record](../../acceptance/rewrite-baseline-2026-12-28.md)). Only the current app has a target; the rewrite gets one with its web client |
| P0.2 | Done, for owner review. `next/spec/parity-inventory.md` is generated by `next/tools/parity/inventory.ts` from both OpenAPI files, the routes outside them, the scenarios and the 83 Playwright spec files; `next/tools/parity/map.ts` maps each row to design sections and a planned proof, and `npm test` fails on an unmapped or stale row. 163 API operations (148 under `/api/v1`), 74 already called by an existing scenario |
| P0.3 | Done, for owner review. `next/spec/` has product, domain, rules language, API, offline, security and glossary files in the present tense; `next/spec/decisions/` has one record per decision W1–W14, records W15–W20 for the P1.5–P1.7 choices listed below (accepted by the owner 2026-12-28), the earlier owner decisions H1–H27 and the open questions. The ledger in `next/spec/README.md` maps each of the 84 design headings to a spec section or to the decision that replaces it, and `npm test` fails on a missing heading or a broken spec link |
| P0.4–P0.6 | Not started; they need people |
| P1.1 | Done: `next/` workspace, Biome, Vitest projects, line budgets, `next.yml` CI |
| P1.2 | Done: rules engine in `packages/rules` with its tests (496); no `pg` dependency. Six ported files over the line budget are listed in `next/tools/budget-exceptions.json`, may not grow, and are split in P1.3 |
| P1.3 | Done: the six over-budget files are split, so `next/tools/budget-exceptions.json` is empty, and rules comments cite design sections instead of plan task IDs. The field-type registry (`packages/rules/src/fields/`) holds each field kind's schema, storage check, bindings, sheet constraints and preset typing; the character state and entry values share one check per kind, and the published schemas are unchanged. The capability registry has its first part: expression functions (`packages/rules/src/language/functions/`), covering the math functions, `if`/`has`, dataset lookups and slot aggregates; the schema, tokenizer, parser, type checker, evaluator, renderer and dice-group checks read one list. Entity action kinds (`packages/rules/src/engine/actions/`): roll, resource bump, resource batch, draw and shuffle each give their references, sheet inputs, deck view and execution; the runtime, projection, publication checks and sheet checks dispatch through the list, which must cover every kind in the action schema. Template-granted actions keep their own path. Versioned result documents (`packages/rules/src/documents/`, entry point `@sweetroll/rules/documents`): `CharacterStateV1`, `RollResultV1` and `CharacterViewV1` have TypeBox schemas, the runtime's state, roll and projection types are derived from them, and every result of every package fixture (rolls, pushes, deck draws, resource actions, slot entries with granted actions, targeted and opposed rolls) is checked against them. Roll results now carry `schemaVersion: "1.0"`, like the stored character state (owner request 2026-12-28); the other shapes are unchanged. What each action kind names (expressions, decks, resources) is a table in `packages/rules/src/package/action-references.ts`, so publication and sheet checks do not import engine code. Dice pool reducers (`packages/rules/src/language/pool-reducers/`): keep, count and symbol reducers each give their grammar names, shorthand suffix, argument, reduction, breakdown parameter and push eligibility; the expression and breakdown schemas (byte-identical), tokenizer, parser, renderer, evaluator, type checker, preflight and push checks read the list. Pool sources (numeric dice, custom dice, a rolled group) and the explode and reroll-once modifiers stay in `language/evaluate-pool.ts`, because they share the dice-drawing code; named groups are a pool property, not a capability of their own |
| P1.4 | Done: configuration, pool, transactions, schema initializer with a DML-only runtime role, logging, liveness, readiness and token-protected metrics |
| P1.5 | Done: error envelope, request IDs, security headers, `no-store` on API responses, exact body validation, one principal per request (bearer token or session cookie), the Origin check for cookie writes, `503` with `Retry-After`, and request budgets (reads per process, writes in PostgreSQL) |
| P1.6 | Done: `runCommand` with `command_receipts`, `audit_log`, `activity`, `pg_notify`, `assets` and `asset_refs`; PostgreSQL tests for replay, mismatch, conflict, rollback, notify-after-commit and both lock races |
| P1.7 | Done: users (preferences in one JSONB column), external identities, sessions, development sign-in, personal access tokens with scopes, `GET`/`DELETE /api/v1/session` and `PATCH /api/v1/session/preferences`. No real OpenID Connect provider yet, as in the old app |
| P1.8 | Done: the scenario runner has a base-URL mode and per-scenario targets. All 19 scenarios pass over HTTP against the old app (`npm run scenario:serve`); the identity scenario passes over HTTP against the new app. `next.yml` runs both; it has not run on GitHub yet, because it runs on pull requests and on pushes to main |

Choices made in P1.6, accepted by the owner on 2026-12-28 as decisions W15–W17:

- Idempotency keys are unique per user, not per user and command kind. Reusing a key for a different command is reported as `idempotency_mismatch`.
- A rejected command stores no receipt, so a retry with the same key runs again.
- Receipts replay for 30 days and are then pruned; there is no separate "replay expired" answer.
- The asset quota (100 MiB, 256 images, the old app's numbers) counts per uploading user. The old app counted campaign media per campaign and item images per user.
- Unreferenced assets are swept after 24 hours.

Choices made in P1.5 and P1.7, accepted by the owner on 2026-12-28 as decisions W18–W20:

- Routes: development sign-in at `/api/dev/signin`; the session, sign-out and preferences under `/api/v1/session`; token management under `/api/v1/personal-tokens`, for browser sessions only. Preferences use camelCase fields (`theme`, `show3dDice`, `diceColor`).
- Personal access tokens are on outside production and off in production unless `SWEETROLL_PERSONAL_TOKENS=1`, as in the old app, which also required `SWEETROLL_LOCAL_API_TOKENS=1` locally. A real sign-in provider is the condition for turning them on for hosted servers.
- Development sign-in accepts any `code-<name>`, so tests can sign in as many distinct people.
- The session cookie is `__Host-sweetroll_session` when secure and `sweetroll_session` otherwise.
- Read budgets are counted in each process (600 per user and minute), so the limit grows with the number of replicas. Writes keep the old app's numbers in a shared PostgreSQL table.
- Error codes are `bad_request`, `unauthenticated`, `forbidden`, `insufficient_scope`, `not_found`, `conflict`, `idempotency_mismatch`, `too_large`, `unprocessable`, `rate_limited`, `internal` and `temporarily_unavailable`; the old app's `unauthorized` and `stale_revision` are not kept.
