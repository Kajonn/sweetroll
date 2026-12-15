# Sweetroll (rewrite)

The rewrite described in the [clean-slate rewrite plan](../docs/superpowers/plans/2026-12-02-clean-slate-rewrite.md).
Tasks and progress are in the [P0–P1 implementation plan](../docs/superpowers/plans/2026-12-15-rewrite-p0-p1-implementation.md).

## Layout

| Path | What |
| --- | --- |
| `packages/rules` | The rules engine: package schema, rules language, dice and character resolution. Pure; no I/O. |
| `apps/` | The server and the web app (added in later tasks). |
| `tools/` | Repository checks, such as line budgets. |

## Work locally

Use Node.js 24. Node runs the TypeScript sources directly; `tsc` only typechecks.

```sh
cd next
npm ci
npm run check        # format, lint, typecheck, budgets, tests
npm run format       # apply formatting
```

## Rules for code in `next/`

- Source files stay under 500 lines; test files under 1,000 (`npm run budgets`).
- Comments explain why, in the present tense. No plan or task IDs in code.
- Type-only imports use `import type` (Node strips types at run time).
