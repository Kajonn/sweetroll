# W47 A draft shows all its wrong formulas

Status: Settled on 2026-12-30 while building P6.8. The owner can change it.

## Decision

The rules stop checking a system or an extension at the first kind of mistake, and
used to stop at the first wrong formula too. They now check every formula and report
each one that is wrong. The formulas of outcomes and details come after the formulas
of the rolls that they read.

Everything else about the findings is unchanged: the same drafts are right or wrong,
and the first finding is the same as before.

## Why

Deleting an attribute can break several formulas at once. The builder lists what is
wrong and leads to each place. With one finding at a time the author would correct one
formula, wait, and find out about the next.

## Consequences

`assessment.diagnostics` in the answers about drafts, and `details.diagnostics` in a
refused publish, can have more than one entry with the code of a wrong formula.

The comparison of publishing on both apps (`tools/parity/publish.ts`) allows further
wrong formulas after the first finding, and nothing else.
