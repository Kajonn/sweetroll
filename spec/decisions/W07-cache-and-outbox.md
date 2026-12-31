# W7 Server cache and outbox

Status: Taken on 2026-12-15. The owner's instruction "Write a plan for this on a branch and start implementation" took the rewrite plan's recommendation.

## Decision

The client keeps a persisted server cache and an outbox of commands, and
shows the cache with pending commands applied. Nothing else is stored.

## Consequences

Replaces the saved copy and newest view model of design Section 8 and the
session view decisions of 2026-11-24 (H24), and keeps their guarantees. See
[offline](../offline.md).
