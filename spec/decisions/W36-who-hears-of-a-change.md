# W36 A change names who may hear of it

Status: Settled on 2026-12-30 as recommended in the P5 plan (S4). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

An event says `{ type, id, revision }` ([W4](W04-change-events.md)). Even that can
tell a player something: that there is a hidden note, or that the GM just rolled.

So a command announces a change together with who may hear of it: everyone in the
campaign, its GMs, or people by name. When a thing becomes hidden, those who saw
it until then hear of the change as well, so that it leaves their screen.

A stream knows the role of its person. A command that changes who may do what says
so, and the streams it concerns then check access again before they pass on
anything else. A stream whose person signed out or whose token ended closes within
a minute.

## Consequences

Passing on an event asks the database nothing. A command cannot announce a change
without saying who may hear of it. The data itself still comes only from
authorized reads.
