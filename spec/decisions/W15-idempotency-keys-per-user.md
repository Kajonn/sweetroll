# W15 Idempotency keys are unique per user

Status: Taken on 2026-12-28 ("Accept W15 to W20 as proposed"). Proposed while implementing the command kernel (P1.6).

## Decision

An idempotency key is unique per user, not per user and command. Reusing a
key for a different command is `idempotency_mismatch`.

## Consequences

Design Section 13.1 scoped keys to user and endpoint. One scope keeps one
receipts table simple, and a client that reuses a key for another command has a
bug that the mismatch reports.
