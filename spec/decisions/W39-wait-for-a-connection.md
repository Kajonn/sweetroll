# W39 Waiting for a database connection

Status: Settled on 2026-12-30 from measurements while building P5.7. The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

- A request waits up to 2 s for a free or a new database connection before it
  answers `503`. The current app gives up after 250 ms.
- A client that lost its event stream waits a random time of up to 3 s before it
  connects again and reads what it shows.

## Why

When a server restarts, or loses its listening connection, everyone who has a
campaign open connects again and reads what they show. For 200 tables that is 800
people with one stream and four reads each. Measured on the development machine,
with one server process:

| Wait for a connection | Clients return | Refused | A person waits (p95) | Everyone is back after |
|---|---|---|---|---|
| 250 ms | all at once | 103 | 2.1 s | 2.2 s |
| 2 s | all at once | none | 2.0 s | 2.2 s |
| 250 ms | spread over 3 s | none | 30 ms | 3.0 s |
| 2 s | spread over 3 s | none | 36 ms | 3.0 s |

The longer wait turns refusals into a short delay, and the work takes the same
time. Spreading the clients out makes the delay unnoticeable.

## Consequences

A database that cannot be reached and does not refuse either makes a request wait
2 s for its `503`. One that refuses connections still answers at once.
