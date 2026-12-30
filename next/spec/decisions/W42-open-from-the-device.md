# W42 The app opens from the device and asks before it has loaded

Status: Settled on 2026-12-30 with measurements while building P6.6. Choice C6 of
the [P6 plan](../../../docs/superpowers/plans/2026-12-30-rewrite-p6-web.md) is part
of it. The owner can change it.

## Decision

- The server serves the built client from its own address, compressed when it is
  built. There is no second service.
- A service worker keeps every file of one build. Installation is all or nothing,
  and each file is checked against the hash that the build wrote down. The worker
  answers for these files and for the page, and never touches `/api`.
- A new build installs next to the running one and takes over when the person goes
  to another screen. The app looks for one on every start, and once an hour when
  it is shown again.
- A short script in the page asks for the session, opens the character's stream
  and reads the sheet while the app still loads. It also loads the files of that
  screen. The app takes these answers in place of its own first questions.
- The first screen is loaded before anything is drawn, for at most half a second.

## Why

Measured on the throttled phone with a test sheet that has the real sync and draws
little. The first column is of single runs, the others are medians of five:

| Opening a sheet | Before the early script | Now | Current app |
|---|---|---|---|
| First time | 1.97 s | 1.14 s | 2.82 s |
| Again | 0.33 s | 0.27 s | 0.65 s |
| Again, offline | 0.54 s | 0.22 s | 0.36 s |

The page, the app, the session, the stream and the sheet used to follow one
another, and each costs a round trip of 150 ms on such a phone. React also holds a
screen back for 300 ms after it showed that it loads.

## Alternatives

- **Rendering on the server.** It would draw sooner, but needs a second way to
  draw every screen, and the phone at the table opens from the device anyway.
- **Reading the sheet twice**, once at once and once after the stream says
  `ready`. Simpler, but one more read for each open. The early stream keeps the
  order that misses nothing.
- **Workbox** for the worker. The worker is 80 lines without it.
- **Taking over as soon as a new build is there.** The page would start again in
  the middle of what someone types.

## Consequences

- The page's script is allowed by its hash in the content policy, which the
  server computes from the page at its start.
- A screen that has to open fast is listed in `apps/web/tools/early.ts`.
- What the script asks for has to match what the app asks for first. The browser
  tests count the reads of an opened sheet, so a second one fails them.
