# W46 How the builder shows a draft in play

Status: Settled on 2026-12-30 while building P6.8, after the owner approved the
screens (W43). The owner can change it.

## Decision

The approved builder shows the sheet as a player would see it while someone edits.
The rules engine stays out of the browser (P6 plan, C5), so the server plays a
sample character:

- `POST /systems/{systemId}/sample` and `POST /extensions/{extensionId}/sample`
  take the sample character that the browser holds and one change to it: a value, a
  resource, an item, an action or a push. They answer with the changed sample, the
  drawn sheet, the roll and what is left in the decks. The changes have the same
  names as those of a real character, so the preview uses the same sheet.
- Nothing is stored. A sample is not a character: it has no owner, no history and
  no campaign, and its dice come from a secret that ends with the server process.
- Only someone who may change the draft can play it.
- A sample that no longer fits the draft, such as one with a value above a new
  maximum, starts anew, and the answer says so (`fresh`).
- An action against another character meets the sample itself, or a fresh character
  of the kind that the action is against. A roll that answers another one answers a
  total of 10.
- A draft with a mistake in it cannot be played. The answer lists the mistakes, and
  the builder keeps showing the last sheet that worked.
- The parser of formulas does run in the browser, in the builder only (about 6 kB).
  It shows formulas in words and finds what uses an attribute. The server decides
  whether a formula is right.

## Why

Compiling and playing a system in the browser would add about 82 kB to the builder
and a second place where rules could work differently. The current app's preview
evaluates one formula or action at a time and never shows a sheet that can be
played.

## Consequences

- `POST /systems/{systemId}/preview`, which compiles a draft, stays as it is.
- The preview needs a connection, as saving a draft does.
