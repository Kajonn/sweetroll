# W3 One API

Status: Taken on 2026-12-15. The owner's instruction "Write a plan for this on a branch and start implementation" took the rewrite plan's recommendation.

## Decision

The browser and personal access tokens use the same `/api/v1` routes, mounted
under `/api` in every environment. The browser-only routes of the current app
go away.

## Consequences

Replaces the two contracts of design Section 13 and 13.3 (browser routes and
the separate public API) and the `/api` prefix that only combined serving had.
See [api](../api.md#1-one-api).
