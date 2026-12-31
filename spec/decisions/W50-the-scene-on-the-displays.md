# W50 A campaign has one scene on its displays, and they follow it

Status: Settled on 2026-12-31 while building P6.10, after the owner approved the
screens (W43). The owner can change it.

## Decision

- A GM chooses the scene that the displays of a campaign show, or that they show
  nothing: `PUT /campaigns/{id}/shown-scene`. All displays of a campaign show the
  same one. Nothing is shown until a GM says so, also when a scene is new.
- A display opens `GET /displays/{id}/events` and needs nothing but its own ID and
  secret. It gets the scene that is shown, as players may see it, every change of
  it, the next scene when a GM shows another one, and `nothing` when none is shown.
- The stream of one scene, `GET /displays/{id}/scenes/{sceneId}/events`, stays as it
  is in the current app, for scripts.
- `GET /campaigns/{id}/overview` tells GMs which scene is shown and which is the
  newest. A scene has the name of its picture, in the list and by itself.

## Why

In the current app the address of the display names the scene:
`/display?sceneId=…`. Someone has to type the ID of a scene on a tablet, and again
for every other scene. The approved Session screen says which scene is "on the table
display", and the design's demonstration changes the scene from the GM's phone
(design Section 17.9a), so the campaign has to know it.

## Consequences

Who has two screens at the table that should show two scenes cannot do that from the
app. A script still can, with the stream of one scene.
