# W22 Draft saves take an optional idempotency key

Status: Settled on 2026-12-29 as recommended in the P2 plan (S2). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

- Saving a system or extension draft accepts an idempotency key and does not
  require one. With a key, a retry returns the first result. Without one, a
  retry of a save that succeeded is a `conflict`, because the revision moved.
- Archiving, recovering, sharing, deprecating and deleting take no key. They set
  a state, so repeating one leaves the same state; a repeated delete is
  `not_found`.
- Every other create, publish and image command requires a key.

## Consequences

`sweetroll-dnd5e` and other scripts that save drafts without a key keep working.
The editor sends a key, so a lost response does not look like someone else's
edit. The command kernel needs a mode that stores no receipt.
