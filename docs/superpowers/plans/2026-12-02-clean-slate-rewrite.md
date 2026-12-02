# Clean-slate rewrite: assessment and plan

Status: **proposed 2026-12-02. No owner decisions are recorded and nothing is
implemented.** This plan selects no work until the owner decides W1–W11 below.
It does not change `design_v2.md`; the design changes it proposes are listed as
decisions.

## 1. Short answer

**A rewrite is a reasonable choice here, under three conditions.** It is a better
idea for Sweetroll than for most projects because:

- The app is unreleased. No release tag exists, and the owner allows deleting all
  app and database state before the first tag (owner clarification 2026-11-05).
  The usual main cost of a rewrite, migrating users and data, does not apply.
- The requirements are now known. Three months of work produced a tested feature
  set, owner decisions and black-box API scenarios. The first version had to
  discover all of this. A rewrite does not.
- The most expensive problems are in the shape of the system (two APIs, one
  mechanism per feature, the client session model). Incremental refactoring would
  have to rebuild these shapes anyway while keeping the old ones running.

It is a bad idea if any of these hold:

1. **The rewrite copies the old architecture.** Then it is a reformat, and the same
   problems return. The value comes from the consolidations in Section 4.
2. **Feature work continues on the old app.** Two moving targets never converge.
   The old app must be frozen to bug fixes.
3. **It is done as one big switch without a parity suite.** Every feature needs a
   test that runs against both apps before cutover.

The open review issues alone do not justify a rewrite. PR #108 (merged
2026-12-02) fixes most of #100–#107: error logging, the package cache, image
release, pool settings and timeouts, the shared transaction helper, indexes,
CI pinning and 503 handling. Only #105 (maintainability) and parts of #104 and
#107 remain. The case for a rewrite rests on the structural findings below.

**Recommendation:** a parallel rewrite that **keeps the parts that are already
good** (rules engine, contracts, scenario tests, dice, security work, UI design)
and rebuilds the rest around one API, one command pipeline and a simpler client
sync model. Build it in this repository next to the old app and cut over when the
parity suite passes.

## 2. What is actually wrong

Measured on `main` at `c21d599`.

| # | Finding | Evidence | Why a refactor struggles |
|---|---|---|---|
| F1 | **Two HTTP APIs for one domain.** | Browser API: 157 operations (`docs/contracts/openapi-v1.json`), 7,410 lines of transport. Public API v1: 136 operations (`public-api-v1.json`), 2,375 more lines. Separate auth paths, rate limits, error mapping and two URL layouts (`/` vs `/api`, #105.3). | Merging them changes every web client call and every route at once. |
| F2 | **Each feature re-implements cross-cutting mechanisms.** | 50 tables, including 5 idempotency tables (`idempotency_receipts`, `character_command_executions`, `campaign_command_executions`, `character_image_receipts`, `item_image_receipts`), 3 audit tables, 2 activity tables, 7 image/media tables and 4 extension-composition tables. #102 (images never released) followed directly from 7 separate reference paths. | Consolidating tables means rewriting every module's persistence. |
| F3 | **Very large units.** | `src/characters/index.ts` 3,510 lines (one closure), `src/transport/http/campaigns.ts` 2,952, `src/campaigns/index.ts` 2,404, two persistence files over 1,800. 234 `catch` blocks in server code. No formatter; style ranges from dense one-liners to expanded code (#105). | Splitting is possible in place, but it is most of the rewrite cost with none of F1/F2's gains. |
| F4 | **The client session model keeps producing bugs.** | `web/src/characters/session.ts` 2,485 lines with a 3,524-line test. Two plans and three PRs in about ten days fixed this one layer (read path 11-22, session view 11-23, PRs #93/#96/#99, issue #94). The 11-23 plan names "eleven adoption sites" where a stored copy can overwrite a newer view. | The cause is the model (saved copy vs newest view vs generation vs lock vs storage state), not the code. |
| F5 | **Polling as the default real-time path.** | Activity every 3 s, GM board every 15 s, unsaved sheet views every 30 s. Each request pays a session lookup and a PostgreSQL rate-limit upsert (#107). Displays already use SSE (scene streaming plan). The 200-table load comparison never ran. | Changing it touches client and server in every campaign view. |
| F6 | **Spec and history are mixed.** | `design_v2.md` is 194 KB and mixes rules with delivery status, PR numbers and acceptance results. Plans, specs and acceptance records add 33,800 lines. 305 comments in code refer to plan IDs (`I6 Task 8`, `V3`, `slice C`). `AGENTS.md` is mostly history. | Every change must first find the current rule among superseded ones. This slows people and agents alike. |
| F7 | **Accidental shape from exploration.** | Version migrations were added and removed (#24), upgrades re-added (#44), then replaced by compositions (E5). Polled projection replaced by SSE (#41). The rules contract was replaced in place (rules coverage plan). | Normal for an experiment. It is why the structure does not match the final feature set. |

## 3. What to keep

These parts are sound. Port them with their tests instead of rewriting them.

| Keep | Where it is now | How |
|---|---|---|
| Rules engine and package schema (tokenizer, parser, type check, compile, evaluate, dice, groups, pools, outcomes, decks, canonical JSON) | `src/systems/implementation/rules`, `.../package` (7,476 lines, 4,371 lines of tests). Already pure and already shared with the web app through the `@sweetroll/rules` Vite alias. | Move into `packages/rules` mostly unchanged. Its existing tests are the bar. |
| Published contracts | `docs/contracts/grammar-v1.0.md`, the system package, document and export JSON schemas, the capability matrix | Keep as the rules-language spec. Published identifiers stay. |
| API scenario suite and Ember Trail fixture | `tests/integration/scenarios/` (13 token-driven, black-box scenarios), `tests/integration/fixtures/ember-trail/` | Make the runner target a base URL. It becomes the parity suite that runs against both apps. |
| Authoritative and physical dice | Deterministic RNG and HMAC roll IDs; `web/src/physicalDice` (deterministic Rapier worker, face detection) and `web/public/dice/v1` | Port as modules. |
| Security and operations work | CSP and headers, Origin checks, display credentials, image scanning and `sharp` processing, error-report allow-list, transaction helper, pool timeouts, package cache (#108) | Reuse the designs; most code moves with small changes. |
| UI design | Theme tokens, system themes, `web/src/i18n/messages.ts`, accessibility patterns, the 360/768/1280 layouts | Reuse tokens, messages and components; rebuild screens on the new data layer. |
| Product decisions | `design_v2.md` and the recorded owner decisions (C1–C13, X1–X13, G5, E1–E4 and others) | Carry them into the new spec as numbered decisions, without the delivery history. |

## 4. Target design

### 4.1 Principles

1. **One API, one principal.** The browser (cookie session) and tokens (bearer) call
   the same `/api/v1` routes and become the same `Principal`. Token scopes narrow a
   principal; they are not a second API.
2. **One command pipeline.** Every mutation runs through the same steps:
   idempotency, load, authorize, decide, persist, audit, activity, notify.
3. **Pure core, thin shell.** Rules evaluation and each feature's `decide` function
   are pure and tested without a database. SQL and HTTP are thin layers around them.
4. **Push invalidations instead of polling.**
5. **The client keeps only a server cache and an outbox.** There is no third kind of
   local state.
6. **Small files, enforced.** A formatter, a linter and a file-size budget (for
   example 500 lines) run in CI.
7. **The spec describes the present.** History lives in git and in a decision log.

### 4.2 Repository layout

npm workspaces, built next to the old app until cutover:

```text
packages/
  rules/          # pure: package schema, grammar, compile, evaluate, dice, canonical JSON
  contracts/      # TypeBox API schemas -> OpenAPI document + generated client types
apps/
  server/
    src/
      platform/   # config, db (pool, transactions, error mapping), logging, metrics
      http/       # one Fastify kernel: auth -> principal, rate limits, errors, request IDs
      kernel/     # command pipeline, receipts, audit, activity, notifications, assets
      policy/     # authorization: one table of rules per resource kind
      features/   # identity, systems, characters, campaigns, content, templates,
                  # scenes, displays, media, dice
                  #   each: routes.ts, decide.ts (pure), store.ts (SQL), *.test.ts
    schema.sql
  web/
    src/
      app/        # shell, router, theme, i18n
      sync/       # query cache persistence, outbox, editing lock, event stream
      features/   # the same names as the server features
      ui/         # components
spec/             # product, domain, api, rules language, offline, security
spec/decisions/   # one short record per decision
```

### 4.3 Server: one command pipeline

```ts
// The same path for every mutation, in one short transaction.
async function runCommand<A, C, R>(feature: Feature<A, C, R>, p: Principal, cmd: C & CommandMeta) {
  return withTransaction(async (tx) => {
    const replay = await receipts.find(tx, p, cmd.idempotencyKey, hash(cmd));
    if (replay) return replay;                        // same input -> stored result
    const aggregate = await feature.load(tx, cmd);    // SELECT ... FOR UPDATE
    if (!aggregate) return notFound();
    policy.require(p, feature.action(cmd), aggregate); // inaccessible -> not_found
    checkRevision(aggregate, cmd.expectedRevision);   // -> conflict
    const outcome = feature.decide(aggregate, cmd, rules); // pure; may call packages/rules
    await feature.save(tx, outcome);
    await audit.append(tx, p, outcome.audit);
    await activity.append(tx, outcome.activity);      // with audience
    await receipts.store(tx, p, cmd, outcome.result);
    await notify(tx, outcome.scopes);                 // pg_notify; delivered after commit
    return outcome.result;
  });
}
```

Published packages come from the in-process cache (#101), so evaluation inside the
transaction stays short. Authoritative dice keep the server-generated execution ID
and HMAC seed.

### 4.4 Data model consolidation

| Today | Proposed |
|---|---|
| 5 idempotency tables | `command_receipts` (scope, principal, key, input hash, result, expiry) |
| 3 audit tables; system audit deleted with its system (#104.3) | `audit_log` (scope type and ID kept as values, not cascading keys) |
| `character_activity_events`, `campaign_activity_events` | `activity` (campaign ID nullable, character ID nullable, audience) |
| 7 image and media tables, each with its own quota and release path | `assets` plus `asset_refs`; one quota, one release rule, one sweep |
| 4 extension-composition tables | composition stored on the character or campaign row (current and previous) |
| One database role for DDL and runtime (#104.4) | `db:init` role owns the schema; the runtime role has no DDL rights |

The expected result is about 25–30 tables instead of 50. Package, state and scene
documents stay JSONB as today.

### 4.5 API

- Start from the public API v1 contract. It already covers systems, characters,
  campaigns, media, scenes and display pairing, it drives the scenario suite, and
  `Kajonn/sweetroll-dnd5e` publishes through it.
- Add the browser-only operations: sign-in, sign-out, session, preferences and
  display pairing confirmation.
- Write the schemas once in `packages/contracts`. Generate the OpenAPI document and
  the web client types from them.
- Mount under `/api` in every environment, including tests (fixes #105.3).

### 4.6 Real time

- `GET /api/v1/campaigns/{id}/events` and `GET /api/v1/characters/{id}/events` stream
  server-sent events that carry only `{type, id, revision}`. The client then
  refetches through the normal authorized reads, so no private payload goes to a
  shared channel.
- Paired displays keep today's credential-scoped snapshot stream.
- A slow fallback refresh (for example every 60 s) covers lost connections.
- Reads are rate-limited in process. PostgreSQL counters remain for writes, uploads
  and tokens (#107).

### 4.7 Client sync

The offline guarantees of design Section 8 stay: the sheet renders offline, writes
queue with idempotency keys, conflicts surface as reviews, and only one tab edits.
The model becomes three small parts:

1. **Server cache.** TanStack Query, persisted to IndexedDB. This is the offline read
   path and the only copy of server state.
2. **Outbox.** Pending commands in IndexedDB, each with an idempotency key and an
   expected revision. One sender per browser, chosen with Web Locks. A `409` moves
   the command to a review list, where the user retries it on the new state or
   discards it.
3. **View.** The server state with pending commands applied locally through
   `packages/rules`, shown as estimates until the server confirms them.

This removes the separate saved copy, the newest view, the generation counter and
the adoption sites that F4 describes.

### 4.8 Tests

| Level | What |
|---|---|
| Unit | `packages/rules` (ported tests); each feature's pure `decide` |
| API | The parity suite: the scenarios plus one scenario per feature in the inventory. It runs against a base URL, so it also runs against the old app. |
| Authorization | A matrix test generated from the policy table: role, membership, visibility, ownership (design Section 9.1) |
| Browser | About ten Playwright journeys (multi-user table, GM setup, offline, display, physical dice, system authoring) at 360/768/1280, with axe checks and a small visual baseline set |
| Load | The 200-table comparison. It never ran on the old app; it becomes a cutover gate. |

### 4.9 Documentation

- `spec/` holds the present-tense product and technical spec, split by topic.
  `design_v2.md` stays as the source until cutover, then moves to `docs/archive/`.
- `spec/decisions/` holds one short record per owner decision.
- Acceptance evidence becomes CI artifacts plus one short record per release gate.
- `AGENTS.md` shrinks to about one page: where the spec is, coding rules (file
  budget, formatter, no plan IDs in code comments) and how to run tests.

## 5. Phases

Each phase ends with a gate. P6 (web) can start after P1 and run alongside P2–P5.

| Phase | Work | Exit gate |
|---|---|---|
| **P0 Decide and inventory** (no code) | Owner decides W1–W11. Build the **parity inventory**: every feature, linked to its design section, old API operations, old tests and the new test that will prove it. Sources: `design_v2.md`, both OpenAPI files, scenarios, the 54 e2e specs. Write `spec/`. Freeze the old app to bug fixes. | Owner approves the spec and the inventory. |
| **P1 Foundations** | Workspaces; `packages/rules` (ported, tests green); `packages/contracts`; server platform, HTTP kernel, principal, command pipeline, receipts, audit, activity, assets; identity (OIDC, dev sign-in, tokens); CI with formatter, linter, typecheck, file budget, tests, `npm audit`, pinned actions; parity runner with a base URL. | Parity suite green against the old app; identity scenarios green against the new app. |
| **P2 Systems** | Drafts, assessment, preview, publish, versions, export and import, sharing, lifecycle, themes and item art, extensions, compositions, shared formulas. | All rules scenarios green against the new app. |
| **P3 Characters** | Commands, rolls, push, apply roll, entries, decks, portraits, export, composition changes. | Character scenarios and the character authorization matrix green. |
| **P4 Campaigns** | Membership, invitations, claim and adopt, content and visibility, templates with revisions and audiences, proposals, rolls and activity with audiences, campaign extensions. | Campaign scenarios, isolation and authorization matrix green. |
| **P5 Scenes and real time** | Scene library, backgrounds, image tokens, fog, display pairing and stream, campaign and character event streams, physical dice streams. | Display journey green; the 200-table load test meets the p95 targets in design Section 11.4. |
| **P6 Web client** | Shell, theme, i18n and the sync layer first (it is the riskiest part); then screens in P2–P5 order. | All browser journeys green at three widths, including offline and multi-tab. |
| **P7 Cutover** | Run everything against the new app. Tag the old head `legacy-final`. Confirm there is still no release tag, then reset the acceptance and production databases. Switch the Railway services. Update `sweetroll-dnd5e` if its API changed. Delete the old app in one PR. Re-decide open PRs #32, #55 and #83. | The new app is deployed; the old code is gone; G9 release gates (physical devices, provider login, human visual sign-off, table and remote playtests) run on the new app. |

### Effort

The old app took about three months of continuous agent work, including rework
and hosted acceptance. With the requirements settled and the rules engine reused,
my rough guess is 40–60 % of that. P6 and P5 carry most of the risk. Treat this as
a major project, not a short cleanup.

## 6. Risks

| Risk | Mitigation |
|---|---|
| Second-system effect: new ideas enter the rewrite | The spec is frozen at parity. New ideas go to a list for after cutover. |
| The long tail (offline, displays, physical dice) takes longer than planned | Build the sync layer and the display stream early. Track progress as the share of the parity inventory that is green, not as phases started. |
| Fixes on the old app are lost | Every old-app fix after P0 also adds a parity test. |
| Behaviour hidden in old code is missed | The inventory links old files and tests. Port behaviour through tests, not by copying code. |
| `sweetroll-dnd5e` breaks | Keep its `/api/v1` system-authoring operations compatible, or version them and update that repository in P7. |
| The rewrite stalls halfway | The old app stays deployable until P7. Stopping costs the work done, not a broken product. |

## 7. Alternatives considered

| Option | When to choose it |
|---|---|
| **A. Incremental refactor** (split the large files, then merge the APIs, then the tables, then the client session, as #105 suggests) | If feature work cannot pause. Lower risk per step, but F1, F2 and F4 each need a coordinated change of client, server and schema. Before the release tag that costs more than building them once. |
| **B. Clean slate without reuse** | Not recommended. It discards the rules engine and the scenario suite, which are the best parts of the codebase. |
| **C. Parallel rewrite with reuse** (this plan) | Recommended if the owner accepts the freeze (W1). |

## 8. Owner decisions

| ID | Decision | Recommendation |
|---|---|---|
| W1 | Rewrite (option C) or refactor in place (option A). With C, freeze feature work on the old app to bug fixes until cutover. | C, with the freeze |
| W2 | Scope: exact parity with `design_v2.md` as of 2026-12-02, or name features to drop or defer (for example physical dice, player proposals, restricted template audiences, composition revert). | Parity, as requested. Any cut is the owner's call. |
| W3 | One API: browser and tokens share `/api/v1`; the browser routes go away; mounted under `/api` everywhere. | Yes |
| W4 | Server-sent invalidation events replace polling for campaign and character views (changes design Sections 4.2, 7.2, 7.5 and 11.5). | Yes |
| W5 | Rate limits: in process for reads, PostgreSQL for writes, uploads and tokens (changes Section 14). | Yes |
| W6 | Shared receipts, audit, activity and asset tables; audit records survive system deletion (settles #104.3). | Yes |
| W7 | Client sync model: server cache plus outbox, replacing the saved-copy and newest-view model of Section 8 while keeping its guarantees. | Yes |
| W8 | Formatter, linter and file-size budget in CI (the rules coverage plan left them out). | Yes |
| W9 | Documentation: `spec/` and `spec/decisions/` replace `design_v2.md` at cutover; acceptance evidence as CI artifacts plus one short record per release gate; a short `AGENTS.md`. | Yes |
| W10 | Location: new workspaces in this repository, with the old app deleted at cutover, or a new repository. | This repository |
| W11 | Separate runtime database role without DDL rights (#104.4) in the new baseline. | Yes |
