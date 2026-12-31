# The rewrite takes the place of the app

`next/` becomes the repository, and the app that was here goes. It stays in the
history with the tag `legacy-final`. The script `next/tools/cutover/run.sh` made
this change from `main`; what it cannot move, `by-hand.patch` of the same folder
changes. **Read that patch: everything else is only at another place.**

## What goes

| What | Why it can go |
|---|---|
| `src/`, `web/`, `database/` | The rewrite does what they do. The [inventory](https://github.com/Kajonn/sweetroll/blob/legacy-final/next/spec/parity-inventory.md) names what proves it for every route and every test. |
| `tests/`, but the scenarios | They test what goes. The scenarios are in `scenarios/` and run in CI. |
| `design_v2.md`, `docs/contracts/`, `docs/operations/`, `docs/api/`, `docs/ui/` | `spec/`, the generated `openapi.json`, `docs/operations.md`, `docs/api/`. The design is in `docs/archive/`. |
| Plans and records of the app | They are about what goes. Those of the rewrite stay. |
| `scripts/`, `ops/`, `compose.pitr.yaml` | `ops/` and `tools/` of the rewrite. |
| Workflows: the app's CI and its hosted scene run | `ci.yml` is now that of the rewrite. The hosted journeys are part of **Deploy PR to acceptance**. |

## What is different for a deployment

Another image, another schema and an empty database. The settings that are new or
have another meaning are in `docs/operations.md`.

## Taking it back

Deploy `legacy-final` with a new database of its own.
