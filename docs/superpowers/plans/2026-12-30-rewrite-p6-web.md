# Rewrite P6: web client

**Status: complete.** Written on owner instruction 2026-12-30 ("Continue with
the whole plan until you reach a point where my input is required"). The base
(P6.1–P6.6) needed nothing from the owner. The screens (P6.7–P6.12) followed the
owner's approval of the wireframes (P0.5) and the terms (P0.6); P6.3 delivered
both for review.

Parent plan: [clean-slate rewrite](2026-12-02-clean-slate-rewrite.md), phase P6.
Previous phase: [P5 scenes and real time](2026-12-30-rewrite-p5-scenes.md).

## 1. What this phase delivers

A new web client in `next/apps/web` for everything the server does since P5, with
the task-first screens of decision W13. It replaces the client in `web/`. The
exit gate is the parent plan's: all browser journeys green at 360, 768 and
1280 px, offline and with several tabs, and the targets of its Sections 2.1 and
2.2 met on the throttled phone.

| Measure | Current app | Target |
|---|---|---|
| Sheet open on the throttled phone | 3.27 s | ≤ 1.5 s |
| Same sheet again, also offline | 1.20 s, 0.58 s offline | ≤ 0.5 s |
| JavaScript before the first screen, gzip | 291 KB | ≤ 120 KB |
| API calls to open a sheet | 8 | ≤ 2 |
| Requests of an idle GM tab | 20 a minute | none |

## 2. Choices

Each has a clear recommendation, so it is taken here and recorded as a decision
when its task is done. The owner can change any of them.

| ID | Choice | Why |
|---|---|---|
| C1 | React 19, Vite, TanStack Query and a 2 KB router (`wouter`); the browser's own `<dialog>` and popover; CSS modules on semantic tokens. | Measured with gzip: React 69 KB, Query 10 KB, `wouter` 2 KB. TanStack Router would add 28 KB and a dialog library 15 KB, out of a budget of 120 KB. |
| C2 | The client's types come straight from `packages/contracts`: `call("GET /characters/{characterId}/play", …)` knows its input and output. Only types are imported, so no schema reaches the browser. | One source, no generated file, and a changed route fails the type check. |
| C3 | One IndexedDB database per account, with a store for cached reads and one for the outbox. Signing out, another account and lost access clear what they cover. | Private data cannot leak between accounts, and clearing is one step. |
| C4 | A command keeps the key and the revision it was first sent with. The next command of the same character takes the revision that the answer gave. A `409` stops the character's queue and asks the person, but only when the change would overwrite something that someone else changed (decision [W52](../../../next/spec/decisions/W52-when-a-change-asks.md)). | A retry always asks for exactly the same thing, so nothing happens twice. |
| C5 | Estimates come from a small module in `packages/rules` that changes the shown sheet: fields and resources. Computed values keep their last known value until the server answers. | As today. The full engine needs the package and a JSON schema validator in the browser, which costs more than the whole budget. |
| C6 | The server also serves the built client, compressed ahead of time, as one container does today. | One origin, no second service, fewer bytes on a slow phone. |
| C7 | Every design component has stories. A script opens each story at 360, 768 and 1280 px in light and dark and checks overflow, words broken in the middle, target size and axe rules. | Finding U2 came from tests that did not look for it. A story tool of its own is not needed for that. |
| C8 | Texts live next to their feature as typed messages with plural forms, in English; another language is one more file, loaded when chosen. | The texts of a screen load with the screen. |
| C9 | Browser journeys run against the rewrite's own server with a database of its own, at the three widths, in parallel. | Same as production, and the job stays short. |

## 3. Tasks

| Task | Delivers | Done when |
|---|---|---|
| P6.1 Workspace | `apps/web` with Vite, type check, unit tests, a story page, bundle budget per route and CI. | A first page builds, is tested in Chromium in CI and is inside the budget. |
| P6.2 Design system | Tokens for light and dark, and the components that the screens share: buttons, resource control, roll button, roll result, fields, menu, dialog, sheet section, list, status indicator, notices, tabs. | Every component has stories that pass the checks of C7. |
| P6.3 Wireframes and terms (P0.5, P0.6) | Wireframes made of the real components, on phone and desktop: player sheet (Play, Manage), GM session, system builder, and the way between screens. A recommendation for each open term. | Sent to the owner. |
| P6.4 Shell | Session, sign-in, navigation by role, theme, texts, account, error pages, routes that load on demand. | Someone signs in, changes a preference and signs out, at three widths. |
| P6.5 Sync | Cached reads, outbox, editing lock, change streams, estimates and review, as in [offline](../../../next/spec/offline.md). | Unit tests cover each state of the spec's table; browser tests cover offline, two tabs, a lost answer, a conflict, revoked access and full storage. |
| P6.6 Offline shell and speed | Service worker, served by the rewrite, `tools/baseline` with a target for the rewrite. | The app opens without a network; the first numbers against Section 1. |
| **Owner** | Approves the wireframes and the terms. | Approved 2026-12-30 (decision [W43](../../../next/spec/decisions/W43-approved-screens.md)). |
| P6.7 Characters | Library, create, sheet (Play and Manage), activity, rules changes. | Player journeys. |
| P6.8 Systems | Library, builder, preview, publish, versions, extensions. | Creator journeys. |
| P6.9 Campaigns | Session, characters, notes, members, invitations, items, proposals, settings. | GM and table journeys. |
| P6.10 Scenes and displays | Scene editor, fog and tokens, display pairing, the display. | Display journeys. |
| P6.11 Simulated dice | The 3D throw. | Dice journeys. |
| P6.12 Exit | Every browser row of the parity inventory proved; Section 1 met. | The gate of Section 1. |

The parent plan orders the screens "P2–P5". Characters come before systems here,
because the player sheet has the strictest targets and is what most people see.

## 4. Risks

| Risk | Answer |
|---|---|
| The sync layer is the riskiest part | It is built before any screen, without React, and tested against a server that loses answers, answers late and refuses. |
| The owner wants other screens after they are built | The wireframes are made of the real components, so they show what will be built; screens start after approval. |
| The JavaScript budget is lost bit by bit | CI fails when a route grows past its budget. |
| Safari and Firefox behave differently | Journeys run in Chromium on every push. The sync journeys also run in Firefox and WebKit before the exit gate; both need a download, so CI has to do it. |

## 5. Progress

| Task | State |
|---|---|
| P6.1 Workspace | Done (decision [W40](../../../next/spec/decisions/W40-web-client-base.md)) |
| P6.2 Design system | Done; the first page loads 67.5 KB of JavaScript, gzip |
| P6.3 Wireframes and terms | Made as stories (`src/design/wireframes/`) and in the [glossary](../../../next/spec/glossary.md). The owner approved both as recommended on 2026-12-30 (decision [W43](../../../next/spec/decisions/W43-approved-screens.md)) |
| P6.4 Shell | Done: 85 KB of JavaScript before the first screen. The server serves the client, so the browser tests run against the real thing |
| P6.5 Sync | Done, with nine journeys in a browser against the real server. They found that a sheet stayed visible for up to a minute after its access was lost, which is fixed |
| P6.6 Offline shell and speed | Done (decision [W42](../../../next/spec/decisions/W42-open-from-the-device.md)). First numbers with a test sheet that draws little: 1.12 s, again 0.24 s, offline 0.22 s, 92 KB of JavaScript, 2 reads and 1 stream, no requests of an idle tab. The current app, measured again with the corrected script: 2.82 s, 0.65 s, 0.36 s |
| P6.7 Characters | Done. The sheet can be played: values, resources, rolls with their choices, pushes, cards, items, the review of a refused change (decision [W44](../../../next/spec/decisions/W44-api-for-the-screens.md)). The library (search, archived, copy, offline), creating, and Manage: name, picture, export, archive, other rules and extensions with the check before, rules texts, and the activity of one and of all characters. Journeys run at three widths, one of them on every starter system with the keyboard alone; decision [W45](../../../next/spec/decisions/W45-screens-that-differ.md) says what differs from the current app. A real sheet on the throttled phone (medians of 5, local server, 2026-12-30): first open 1.40 s, again 0.42 s, offline 0.33 s, 116 KB of JavaScript (gzip) before the sheet shows and 5 KB for its dialogs after it, 2 reads and 1 stream, no request from an idle tab. |
| P6.8 Systems | Done. The library, making a system from nothing, from a starter or from a file, sharing, versions, publishing with the check of what characters could lose, and extensions. The builder has the six approved parts with a live preview that rolls (decision [W46](../../../next/spec/decisions/W46-preview-of-a-draft.md)), names every formula that is wrong (W47), saves by itself, undoes, and asks when two devices changed a draft. Extensions use the same builder (W48). `creator.spec.ts` goes from the builder to a played character for every kind of dice and outcome. Each screen that a journey checks is now read in light and in dark. The builder loads 117 KB of JavaScript (gzip). The parts of the old rules journeys that need a GM wait for P6.9. |
| P6.9 Campaigns | Done. Invitations, the session board for GMs and the player's page, characters of the campaign, notes, members, rules and extensions, items and proposals, settings, export, and the activity (decision [W49](../../../next/spec/decisions/W49-reads-for-the-campaign-screens.md)). A campaign has one stream and no polling. The journeys with several people found four things that are fixed: players who joined in the same moment had to read their invitation again, changes made just before leaving a sheet waited until it was opened again, and a sheet did not say that it was offline when the device could store nothing, or said so when only the sign-in was over |
| P6.10 Scenes and displays | Done. The scenes of a campaign with their pictures, an editor for fog and tokens with mouse, touch and keyboard, the displays with their codes, and the page that a display shows. A campaign has one scene on its displays and they follow it without a new address (decision [W50](../../../next/spec/decisions/W50-the-scene-on-the-displays.md)). The scene is on the session page too. The journeys read the colors that a display really draws, and check that it never asks for, gets or keeps anything that players do not see. They found that a keyboard did not get to the map when a new token was to be placed, and that a part of a screen that loads later kept its first content; both are fixed. The editor loads 120 KB of JavaScript (gzip), and a display 108 KB. |
| P6.11 Simulated dice | Done. The dice of a roll fall over the sheet, the player's page and the board, for whoever throws them and for everyone at the table who may see the roll. They fall as in the current app, bit for bit: eight of its throws are kept with their digests and checked in the unit tests and in the browser. A throw is computed first and then shown, as large as its place allows, and 50 dice are the most (decision [W51](../../../next/spec/decisions/W51-how-dice-fall.md)). How the dice fell is kept with the roll before the server hears of it, so a lost answer does not throw them again. Journeys read the color of the dice that are really drawn and compare what they show with the saved roll. They found that an old result stayed beside the falling dice; it now goes when they begin to fall. The scene editor no longer loads the list of scenes. |
| P6.12 Exit | Done; the numbers are in the [record](../../acceptance/rewrite-p6-2026-12-31.md). One journey plays a whole adventure with a game master and three players, through the screens alone. It found that a change could ask a needless question (decision [W52](../../../next/spec/decisions/W52-when-a-change-asks.md)). 21 pictures of the main screens are compared in CI. All components and the sync, starter and adventure journeys also run in Firefox and WebKit. Firefox showed that a button which switched itself off lost the focus; such buttons now keep it. The sheet had split into 22 small files and opened too slowly; it comes in 10 now, and CI counts them. Every browser row of the parity inventory is proved except the 13 for a hosted site, which belong to [P7](2026-12-31-rewrite-p7-cutover.md). |
