# Sweetroll (rewrite)

The rewrite described in the [clean-slate rewrite plan](../docs/superpowers/plans/2026-12-02-clean-slate-rewrite.md).
Tasks and progress are in the implementation plans for [P0–P1](../docs/superpowers/plans/2026-12-15-rewrite-p0-p1-implementation.md),
[P2](../docs/superpowers/plans/2026-12-29-rewrite-p2-systems.md), [P3](../docs/superpowers/plans/2026-12-30-rewrite-p3-characters.md),
[P4](../docs/superpowers/plans/2026-12-30-rewrite-p4-campaigns.md)
[P5](../docs/superpowers/plans/2026-12-30-rewrite-p5-scenes.md),
[P6](../docs/superpowers/plans/2026-12-30-rewrite-p6-web.md)
and [P7](../docs/superpowers/plans/2026-12-31-rewrite-p7-cutover.md).

## Layout

| Path | What |
| --- | --- |
| `packages/rules` | The rules engine: package schema, rules language, dice and character resolution. Pure; no I/O. |
| `packages/contracts` | The API's routes: who may call each one and the schemas of what it takes and answers. The server validates with them; `openapi.json` is generated from them. |
| `apps/server` | The HTTP server: platform, command kernel, identity, request budgets, and features under `src/features/`: systems, extensions and standalone characters. |
| `apps/web` | The web client: design components with their stories in `src/design/`, texts in `src/i18n/`, who is signed in in `src/session/`, characters on the device and their queue in `src/sync/`, opening fast and without a network in `src/early/` and `src/offline/`, the frame of the app in `src/shell/`. |
| `tools/` | Repository checks, such as line budgets; the browser baseline script (`tools/baseline/`); the comparison with the current app (`tools/parity/`); a load run against either app (`tools/load/`); the spec ledger and link check (`tools/spec/`). |
| `docs/api/` | How to use the API from a program, with two examples. The image check runs them. |
| `ops/`, `docs/operations.md` | Backing up, restoring and watching a deployment, and what to do when something is wrong. |
| `spec/` | The rewrite's present-tense specification, its decision log (`spec/decisions/`) and the generated parity inventory. Start at `spec/README.md`. |

## Work locally

Use Node.js 24. Node runs the TypeScript sources directly; `tsc` only typechecks.

```sh
cd next
npm ci
npm run check        # format, lint, typecheck, budgets, tests
npm run format       # apply formatting
```

Database tests need a PostgreSQL role that may create databases; each test file
creates and drops its own:

```sh
export TEST_DATABASE_URL=postgres://sweetroll:sweetroll@localhost:5432/sweetroll
npm test
```

Run the server against a database of its own:

```sh
cd next/apps/server
export DATABASE_URL=postgres://sweetroll:sweetroll@localhost:5432/sweetroll_next
export AUTHORITATIVE_ROLL_SECRET=<at least 32 characters>
node src/db-init.ts    # creates the schema and the starter templates; DATABASE_ADMIN_URL and DATABASE_RUNTIME_ROLE are optional
export SWEETROLL_IMAGE_SCANNING=false   # or SWEETROLL_CLAMD_HOST for a ClamAV daemon; without either, uploads are refused
export TRUSTED_PROXY_CIDRS=127.0.0.1    # the proxies in front of the server; the scenarios and load runs act as one
export SWEETROLL_WEB_DIR=../web/dist/app # optional: serves the web client too, after `npm run build -w @sweetroll/web`
node src/main.ts       # NODE_ENV defaults to development, which serves /api/dev/signin
```

Run the web client against that server:

```sh
cd next/apps/web
npm run dev            # http://127.0.0.1:5180, and the components at /stories.html
npm run build && npm run bundle        # the JavaScript budget
npx playwright install chromium        # once
npm run test:browser -- --trace off    # every component at three widths, light and dark, and the app against a server
npx playwright test --project=stories  # only the components; --project=app needs TEST_DATABASE_URL
```

The container image holds the server, the web client and the database
initializer. Start it as an acceptance site does, with production settings and a
ClamAV daemon, and run the browser tests against it or any other address:

```sh
docker build -t sweetroll-next .
export DATABASE_URL=postgres://… SWEETROLL_CLAMD_HOST=127.0.0.1   # an empty database
node tools/image/check.ts sweetroll-next --keep                   # listens on 3000
node tools/image/https.ts 3443 http://127.0.0.1:3000 &            # HTTPS, as production needs it
SWEETROLL_APP_URL=https://localhost:3443 npm run test:browser -w @sweetroll/web -- --project=app --project=deployed
```

The scenario suite in `tests/integration/scenarios` runs against it over HTTP
with `SWEETROLL_SCENARIO_TARGET=next`; see that folder's README.

Measure both apps under the same load: 50 people with a character each, or
tables of a GM and three players. The last run lets 200 tables play at once
against the rewrite, each with its screens and a display open. A run fails when a
95th percentile is over its target:

```sh
node tools/load/characters.ts old=http://127.0.0.1:4810 next=http://127.0.0.1:4820
node tools/load/campaigns.ts old=http://127.0.0.1:4810 next=http://127.0.0.1:4820
node tools/load/tables.ts next=http://127.0.0.1:4820
```

## Change the API

A route is a contract in `packages/contracts/src/` and a handler in the server.
`mount(contract, handler)` checks the scope, the body limit, the request budget
and the input before the handler runs; a route without a contract stops the
server from starting. In tests and development every answer is checked against
its contract too.

```sh
npm run openapi      # after changing a contract: rewrites packages/contracts/openapi.json
```

`tools/parity/contract.ts` compares the contracts with the current app's
published API. A difference fails `npm test` unless its list of intended
differences names the decision behind it.

## Extend the rules

A sheet field kind lives in one module under `packages/rules/src/fields/`: its
definition schema and what the rules do with it (stored or derived, how a value
is checked, the expression bindings it gives, what a sheet shows about it and
how a preset fills it). Add the module to the list in `fields/registry.ts`; the
field schema is built from that list.

A function of the rules language, such as `min` or `lookup`, lives in one module
under `packages/rules/src/language/functions/`: how its arguments are type
checked, how it evaluates and what a roll breakdown records for it. Add it to the
list in `functions/registry.ts`; the expression schema, tokenizer, parser and
evaluator read that list.

A dice pool reducer, such as `keepHighest` or `countSymbol`, lives in one module
under `packages/rules/src/language/pool-reducers/`: the grammar names that build
it (and a shorthand suffix such as `kh`), the argument it reads, how it reduces
the dice and marks them, where the dice breakdown records its amount, and whether
a push may vary it. Add it to the list in `pool-reducers/registry.ts`; the
expression and breakdown schemas, tokenizer, parser, renderer, evaluator and push
checks read that list. Pool sources (numeric dice, custom dice, a rolled group)
and the explode and reroll-once modifiers share the dice-drawing code in
`language/evaluate-pool.ts` and are not a registry.

An entity action kind, such as a roll or a deck draw, has its behaviour in one
module under `packages/rules/src/engine/actions/`: the inputs and deck a sheet
shows, and what running it changes. Its schema stays with the other action
schemas in `package/schema/actions.ts`, and the expressions, resources and decks
it names (publication checks read these) in `package/action-references.ts`.
`actions/registry.ts` and the references table fail to compile until they cover
every kind the action schema allows.

The rules produce three versioned documents, with TypeBox schemas in
`packages/rules/src/documents/` (entry point `@sweetroll/rules/documents`):
`CharacterStateV1` (what is stored for a character), `RollResultV1` (what a
roll, push or draw leaves behind) and `CharacterViewV1` (what a sheet shows).
The stored documents carry `schemaVersion: "1.0"`; the view carries
`projectionVersion: "1.0"`.
The runtime types are derived from these schemas, so a change to a document's
shape is a change to its schema. `documents/documents.test.ts` checks every
result of every package fixture against them.

## Rules for code in `next/`

- Source files stay under 500 lines; test files under 1,000 (`npm run budgets`).
- Comments explain why, in the present tense. No plan or task IDs in code.
- Type-only imports use `import type` (Node strips types at run time).
