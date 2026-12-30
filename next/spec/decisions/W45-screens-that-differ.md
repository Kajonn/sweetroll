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

## Why

Each removes a step, a second list of the same things, or a state that needs
explaining.

## Consequences

- The browser tests of the current app for these are proved by journeys that do
  the same in the new way (`tools/parity/map.ts`, `PROVED_IN_REWRITE`).
