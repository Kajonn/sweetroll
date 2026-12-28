# W20 Error code names

Status: Proposed, waiting for owner confirmation. Made while implementing the HTTP kernel (P1.5).

## Decision

Errors use `bad_request`, `unauthenticated`, `forbidden`,
`insufficient_scope`, `not_found`, `conflict`, `idempotency_mismatch`,
`too_large`, `unprocessable`, `rate_limited`, `internal` and
`temporarily_unavailable`.

## Consequences

The current app uses `unauthorized` and `stale_revision` and several 422
codes; scripts that match those names change at cutover. `insufficient_scope`
is not implemented yet, because no scoped route exists. See
[api](../api.md#2-errors).
