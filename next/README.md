# Sweetroll (rewrite)

The rewrite described in the [clean-slate rewrite plan](../docs/superpowers/plans/2026-12-02-clean-slate-rewrite.md).
Tasks and progress are in the [P0–P1 implementation plan](../docs/superpowers/plans/2026-12-15-rewrite-p0-p1-implementation.md).

## Layout

| Path | What |
| --- | --- |
| `packages/rules` | The rules engine: package schema, rules language, dice and character resolution. Pure; no I/O. |
| `apps/server` | The HTTP server: platform, command kernel, identity and request budgets. |
| `tools/` | Repository checks, such as line budgets. |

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
node src/db-init.ts    # creates the schema; DATABASE_ADMIN_URL and DATABASE_RUNTIME_ROLE are optional
node src/main.ts       # NODE_ENV defaults to development, which serves /api/dev/signin
```

The scenario suite in `tests/integration/scenarios` runs against it over HTTP
with `SWEETROLL_SCENARIO_TARGET=next`; see that folder's README.

## Rules for code in `next/`

- Source files stay under 500 lines; test files under 1,000 (`npm run budgets`).
- Comments explain why, in the present tense. No plan or task IDs in code.
- Type-only imports use `import type` (Node strips types at run time).
