# W37 One event stream for a table, also for simulated dice

Status: Settled on 2026-12-30 as recommended in the P5 plan (S5). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

A shared throw of simulated dice is one more kind of change on the campaign's
event stream. Who may see the roll hears of the throw and reads its launch state,
and later its settled dice, with `GET /campaigns/{campaignId}/physical-rolls`.

The current app has a separate stream for throws, which reads the database every
five seconds for each open tab.

## Consequences

A tab holds one stream instead of two. A viewer's animation starts one short read
later; the launch state says when the throw began, so it still ends with the
others.
