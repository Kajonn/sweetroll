# Clean-slate rewrite: assessment and plan

Status: **proposed 2026-12-02. Owner instruction 2026-12-15: "Write a plan for
this on a branch and start implementation." W1–W14 are taken as recommended;
see the [P0–P1 implementation plan](2026-12-15-rewrite-p0-p1-implementation.md)
for what that covers, what stays open and progress.** The new code lives in
`next/` until cutover (Section 5.2 shows the layout inside `next/`). This plan
does not change `design_v2.md`, which describes the old app until cutover.

Owner direction 2026-12-02: a rewrite must bring improvements: **faster, a
better user experience, and easier to extend and change.** Section 2 turns
these into measured baselines and targets.

## 1. Short answer

**A rewrite is worth doing only if it makes the app measurably faster, easier to
use and cheaper to change.** Matching today's features is the minimum, not the
goal. Section 2 sets a baseline and a target for each improvement, and every
phase gate checks them.

The conditions for a rewrite are better here than in most projects:

- The app is unreleased. No release tag exists, and the owner allows deleting all
  app and database state before the first tag (owner clarification 2026-11-05).
  The usual main cost of a rewrite, migrating users and data, does not apply.
- The requirements are now known. Three months of work produced a tested feature
  set, owner decisions and black-box API scenarios. The first version had to
  discover all of this. A rewrite does not.
- The problems that block the three improvements are in the shape of the system
  (two APIs, one mechanism per feature, the client session model, screens built
  around API objects). Incremental refactoring would have to rebuild these shapes
  anyway while keeping the old ones running.

It is a bad idea if any of these hold:

1. **The rewrite copies the old architecture or the old screens.** Then it is a
   reformat, and the same problems return.
2. **It has no measured targets.** "Cleaner" cannot be checked; "a sheet opens in
   1.5 s on a slow phone" can.
3. **Feature work continues on the old app.** Two moving targets never converge.
   The old app must be frozen to bug fixes.
4. **It is done as one big switch without a parity suite.** Every feature needs a
   test that runs against both apps before cutover.

The open review issues alone do not justify a rewrite. PR #108 (merged
2026-12-02) fixes most of #100–#107: error logging, the package cache, image
release, pool settings and timeouts, the shared transaction helper, indexes,
CI pinning and 503 handling. Only #105 (maintainability) and parts of #104 and
#107 remain.

**Recommendation:** a parallel rewrite that **keeps the parts that are already
good** (rules engine, contracts, scenario tests, dice, security work, visual
style) and rebuilds the rest around one API, one command pipeline, a simpler
client sync model and task-first screens. Build it in this repository next to
the old app and cut over when the parity suite and the targets in Section 2 pass.

## 2. Goals: baselines and targets

**How the baselines were measured (2026-12-02, `main` at `c21d599`).** Local
PostgreSQL 16, production web build (`vite build`, `vite preview`), the seeded
reference d20 system, Playwright Chromium. "Throttled phone" means a 360 × 640
viewport, 150 ms latency, 1.6 Mbit/s download and a 4× CPU slowdown. One user on
one machine, so a real deployment adds network time. Server percentiles come
from the CI load tests recorded in `docs/acceptance/`. The browser numbers are
now measured by `next/tools/baseline/measure.ts`, which reproduced them on
2026-12-28 ([record](../../acceptance/rewrite-baseline-2026-12-28.md)), so the
new app is measured the same way.

### 2.1 Faster

| Measure | Today | Target | How |
|---|---|---|---|
| Player opens a sheet on the throttled phone, until the first roll button shows | 3.3 s, 308 KB | ≤ 1.5 s | Code splitting, one bootstrap call, sheet data in one response |
| Same sheet, opened again | 1.0 s | ≤ 0.5 s, also offline | Show the persisted cache first, refresh in the background |
| JavaScript before the first screen | One 291 KB (gzip) chunk holding the whole app: system builder, GM screens, scenes | ≤ 120 KB (gzip) for the player sheet | Split by route; builder, GM, scenes and dice load when opened |
| API calls to open a sheet | 8, including `/api/me` 3 times and `/api/me/preferences` twice | ≤ 2 | One `GET /api/v1/session` for user and preferences; portrait URL inside the sheet |
| Idle GM campaign tab | 20 requests a minute; each one looks up the session and writes a rate-limit row | No requests; one event stream | Section 5.6 |
| Campaign resource change and roll, server p95 (CI load test) | 140–170 ms; the same commands on a standalone character take 25–60 ms | ≤ 100 ms | One short transaction, cached packages, one policy check |
| 200 tables at once | Never measured | The p95 targets of design Section 11.4 hold | P5 gate |

Already fast and kept: a roll's server round trip (124 ms from tap to result
locally), and resource changes, which the sheet already shows as estimates before
the server answers. Rolls stay server-authoritative, so a roll's number cannot
appear before the server answers. The dice feedback starts at once.

### 2.2 Better user experience

Observed in the current app at 360 px (reference d20 system), plus the owner's
GUI verbosity review of 2026-11-05:

| # | Finding |
|---|---|
| U1 | **Play controls are far down.** The first screen shows status and technical lines ("Editing in this tab.", "Pinned version a0000000-0000-5000-8000-000000000002 · Active", "Saved", "Available offline"). The second screen is the portrait upload form. The first roll button is 2.7 screens down; the sheet is 3.6 screens long. |
| U2 | **The layout breaks at phone width.** Resource buttons wrap in the middle of words ("Decre ase Healt h", "Sub trac t from Hea lth"). The visual tests did not catch it. |
| U3 | **One resource has seven controls:** decrease, increase, an amount field, subtract, add, set and "apply a roll". |
| U4 | **A roll result shows twice:** a toast over the controls and a panel. The panel shows the raw formula with internal names (`d20 + Modifier + inputs.bonus`). |
| U5 | **Internal words and role-blind screens.** The GM sees "Entity definition", "campaign custody" and "claim". The campaign owner also sees player text ("Characters the game master designated for you") and a "Leave campaign" button. The campaign has seven tabs, and Session is not the first. |
| U6 | **Your own save can conflict with you.** Editing a note right after saving it returns `409`, because the editor still holds the old revision (`web/tests/e2e/gmSessionJourney.spec.ts`, step 6). |
| U7 | **No real playtest yet.** Table and remote playtests and human visual sign-off are open G9 gates, so the real priorities are not known. |

Targets:

- For every reference system, the first screen of the player sheet at 360 px
  shows the character's main rolls and resources. Portrait, export, rules and
  extensions, archive and similar actions are one tap away in a menu.
- A roll takes at most two taps. Changing a resource by one takes one tap.
- No text overflow or mid-word wrapping at 360, 768 and 1280 px, checked
  automatically on every screen.
- Normal screens show no internal identifiers or technical terms. The existing
  debug preference keeps showing them.
- One small status indicator: saved, sending, offline or needs review.
- Your own previous save never causes a conflict.
- Measured in the P0 and P7 playtests: time for a new player from the invitation
  link to the first roll, and whether the GM runs a session from one screen.

How:

- **Task-first screens.** The sheet has a Play view (rolls, resources, conditions,
  recent results) and a Manage view (portrait, entries, export, rules, archive).
  The GM's campaign opens on the Session view. Screens follow the user's role.
- **One pattern per job.** One resource control (− / value / +, tap the value to
  type; rare actions in a menu). One roll result card next to the control, with
  plain labels and the formula on request using display names.
- **Plain words.** A short glossary of user-facing terms, approved by the owner
  (W13), replaces internal ones such as "entity definition" and "custody".
- **No self-conflicts.** Each save returns the new revision, and the editor
  continues from it.
- **Design before screens.** Run one playtest of the current app in P0 (one GM,
  three players, one session) and rank its problems. The owner approves wireframes
  for the player sheet, GM session view and system builder before P6 builds them.

### 2.3 Easier to extend and change

Observed:

- **One rules feature changes the whole stack.** Custom dice (PR #79) changed 57
  non-test code files in 16 areas: the database schema, both APIs, characters,
  campaigns, the editor, i18n and more. Opposed rolls (#80) changed 40 files and
  dice pools (#78) 39.
- Each feature copies cross-cutting mechanisms (F2), files are very large (F3),
  and the spec mixes rules with history (F6).

Targets:

- **A new rules capability** (such as custom dice) changes `packages/rules` and,
  if it needs them, one editor control and one result view. It needs no database,
  server or API change.
- **A new sheet field type** is one registered module: schema, evaluation, editor
  control and sheet control.
- **A new campaign feature** is one server feature folder and one web feature
  folder. Idempotency, audit, activity, permissions and events come from the
  kernel.
- **One schema change** updates server validation, the OpenAPI document and the
  client types, because all three are generated.
- No file exceeds the size budget, and formatting and lint are clean.
- Each feature PR states how many code areas it changed, so the trend is visible.

How:

- **Rules-owned documents.** Roll results, sheet state and the render model are
  versioned JSON documents defined and validated in `packages/rules`. The server
  stores them as JSONB and passes them through. Their API schemas are generated
  from `packages/rules`.
- **Registries.** Rule capabilities and field types register in one place. The
  builder, the sheet, the preview and the server all read that registry.
- **Kernel and feature folders** (Sections 5.2 and 5.3), **one API** (5.5) and a
  **present-tense spec** (5.10).

## 3. Structural findings

Measured on `main` at `c21d599`.

| # | Finding | Evidence | Why a refactor struggles |
|---|---|---|---|
| F1 | **Two HTTP APIs for one domain.** | Browser API: 157 operations (`docs/contracts/openapi-v1.json`), 7,410 lines of transport. Public API v1: 136 operations (`public-api-v1.json`), 2,375 more lines. Separate auth paths, rate limits, error mapping and two URL layouts (`/` vs `/api`, #105.3). | Merging them changes every web client call and every route at once. |
| F2 | **Each feature re-implements cross-cutting mechanisms.** | 50 tables, including 5 idempotency tables (`idempotency_receipts`, `character_command_executions`, `campaign_command_executions`, `character_image_receipts`, `item_image_receipts`), 3 audit tables, 2 activity tables, 7 image/media tables and 4 extension-composition tables. #102 (images never released) followed directly from 7 separate reference paths. | Consolidating tables means rewriting every module's persistence. |
| F3 | **Very large units.** | `src/characters/index.ts` 3,510 lines (one closure), `src/transport/http/campaigns.ts` 2,952, `src/campaigns/index.ts` 2,404, two persistence files over 1,800. 234 `catch` blocks in server code. No formatter; style ranges from dense one-liners to expanded code (#105). | Splitting is possible in place, but it is most of the rewrite cost with none of F1/F2's gains. |
| F4 | **The client session model keeps producing bugs.** | `web/src/characters/session.ts` 2,485 lines with a 3,524-line test. Two plans and three PRs in about ten days fixed this one layer (read path 11-22, session view 11-23, PRs #93/#96/#99, issue #94). The 11-23 plan names "eleven adoption sites" where a stored copy can overwrite a newer view. | The cause is the model (saved copy vs newest view vs generation vs lock vs storage state), not the code. |
| F5 | **Polling as the default real-time path.** | Activity every 3 s, GM board every 15 s, unsaved sheet views every 30 s. Each request pays a session lookup and a PostgreSQL rate-limit upsert (#107). Displays already use SSE (scene streaming plan). | Changing it touches client and server in every campaign view. |
| F6 | **Spec and history are mixed.** | `design_v2.md` is 194 KB and mixes rules with delivery status, PR numbers and acceptance results. Plans, specs and acceptance records add 33,800 lines. 305 comments in code refer to plan IDs (`I6 Task 8`, `V3`, `slice C`). `AGENTS.md` is mostly history. | Every change must first find the current rule among superseded ones. This slows people and agents alike. |
| F7 | **Accidental shape from exploration.** | Version migrations were added and removed (#24), upgrades re-added (#44), then replaced by compositions (E5). Polled projection replaced by SSE (#41). The rules contract was replaced in place (rules coverage plan). | Normal for an experiment. It is why the structure does not match the final feature set. |

## 4. What to keep

These parts are sound. Port them with their tests instead of rewriting them.

| Keep | Where it is now | How |
|---|---|---|
| Rules engine and package schema (tokenizer, parser, type check, compile, evaluate, dice, groups, pools, outcomes, decks, canonical JSON) | `src/systems/implementation/rules`, `.../package` (7,476 lines, 4,371 lines of tests). Already pure and already shared with the web app through the `@sweetroll/rules` Vite alias. | Move into `packages/rules`, reorganised into the registry of Section 2.3. Its existing tests are the bar. |
| Published contracts | `docs/contracts/grammar-v1.0.md`, the system package, document and export JSON schemas, the capability matrix | Keep as the rules-language spec. Published identifiers stay. |
| API scenario suite and Ember Trail fixture | `tests/integration/scenarios/` (13 token-driven, black-box scenarios), `tests/integration/fixtures/ember-trail/` | Make the runner target a base URL. It becomes the parity suite that runs against both apps. |
| Authoritative and physical dice | Deterministic RNG and HMAC roll IDs; `web/src/physicalDice` (deterministic Rapier worker, face detection) and `web/public/dice/v1` | Port as modules. |
| Security and operations work | CSP and headers, Origin checks, display credentials, image scanning and `sharp` processing, error-report allow-list, transaction helper, pool timeouts, package cache (#108) | Reuse the designs; most code moves with small changes. |
| Visual style | Theme tokens, system themes, `web/src/i18n/messages.ts`, accessibility patterns | Reuse tokens and messages. Screens are redesigned (Section 2.2). |
| Product decisions | `design_v2.md` and the recorded owner decisions (C1–C13, X1–X13, G5, E1–E4 and others) | Carry them into the new spec as numbered decisions, without the delivery history. |

## 5. Target design

### 5.1 Principles

1. **One API, one principal.** The browser (cookie session) and tokens (bearer) call
   the same `/api/v1` routes and become the same `Principal`. Token scopes narrow a
   principal; they are not a second API.
2. **One command pipeline.** Every mutation runs through the same steps:
   idempotency, load, authorize, decide, persist, audit, activity, notify.
3. **Pure core, thin shell.** Rules evaluation and each feature's `decide` function
   are pure and tested without a database. SQL and HTTP are thin layers around them.
4. **Rules own their documents.** A new rules capability does not reach the
   database, server or API code.
5. **Push invalidations instead of polling.**
6. **The client keeps only a server cache and an outbox.** There is no third kind of
   local state.
7. **Screens follow tasks and roles,** not API resources.
8. **Budgets are enforced in CI:** file size, bundle size, requests per screen and
   layout overflow.
9. **The spec describes the present.** History lives in git and in a decision log.

### 5.2 Repository layout

npm workspaces, built next to the old app until cutover:

```text
packages/
  rules/          # pure: package schema, grammar, compile, evaluate, dice, canonical JSON
                  # capabilities/ and field-types/ registries; versioned result documents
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
      app/        # shell, router (code split per route), theme, i18n
      sync/       # query cache persistence, outbox, editing lock, event stream
      design/     # design system components, tested for overflow at three widths
      features/   # the same names as the server features
spec/             # product, domain, api, rules language, offline, security, glossary
spec/decisions/   # one short record per decision
```

### 5.3 Server: one command pipeline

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
    return outcome.result;                            // includes the new revision
  });
}
```

Published packages come from the in-process cache (#101), so evaluation inside the
transaction stays short. Authoritative dice keep the server-generated execution ID
and HMAC seed.

### 5.4 Data model consolidation

| Today | Proposed |
|---|---|
| 5 idempotency tables | `command_receipts` (scope, principal, key, input hash, result, expiry) |
| 3 audit tables; system audit deleted with its system (#104.3) | `audit_log` (scope type and ID kept as values, not cascading keys) |
| `character_activity_events`, `campaign_activity_events` | `activity` (campaign ID nullable, character ID nullable, audience) |
| 7 image and media tables, each with its own quota and release path | `assets` plus `asset_refs`; one quota, one release rule, one sweep |
| 4 extension-composition tables | composition stored on the character or campaign row (current and previous) |
| Roll and result columns shaped per rules feature | versioned JSONB documents owned by `packages/rules` |
| One database role for DDL and runtime (#104.4) | `db:init` role owns the schema; the runtime role has no DDL rights |

The expected result is about 25–30 tables instead of 50.

### 5.5 API

- Start from the public API v1 contract. It already covers systems, characters,
  campaigns, media, scenes and display pairing, it drives the scenario suite, and
  `Kajonn/sweetroll-dnd5e` publishes through it.
- Add the browser-only operations: sign-in, sign-out, one session bootstrap call
  (user and preferences), and display pairing confirmation.
- Shape reads for screens where it saves calls: the sheet response includes what
  the Play view needs (portrait URL, applicable rolls).
- Write the schemas once in `packages/contracts`. Generate the OpenAPI document and
  the web client types from them.
- Mount under `/api` in every environment, including tests (fixes #105.3).

### 5.6 Real time

- `GET /api/v1/campaigns/{id}/events` and `GET /api/v1/characters/{id}/events` stream
  server-sent events that carry only `{type, id, revision}`. The client then
  refetches through the normal authorized reads, so no private payload goes to a
  shared channel.
- Paired displays keep today's credential-scoped snapshot stream.
- A slow fallback refresh (for example every 60 s) covers lost connections.
- Reads are rate-limited in process. PostgreSQL counters remain for writes, uploads
  and tokens (#107).

### 5.7 Client sync

The offline guarantees of design Section 8 stay: the sheet renders offline, writes
queue with idempotency keys, conflicts surface as reviews, and only one tab edits.
The model becomes three small parts:

1. **Server cache.** TanStack Query, persisted to IndexedDB. This is the offline read
   path and the only copy of server state. Screens render from it first.
2. **Outbox.** Pending commands in IndexedDB, each with an idempotency key and an
   expected revision. One sender per browser, chosen with Web Locks. A `409` moves
   the command to a review list, where the user retries it on the new state or
   discards it.
3. **View.** The server state with pending commands applied locally through
   `packages/rules`, shown as estimates until the server confirms them.

This removes the separate saved copy, the newest view, the generation counter and
the adoption sites that F4 describes.

### 5.8 Screens and design system

- A small design system (`web/src/design`): resource control, roll button, roll
  result card, status indicator, menus, forms, lists. Each component has stories
  at 360, 768 and 1280 px and an automated overflow check.
- Player sheet: Play and Manage views (Section 2.2). The sheet layout authored in
  the system still decides the order of sections inside the Play view.
- GM: the campaign opens on Session. Setup (members, content, templates,
  settings) is grouped apart from play.
- System builder: keeps its desktop-first layout; wireframes in P0 decide how far
  it changes.
- The glossary in `spec/` is the single source for user-facing terms.

### 5.9 Tests and budgets

| Level | What |
|---|---|
| Unit | `packages/rules` (ported tests); each feature's pure `decide`; design components |
| API | The parity suite: the scenarios plus one scenario per feature in the inventory. It runs against a base URL, so it also runs against the old app. |
| Authorization | A matrix test generated from the policy table: role, membership, visibility, ownership (design Section 9.1) |
| Browser | About ten Playwright journeys (multi-user table, GM setup, offline, display, physical dice, system authoring) at 360/768/1280, with axe checks, overflow checks and a small visual baseline set |
| Budgets in CI | Bundle size per route, API calls per screen, sheet open time on the throttled profile, file size |
| Load | The 200-table comparison. It never ran on the old app; it becomes a cutover gate. |

### 5.10 Documentation

- `spec/` holds the present-tense product and technical spec, split by topic,
  including the glossary. `design_v2.md` stays as the source until cutover, then
  moves to `docs/archive/`.
- `spec/decisions/` holds one short record per owner decision.
- Acceptance evidence becomes CI artifacts plus one short record per release gate.
- `AGENTS.md` shrinks to about one page: where the spec is, coding rules (budgets,
  formatter, no plan IDs in code comments) and how to run tests.

## 6. Phases

Each phase ends with a gate. P6 (web) can start after P1 and run alongside P2–P5.

| Phase | Work | Exit gate |
|---|---|---|
| **P0 Decide, measure and design** (no app code) | Owner decides W1–W14. Turn the Section 2 measurements into a repeatable baseline script. Run one playtest of the current app and rank its problems. Build the **parity inventory**: every feature, linked to its design section, old API operations, old tests and the new test that will prove it (sources: `design_v2.md`, both OpenAPI files, the scenarios, the 54 e2e specs). Write `spec/` with the glossary. Wireframes for the player sheet, GM session view and system builder. Freeze the old app to bug fixes. | Owner approves the spec, the inventory, the targets and the wireframes. |
| **P1 Foundations** | Workspaces; `packages/rules` (ported into registries, tests green); `packages/contracts`; server platform, HTTP kernel, principal, command pipeline, receipts, audit, activity, assets; identity (OIDC, dev sign-in, tokens); CI with formatter, linter, typecheck, budgets, tests, `npm audit`, pinned actions; parity runner with a base URL. | Parity suite green against the old app; identity scenarios green against the new app. |
| **P2 Systems** | Drafts, assessment, preview, publish, versions, export and import, sharing, lifecycle, themes and item art, extensions, compositions, shared formulas. | System, extension and system image scenarios green against the new app ([P2 plan](2026-12-29-rewrite-p2-systems.md)). |
| **P3 Characters** | Commands, rolls, push, apply roll, entries, decks, portraits, export, composition changes. | Character scenarios, the `resources`, `rules-data`, `rules-grammar` and `rules-outcomes` scenarios and the character authorization matrix green; campaign-independent server p95 targets met ([P3 plan](2026-12-30-rewrite-p3-characters.md)). |
| **P4 Campaigns** | Membership, invitations, claim and adopt, content and visibility, templates with revisions and audiences, proposals, rolls and activity with audiences, campaign extensions. | Campaign scenarios, the `card-decks`, `custom-dice`, `dice-pool`, `dynamic-pools`, `ember-trail`, `extensions` and `opposed-rolls` scenarios, isolation and authorization matrix green; campaign command p95 ≤ 100 ms ([P4 plan](2026-12-30-rewrite-p4-campaigns.md)). |
| **P5 Scenes and real time** | Scene library, backgrounds, image tokens, fog, display pairing and stream, campaign and character event streams, physical dice streams. | Display journey and the `knave` scenario green; idle GM tab makes no requests; the 200-table load test meets its targets ([P5 plan](2026-12-30-rewrite-p5-scenes.md)). |
| **P6 Web client** | Design system, shell, theme, i18n and the sync layer first (the riskiest part); then screens from the approved wireframes in P2–P5 order. | All browser journeys green at three widths, including offline and multi-tab; Section 2.1 and 2.2 targets met on the throttled profile ([P6 plan](2026-12-30-rewrite-p6-web.md)). |
| **P7 Cutover** | Run everything against the new app and compare with the P0 baseline. Run a second playtest. Tag the old head `legacy-final`. Confirm there is still no release tag, then reset the acceptance and production databases. Switch the Railway services. Update `sweetroll-dnd5e` if its API changed. Delete the old app in one PR. Re-decide open PRs #32, #55 and #83. | All targets met; the new app is deployed; the old code is gone. The remaining G9 release gates (physical devices, provider login, human visual sign-off, table and remote playtests) run on the new app ([P7 plan](2026-12-31-rewrite-p7-cutover.md)). |

### Effort

The old app took about three months of continuous agent work, including rework
and hosted acceptance. With the requirements settled and the rules engine reused,
but with screens redesigned and two playtests added, my rough guess is 50–70 % of
that. P6 and P5 carry most of the risk. Treat this as a major project, not a
short cleanup.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Second-system effect: new features enter the rewrite | Improvements change how existing features work and feel, not what features exist. New features go to a list for after cutover. |
| The redesign stalls on open-ended UX debate | Wireframes are approved once in P0, against the ranked playtest problems and the targets in Section 2.2. |
| The long tail (offline, displays, physical dice) takes longer than planned | Build the sync layer and the display stream early. Track progress as the share of the parity inventory that is green, not as phases started. |
| Targets are met in tests but not on real phones | Measure on the throttled profile in CI, and on at least one real phone in P7. |
| Fixes on the old app are lost | Every old-app fix after P0 also adds a parity test. |
| Behaviour hidden in old code is missed | The inventory links old files and tests. Port behaviour through tests, not by copying code. |
| `sweetroll-dnd5e` breaks | Keep its `/api/v1` system-authoring operations compatible, or version them and update that repository in P7. |
| The rewrite stalls halfway | The old app stays deployable until P7. Stopping costs the work done, not a broken product. |

## 8. Alternatives considered

| Option | When to choose it |
|---|---|
| **A. Incremental refactor** (split the large files, then merge the APIs, then the tables, then the client session, as #105 suggests) | If feature work cannot pause. Some targets are reachable this way: code splitting, removing duplicate calls, the layout fixes and event streams. The extensibility targets need the rules-owned documents and the single API, which mean changing client, server and schema together. Before the release tag that costs more than building them once. |
| **B. Clean slate without reuse** | Not recommended. It discards the rules engine and the scenario suite, which are the best parts of the codebase. |
| **C. Parallel rewrite with reuse** (this plan) | Recommended if the owner accepts the freeze (W1). |

## 9. Owner decisions

| ID | Decision | Recommendation |
|---|---|---|
| W1 | Rewrite (option C) or refactor in place (option A). With C, freeze feature work on the old app to bug fixes until cutover. | C, with the freeze |
| W2 | Scope: keep every capability in `design_v2.md` as of 2026-12-02, with screens free to change; or name features to drop or defer (for example physical dice, player proposals, restricted template audiences, composition revert). | Keep every capability; screens may change. Any cut is the owner's call. |
| W3 | One API: browser and tokens share `/api/v1`; the browser routes go away; mounted under `/api` everywhere. | Yes |
| W4 | Server-sent invalidation events replace polling for campaign and character views (changes design Sections 4.2, 7.2, 7.5 and 11.5). | Yes |
| W5 | Rate limits: in process for reads, PostgreSQL for writes, uploads and tokens (changes Section 14). | Yes |
| W6 | Shared receipts, audit, activity and asset tables; audit records survive system deletion (settles #104.3). | Yes |
| W7 | Client sync model: server cache plus outbox, replacing the saved-copy and newest-view model of Section 8 while keeping its guarantees. | Yes |
| W8 | Formatter, linter and budgets (file, bundle, requests per screen, overflow) in CI. The rules coverage plan left linting out. | Yes |
| W9 | Documentation: `spec/` and `spec/decisions/` replace `design_v2.md` at cutover; acceptance evidence as CI artifacts plus one short record per release gate; a short `AGENTS.md`. | Yes |
| W10 | Location: new workspaces in this repository, with the old app deleted at cutover, or a new repository. | This repository |
| W11 | Separate runtime database role without DDL rights (#104.4) in the new baseline. | Yes |
| W12 | The targets in Section 2 become cutover gates. The owner may change any number. | Yes |
| W13 | Task-first screens: Play and Manage views of the sheet, Session first for the GM, role-aware screens, and a glossary of user-facing terms approved by the owner. Wireframes approved in P0. | Yes |
| W14 | Rules-owned versioned documents and registries for rule capabilities and field types, so a new rules capability needs no database, server or API change. | Yes |
