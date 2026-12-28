# W5 Where request budgets are counted

Status: Taken on 2026-12-15. The owner's instruction "Write a plan for this on a branch and start implementation" took the rewrite plan's recommendation.

## Decision

Reads are counted in each process. Writes, uploads and token requests are
counted in PostgreSQL, shared by replicas.

## Consequences

Replaces design Section 14's single shared budget, where a browser read spent
one fifth of a write. The numbers are proposed in
[W19](W19-request-budget-numbers.md). See
[security](../security.md#4-request-budgets).
