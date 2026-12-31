# W32 The export of a campaign is a read

Status: Settled on 2026-12-30 while the P4 export was written. It follows from [W29](W29-visibility-at-read.md); the owner can change it.

## Decision

An export reads the campaign at one moment and stores nothing. The request keeps
its idempotency key, because the shape of the route stays
([W27](W27-keep-v1-campaign-shapes.md)), but the key has no effect: a retry reads
the campaign as it is then.

## Consequences

The current app stores each export for a day and answers a retry from that copy.
The copy is up to 10 MiB, and it can still hold what the GM may not see any more.
An export changes nothing, so doing it twice does no harm.

The limits stay: 10,000 records and 10 MiB.
