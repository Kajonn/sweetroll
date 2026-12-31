# Sweetroll

A web app for tabletop role-playing games: anyone can make a set of rules with a
character sheet, play a character with it on a phone, and run a campaign with
scenes, dice and notes. It is an experiment and not released.

[AGENTS.md](AGENTS.md) has the rules for working on it, and [spec/](spec/README.md)
says what it does. The app that was here before is the tag
[legacy-final](https://github.com/Kajonn/sweetroll/tree/legacy-final).

## Layout

| Path | What |
| --- | --- |
| `packages/rules` | The rules engine: package schema, rules language, dice and character resolution. Pure; no I/O. |
| `packages/contracts` | The API's routes: who may call each one and the schemas of what it takes and answers. The server validates with them; `openapi.json` is generated from them. |
| `apps/server` | The HTTP server: platform, command kernel, identity, request budgets, and features under `src/features/`: systems, extensions and standalone characters. |
| `apps/web` | The web client: design components with their stories in `src/design/`, texts in `src/i18n/`, who is signed in in `src/session/`, characters on the device and their queue in `src/sync/`, opening fast and without a network in `src/early/` and `src/offline/`, the frame of the app in `src/shell/`. |
| `scenarios/` | Whole sessions over the API, each a readable test. [How to write one](scenarios/README.md). |
| `tools/` | Checks of the repository, such as line budgets and links (`tools/spec/`); how fast the app opens (`tools/baseline/`) and answers under load (`tools/load/`); a try of the container image (`tools/image/`); deployment (`tools/deploy/`). |
| `docs/api/` | How to use the API from a program, with two examples. The image check runs them. |
| `ops/`, `docs/operations.md` | Backing up, restoring and watching a deployment, and what to do when something is wrong. |
| `spec/` | What Sweetroll does, and why it does so (`spec/decisions/`). Start at `spec/README.md`. |
| `docs/acceptance/`, `docs/superpowers/`, `docs/archive/` | Records of tests and measurements, the plans that were carried out, and the design before the rewrite. |

## Work locally

Use Node.js 24. Node runs the TypeScript sources directly; `tsc` only typechecks.

```sh
npm ci
npm run check        # format, lint, typecheck, budgets, tests
npm run format       # apply formatting
```

Database tests need a PostgreSQL role that may create databases; each test file
creates and drops its own:

```sh
docker compose up -d --wait postgres
export TEST_DATABASE_URL=postgres://sweetroll:sweetroll@localhost:5432/sweetroll
npm test
npm run test:scenarios
```

Run the server against a database of its own:

```sh
cd apps/server
export DATABASE_URL=postgres://sweetroll:sweetroll@localhost:5432/sweetroll_dev   # create it once
export AUTHORITATIVE_ROLL_SECRET=<at least 32 characters>
node src/db-init.ts    # creates the schema and the starter templates; DATABASE_ADMIN_URL and DATABASE_RUNTIME_ROLE are optional
export SWEETROLL_IMAGE_SCANNING=false   # or SWEETROLL_CLAMD_HOST for a ClamAV daemon; without either, uploads are refused
export TRUSTED_PROXY_CIDRS=127.0.0.1    # the proxies in front of the server; the scenarios and load runs act as one
export SWEETROLL_WEB_DIR=../web/dist/app # optional: serves the web client too, after `npm run build -w @sweetroll/web`
node src/main.ts       # NODE_ENV defaults to development, which serves /api/dev/signin
```

Run the web client against that server:

```sh
cd apps/web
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
docker build -t sweetroll .
export DATABASE_URL=postgres://… SWEETROLL_CLAMD_HOST=127.0.0.1   # an empty database
node tools/image/check.ts sweetroll --keep                        # listens on 3000
node tools/image/https.ts 3443 http://127.0.0.1:3000 &            # HTTPS, as production needs it
SWEETROLL_APP_URL=https://localhost:3443 npm run test:browser -w @sweetroll/web -- --project=app --project=deployed
```

Measure a server under load: 50 people with a character each, or tables of a GM
and three players. The last run lets 200 tables play at once, each with its
screens and a display open. A run fails when a 95th percentile is over its target:

```sh
node tools/load/characters.ts here=http://127.0.0.1:3000
node tools/load/campaigns.ts here=http://127.0.0.1:3000
node tools/load/tables.ts here=http://127.0.0.1:3000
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
