# W9 Documentation

Status: Taken on 2026-12-15. The owner's instruction "Write a plan for this on a branch and start implementation" took the rewrite plan's recommendation.

## Decision

`next/spec/` and `next/spec/decisions/` replace `design_v2.md` at cutover,
when the design moves to `docs/archive/`. Acceptance evidence becomes CI
artifacts plus one short record per release gate. `AGENTS.md` shrinks to about
a page.

## Consequences

The spec states the present; history stays in git and in this log. Status
notes, pull request numbers and acceptance runs of the design are not carried
over. The [ledger](../README.md#ledger) shows where each design section went.
