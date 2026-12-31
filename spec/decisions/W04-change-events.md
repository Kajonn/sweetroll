# W4 Change events instead of polling

Status: Taken on 2026-12-15. The owner's instruction "Write a plan for this on a branch and start implementation" took the rewrite plan's recommendation.

## Decision

Server-sent events that carry only `{ type, id, revision }` tell campaign and
character views to refetch. Paired displays keep their snapshot stream.

## Consequences

Replaces the 15-second roster and content refresh, the three-second activity
refresh and the 30-second sheet refresh (design Sections 4.2, 7.2, 7.5, 8, 10.2
and 11.5). See [api](../api.md#5-real-time).
