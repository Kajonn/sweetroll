# W11 Runtime database role

Status: Taken on 2026-12-15. The owner's instruction "Write a plan for this on a branch and start implementation" took the rewrite plan's recommendation.

## Decision

`db:init` runs as a role that owns the schema. The server runs as a role
without DDL rights.

## Consequences

See [api](../api.md#8-storage).
