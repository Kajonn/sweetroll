# W33 Keep the `/api/v1` shapes of the scene routes; commands answer without the fog

Status: Settled on 2026-12-30 as recommended in the P5 plan (S1, S6). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

The routes for scenes, tokens, fog and paired displays keep their paths, inputs
and results. Error codes follow [W20](W20-error-codes.md).

A command on a scene answers with the scene as `GET /scenes/{sceneId}` gives it,
but without `fog`. The fog is a list of every stroke since the last background.
It grows to hundreds of kilobytes, the client that sent a stroke knows it, and
every answer is also kept for a day so that a retry gets the same one.

A scene and everything on it answers `404` to a member who is not a GM, because
players do not learn which scenes there are. The scene library answers `403`, as
the campaign's images do.

The routes that a display uses were outside `/api/v1` and are now part of it:
`/displays/redeem` and `/displays/{displayId}/scenes/{sceneId}/…`.

## Consequences

A client that needs the fog after a conflict reads the scene. Scripts for scenes
work on both apps unless they read `fog` from the answer of a command.
