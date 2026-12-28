# W16 Receipt lifetime and rejected commands

Status: Proposed, waiting for owner confirmation. Made while implementing the command kernel (P1.6).

## Decision

Every receipt replays for 30 days and is then pruned; after that the key runs
as a new command, still subject to revision checks. A rejected command stores no
receipt, so a retry with the same key runs again.

## Consequences

Design Section 13.1 kept system authoring receipts for one day, others for
30 days, followed by a seven-day grace period with a "replay expired" answer, and
the dice-pool rules kept receipts for rejected rolls. Without the grace answer
there is one rule; a rejected command changed nothing, so running it again is
safe. The refused claim of an archived character (H12) already keeps no
receipt.
