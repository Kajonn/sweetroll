# W28 A member who may not do something gets `403 forbidden`

Status: Settled on 2026-12-30 as recommended in the P4 plan (G2). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

- What a person cannot see reads as `404 not_found`: a campaign they are not in, a
  sheet they do not control, a note that is not for them.
- A member who sees the thing but whose role does not allow the command gets
  `403 forbidden` with a message that names who may.

## Consequences

The current app answers `404` to a player who tries most GM commands, also on
their own campaign. A client could not tell a missing campaign from a missing
right. Members know that their campaign exists, so nothing is disclosed.

The scenarios that run against both apps name this one difference in their runner.
