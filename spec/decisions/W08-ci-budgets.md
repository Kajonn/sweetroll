# W8 Formatter, linter and budgets in CI

Status: Taken on 2026-12-15. The owner's instruction "Write a plan for this on a branch and start implementation" took the rewrite plan's recommendation.

## Decision

`next/` uses Biome for formatting and linting, and CI enforces budgets for
file size, bundle size, requests per screen and layout overflow.

## Consequences

The rules coverage plan left linting out; this applies to `next/` only.
