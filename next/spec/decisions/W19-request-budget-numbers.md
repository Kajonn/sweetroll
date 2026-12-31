# W19 Request budget numbers

Status: Taken on 2026-12-28 ("Accept W15 to W20 as proposed"). Proposed while implementing the HTTP kernel (P1.5).

## Decision

Per user and minute: 600 reads in each process, so the limit grows with the
number of replicas; 120 writes, 12 validations, 6 publications and 30 uploads in
PostgreSQL. Requests without a principal: 120 per client IP in each process.
Reads with a bearer token count as reads.

## Consequences

The current app counted every public API request, reads included, against
the 120 budget, and a browser read as one fifth of a write.
