# Rewrite P5: scenes and real time

**Status: complete.** Written on owner instruction 2026-12-30 ("Continue with
the whole plan until you reach a point where my input is required"). No question
is open for the owner.

Parent plan: [clean-slate rewrite](2026-12-02-clean-slate-rewrite.md), phase P5
and Section 5.6. Previous phase: [P4 campaigns](2026-12-30-rewrite-p4-campaigns.md).
Behaviour is described in [`next/spec/domain.md`](../../../next/spec/domain.md)
Sections 8.6 and 8.7, [`api.md`](../../../next/spec/api.md) Section 5 and
[`security.md`](../../../next/spec/security.md) Section 4.

## 1. Scope

The parent plan's P5 row lists: scene library, backgrounds, image tokens, fog,
display pairing and stream, campaign and character event streams, physical dice
streams. This plan covers the server and the API: 18 operations of the current
app and the two event streams that replace its polling.

**Not in P5:** the scene editor, the display page, the dice animation and the
client side of the event streams (P6).

## 2. Decisions

Settled as recommended, as the owner asked on 2026-12-29. The owner can change
any of them.

| ID | Question | Settled as |
|---|---|---|
| S1, [W33](../../../next/spec/decisions/W33-scene-shapes.md) | **The `/api/v1` shapes of the scene routes.** | Keep them, with one difference: a command answers without the fog. The fog of a scene grows to hundreds of kilobytes, and every answer is also kept for retries. |
| S2, [W34](../../../next/spec/decisions/W34-scene-bounds.md) | **How much a scene holds.** The current app keeps every stroke and token of a scene in one value, without a limit, and rewrites it with every move. | Tokens and strokes are rows. A scene holds 200 tokens and 50,000 dabs. A stroke that covers the whole scene replaces everything under it. |
| S3, [W35](../../../next/spec/decisions/W35-display-pictures.md) | **What a display downloads.** The current app sends the map as PNG in its full size, up to 16 MB for a detailed one, and keeps the result on disk. | WebP of at most 2,560 pixels a side, about 0.3 MB for the same map. Hidden pixels are painted black first, in the full size. The result is kept in memory. |
| S4, [W36](../../../next/spec/decisions/W36-who-hears-of-a-change.md) | **Who hears of a change.** A player who hears that a hidden note changed learns that there is one. | The command that makes a change names who may hear of it. Nothing is sent to anyone else, and access is checked again when it changes. |
| S5, [W37](../../../next/spec/decisions/W37-one-stream-for-a-table.md) | **Shared throws of simulated dice.** The current app has a stream of its own for them. | One stream for a campaign. It says that there is a throw, and a read gives its launch state. |
| S6 | **What a player gets who asks for a scene.** | `403` for the scene library, as for the images; `404` for a scene by its ID, because players do not learn which scenes there are. |

## 3. Tasks

Each task ends with its tests green, formatting and lint clean and budgets met.
The scenarios are written first, against the current app.

| Task | Work | Done when |
|---|---|---|
| **P5.1 Scenarios first** | Write `scenes-and-displays` (library, fog, tokens, conflicts, pairing, the display's stream and pictures, revocation) and `physical-dice` (prepare, settle, fall back). The runner learns to act as a display and to read an event stream. | Both pass over HTTP against the current app, and every P5 operation has a scenario. |
| **P5.2 Contracts** | Describe every P5 route in `packages/contracts`, with two new kinds: a route for displays and a route that answers a stream. | The contract comparison names only the differences of Section 2. |
| **P5.3 Change events** | Commands say what changed and who may hear of it. One listening connection for each process; streams for a campaign and for a character with heartbeats, limits and slow clients. | A change reaches every process and only who may see it. A stream ends when access does, and nothing is sent for a write that was rolled back. An open stream without changes asks the database nothing. |
| **P5.4 Scenes** | Tables, policy and commands for scenes, fog and tokens; the scene library; images that a scene uses cannot be deleted. | The scene half of `scenes-and-displays` passes against the rewrite, and the access matrix covers the scene routes. |
| **P5.5 Displays** | Pairing codes, credentials, limits for an address; the display's stream; map and token pictures. | `scenes-and-displays` and `knave` pass against the rewrite. Tests of the pixels show that nothing hidden is sent. |
| **P5.6 Simulated dice** | Prepare a throw, settle it through the ordinary roll command, read the throws of a table; off unless the server turns it on. | `physical-dice` passes against the rewrite. |
| **P5.7 Exit** | A load run with 200 tables, inventory, spec and docs. | The exit gate in Section 4 is met. |

## 4. Exit gate

`scenes-and-displays`, `physical-dice` and `knave` pass over HTTP against both
apps in CI. The following hold as well:

- The access matrix covers every scene, display, event and dice route.
- 200 tables at once stay within the targets of design Section 11.4: a 95th
  percentile of 300 ms for reads and writes and 500 ms for rolls, while every
  table has its streams open and refetches what changes.
- A change is visible on a display within one second at the 95th percentile under
  that load.
- An open campaign stream without changes causes no request and no query for that
  person. The parent plan asks this of an idle GM tab; the tab itself follows in
  P6.
- `next.yml` is green.

## 5. Risks

| Risk | Mitigation |
|---|---|
| A display gets something that is hidden | One query decides what a display sees, for the stream and for the pictures. Tests compare pixels and check a token at the edge of the fog |
| An event tells a person of something they may not see | The audience is part of the change, so a command cannot announce without naming it; tests list what a player hears for every kind of change |
| Streams hold connections and memory | Limits for each person, display and process; a slow client keeps one pending message and is cut off after 30 seconds |
| PostgreSQL commits one transaction with a notification at a time | The load run measures it with 200 tables |
| The listening connection breaks | Every stream closes and new ones get `503` until it is back; a client then reads everything again |

## 6. Progress

| Task | State |
|---|---|
| P5.1 | Done: `scenes-and-displays` (two scenarios) and `physical-dice` pass on the current app, in process and over HTTP. The runner also acts as a browser session and as a paired display, and reads event streams |
| P5.2 | Done: contracts for scenes, displays, streams and simulated dice. A group joins the served API, and the comparison, when its routes work |
| P5.3 | Done: every command names the audience of what it changed. `GET /campaigns/{id}/events` and `GET /characters/{id}/events` pass on changes; tests follow the streams as two GMs and three players and check who hears of each kind of thing. The server also stops promptly when clients keep unused connections open |
| P5.4 | Done: scenes, tokens and fog as rows, each token with whether it stands in the open; the scene half of `scenes-and-displays` passes on both apps, and the access matrix covers every scene route |
| P5.5 | Done: `scenes-and-displays` and `knave` pass on both apps. Tests compare every painted pixel with the strokes, look for traces of hidden colours after resizing, and take away the display's access while its map is drawn. Decision [W38](../../../next/spec/decisions/W38-bounds-for-displays.md) bounds the displays of a campaign |
| P5.6 | Done: `physical-dice` passes on both apps. A throw becomes a roll by the path of every other roll, with the dice as they lie. Tests cover the race with the ordinary command, a target that changed, and who sees and hears of a throw |
| P5.7 | Done. See below |

**Exit gate, 2026-12-30.**

- `scenes-and-displays`, `physical-dice` and `knave` pass over HTTP against both
  apps.
- The access matrix covers every scene and campaign route, with the displays of a
  campaign and the throws of a table. The two event streams, the routes of a
  display and the two commands of a throw have tests of their own for who gets in.
- `event-routes.test.ts` counts what an open campaign stream and an open character
  stream ask of the database while nothing changes: nothing. Each process also
  checks its listening connection every 15 seconds and the sign-ins of all open
  streams together once a minute.
- 200 tables at once, with `next/tools/load/tables.ts`: a GM, three players and a
  display each, which keep 1,000 streams open. Somebody at each table does
  something every four seconds on average: 45% rolls, 25% resource changes, 20%
  token moves, 5% fog strokes and 5% notes. Everyone reads again what changed on
  their screen, and the display downloads the map when the fog changes. The map
  has 2,048 × 1,536 pixels. That is 50 commands and 130 reads a second. Server,
  database and load shared one machine with four cores (95th percentile):

  | | Rewrite | At twice the pace | Target |
  |---|---|---|---|
  | Reads | 7.9 ms | 13.4 ms | 300 ms |
  | Notes, resources, tokens and fog | 17.2 ms | 29.7 ms | 300 ms |
  | Rolls | 19.2 ms | 31.1 ms | 500 ms |
  | A roll, until everyone at the table has it | 27.9 ms | 46.2 ms | 1 s |
  | A moved token, until the display shows it | 16.4 ms | 32.9 ms | 1 s |
  | Cleared fog, until the display has the new map | 134.1 ms | 210.8 ms | 1 s |

  At five times the pace one server process cannot keep up and answers part of the
  requests with `503`. Several processes can share the load, because each one
  hears every change; that was not measured.
- When everyone connects again at once, for example after a restart, all 800
  people are back after 2.2 seconds. Decision
  [W39](../../../next/spec/decisions/W39-wait-for-a-connection.md) follows from
  that measurement.

The load run does not include simulated dice, which are off by default. Its
database is new; checked apart, a page of the history of a campaign with 30,000
rolls takes PostgreSQL 0.6 ms. The current app was not measured with this load.
