# W21 A scenario gates the first phase that can run it

Status: Settled on 2026-12-29 as recommended in the P2 plan (S1). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

A parity scenario belongs to the exit gate of the first phase whose routes
cover it. P2 ends on its own system, extension and system image scenarios. The
12 rules scenarios also create characters, so they gate later phases:

- P3: `resources`, `rules-data`, `rules-grammar`, `rules-outcomes`.
- P4: `card-decks`, `custom-dice`, `dice-pool`, `dynamic-pools`, `ember-trail`,
  `extensions`, `opposed-rolls`.
- P5: `knave`.

## Consequences

The rewrite plan's P2 gate, "all rules scenarios green", could not be met by P2
alone. No scenario is dropped: every one passes before cutover.
