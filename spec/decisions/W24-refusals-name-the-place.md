# W24 A refused preview or publication names the place in the draft

Status: Settled on 2026-12-30 while building P2.7 and P2.8. The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

A preview or publication that is refused because of a formula answers with the
same diagnostics as the draft's assessment, each with a JSON Pointer into the
draft, such as `/expressions/0/source`. The current app sends an empty `path`
there and the pointer only in the assessment.

## Consequences

An editor can show the finding next to the formula without another request. A
client that ignores `path` is not affected. The publish-parity tool allows this
one difference, in this direction only.
