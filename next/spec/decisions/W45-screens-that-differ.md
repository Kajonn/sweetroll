# W45 Where the screens differ from the current app

Status: Settled on 2026-12-30 while building P6.7, after the owner approved the
screens (W43). The owner can change it. Later screens add their differences here.

## Decision

The rewrite can do what the current app can do. These things are in another place
or work in another way:

- **Installing** is offered on Account, where the browser allows it, instead of in
  a banner over the characters. The browser's own offer stays.
- **Welcome** is the screen that someone sees who is not signed in. There is no
  separate page that has to be dismissed.
- **Recently opened** is not a list of its own. The characters are in the order in
  which something last happened to them, and the app opens where one was last.
- **Values that the rules need and no sheet shows** are asked for on the sheet only
  while one is missing. After that they are under Manage.
- **Archiving, renaming, duplicating and changing rules** need a connection. The
  current app also queues an archive without one, and then nothing else can be
  sent before it.
- **Signing out** also forgets the last address, so the next person does not start
  on a character that is not theirs.

Systems and extensions:

- **Versions** and **Extensions** are pages of their own instead of parts of the
  library. A version is **withdrawn** where the current app deprecates it.
- **Deleting** a system, or a table that something uses, asks first. Everything else
  in the builder is deleted at once, and one tap on Undo brings it back.
- **Importing** takes a file, not pasted JSON. **Sharing** gives a link that opens
  the creation of a character.
- **Attributes** are edited in their row. There is no "Players can change it": an
  attribute that a formula works out cannot be changed, every other one can. New
  attributes have no kind "Picture"; items have a picture of their own.
- **Identifiers** follow from the names. Only the ones that formulas use (attributes,
  columns, choices before a roll) are shown, as "Name in formulas", and changing one
  changes every formula that reads it.
- **A roll** is a list of parts: dice, attributes, numbers. "Write the formula"
  gives the text for everything else. A push finds the dice that it throws again by
  itself, so nobody has to name them.
- **A new item** offers to add the place for its kind to the sheet, and an attribute
  or action that is on no sheet says so and is put there with one tap.
- **Tables** are edited in fields instead of JSON.
- **All formulas** are listed in Advanced with where they are used, in place of a
  separate list that formulas are chosen from.
- **The preview** is the sheet itself, with dice, in place of a tool that works out
  one formula at a time (W46).
- **The builder of an extension** has the parts Basics and Items. A roll that is like
  one of the system gets formulas of its own, because the rules engine does not let
  an extension share the formulas of its system.
- **Why a roll does not work** is one plain sentence, such as "The number of dice must
  be a whole number and at least 0." The current app shows the words of the engine.
- **What a picture shows** is read out where the picture is on its own. In a list the
  name beside it is enough.

Campaigns:

- **Two places** instead of a row of tabs: Session, where the campaign opens for its
  GM, and Prepare with everything else. A player has one page with their characters,
  notes, items and proposals.
- **Taking back** an invitation, deleting a note and archiving an item do not ask
  first, because each can be undone: a new invitation, or Recover.
- **An invitation** is not read again because someone else joined in the same moment.
  It is only when what it offers changed.
- **A change in a campaign that others change too** goes through by itself. It asks
  only when it would replace a text that the person has not seen.
- **What someone writes** (a note, an item, a proposal) is still there when they come
  back to its screen, for as long as the app is open. Closing the app asks first.
- **Other rules** are tried in a dialog that says who would not fit, before anything
  is changed. There is no separate report page.
- **The text and the readers** of a note or an item are saved with one button. Who may
  no longer read it is taken off before the text changes, and who is new comes after.
- **A proposal's picture** is sent after the proposal, so a picture that fails does not
  lose the text.
- **One's own rolls** are not told as a message: the result is already on the screen.
  Messages of the others also come on the sheet of a character in a campaign.

Scenes and displays:

- **One scene is on the displays**, and every display follows it. A GM shows another
  one with a tap instead of entering an address on each screen (W50).
- **A scene starts with a picture.** The new picture and the scene are made in one
  screen, and tokens get their picture in the same window as their name.
- **Fog is painted on the map**, with a finger, a mouse or the keyboard. The brush is
  as large on the screen as it was, so closer up it draws finer. There are no fields
  for numbers: arrow keys and the space bar do the same without a hand on the map.
- **A token** is dragged, tapped and put, or moved with arrow keys and four buttons.
  Small steps in a row are one change. Its size and place are not typed.
- **What several GMs do at once** goes through by itself. It asks only when both
  moved the same token, and then the first one counts.
- **What someone painted** stays through a lost connection and is sent when they tap
  Reveal again. The current app throws it away.
- **A device that is signed in** is signed out before it becomes a display, and says
  so with the number of changes that would be lost.
- **A display keeps the map it has** until the next one of the same scene is there, so
  the screen does not flicker while fog goes. For another scene, without a connection
  or without permission it is dark at once.

## Why

Each removes a step, a second list of the same things, or a state that needs
explaining.

## Consequences

- The browser tests of the current app for these are proved by journeys that do
  the same in the new way (`tools/parity/map.ts`, `PROVED_IN_REWRITE`).
