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

## Why

Each removes a step, a second list of the same things, or a state that needs
explaining.

## Consequences

- The browser tests of the current app for these are proved by journeys that do
  the same in the new way (`tools/parity/map.ts`, `PROVED_IN_REWRITE`).
