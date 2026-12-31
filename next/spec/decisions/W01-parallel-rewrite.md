# W1 Parallel rewrite with reuse

Status: Taken on 2026-12-15. The owner's instruction "Write a plan for this on a branch and start implementation" took the rewrite plan's recommendation.

## Decision

Build the rewrite in `next/`, next to the current app, and reuse the rules
engine and the scenario suite (option C of the [rewrite plan](../../../docs/superpowers/plans/2026-12-02-clean-slate-rewrite.md), Section 8). The current
app is frozen to bug fixes, and each fix adds a parity test.

## Consequences

The current app's structure is what the rewrite replaces, so the design's
module rules, module table, interface sketch and source layout (design Sections
11.1 to 11.3 and 11.6), its increment plan and status notes (Sections 17.2 to
17.9c and 18.2) and its deployment section are not carried into the spec. The
rewrite plan's phases P0 to P7 replace the increments, and P7 settles
deployment.
