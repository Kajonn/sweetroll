# W44 What the screens needed from the server

Status: Settled on 2026-12-30 while building P6.7, after the owner approved the
screens (W43). The owner can change it.

## Decision

The approved screens show things that the routes of W25 did not tell. The server
adds them where the client already asks, so that no screen makes more requests:

- `GET /characters/{id}/play` also has the names and versions of the system and
  its extensions (`rules`), the name of the campaign (`campaignName`), whether the
  character can be played (`playable`), and what its reader may do with it as a
  whole (`rights`). Whoever may read the sheet may know the names.
- The activity of an action names the item that the action is from (`entryId`).
  Without it two spears look like one.
- `GET /characters/{id}/applicable-rolls`, also as part of `play`, leaves drawn
  cards out. The current app lists a draw with the number of cards as its total.
  Applying one by its ID still works, as there.

## Why

The current client asks for the campaign and the system in calls of their own to
show two names, and works out from the owner and the members what a person may do.
That repeats the policy of the server in a second place.

## Consequences

- `/play` changes when a campaign or system is renamed. The client reads it again
  with the next change of the character, so an open sheet can show the old name
  until then.
