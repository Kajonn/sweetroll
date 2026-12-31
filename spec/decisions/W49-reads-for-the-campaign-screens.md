# W49 What the campaign screens needed from the server

Status: Settled on 2026-12-30 while building P6.9, after the owner approved the
screens (W43). The owner can change it.

## Decision

As with the sheet (W44), the server tells what the approved screens show, so that
no screen asks for one thing after the other:

- `GET /campaigns/{id}/overview` has what every screen of a campaign needs: the
  campaign, what the reader is in it, the names of the rules, everyone in it by name,
  the characters offered to the reader, and how much there is of everything. The
  numbers of what is prepared are only for GMs, and count what this GM can read.
- `GET /campaigns/{id}/session` has the characters that are not archived, each as
  `GET /characters/{id}/play` has it, and once for all of them the decks. A GM gets
  every character, a player those they control. Later changes are read one
  character at a time from `/play`.
- `GET /campaigns/{id}/characters` also has the picture of each character, who
  brought it in and, for GMs, to whom it is offered.
- `GET /campaigns/{id}/creation-options` has what a character of the campaign can be,
  by its rules with their extensions. Every member may read it. The route for a
  version of a system answers only who may use that system, so a player of a GM's
  own system could not make a character without knowing the ID of its kind.
- `GET /campaigns` also says what the reader is in each campaign, who runs it, its
  system and the names of the characters that the reader plays.
- The activity of a campaign names who did something, the note, and for a roll the
  character, the action and its item, together with the roll. The names of the
  action and the item are kept with the activity when the roll is made, so they stay
  right when an item is renamed or gone. The audit log keeps only the IDs.
- The review of an invitation names the system.
- The change stream of a character also tells of what the others at its table do: rolls
  and notes, to whom may see them. A roll says of which character it is, so a sheet
  can leave its own state alone when someone else rolls, and the stream of a
  character tells of its own roll once. A token that may read characters and not
  campaigns hears nothing of the others.

A roll that everyone in the campaign sees tells them the name of the character, as
the approved drawing of the player's campaign shows. The current app shows only who
rolled. Whoever wants to keep a name to the GMs rolls for the GMs only. A list of
whom a roll can be against already names every character of the campaign.

An account can have no name. The server says so with `null`, and the client finds
the word for it.

## Why

A session with twelve characters would take fourteen requests with the routes of
W27, and each of the current app's boards asks again every 15 seconds. With these
reads the screen opens with four, and the change stream says what to read again.

## Consequences

- A session is as large as the sheets in it. It comes in pages of up to 100
  characters; a campaign holds at most 200.
- The export of a campaign keeps its form: its activity names the rolls, and the
  rolls have a list of their own.
