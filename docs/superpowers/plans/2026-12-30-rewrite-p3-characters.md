# Rewrite P3: characters

**Status: complete.** All tasks are done and the exit gate is met (Section 6).
Written on owner instruction 2026-12-30 ("Continue with
the whole plan until you reach a point where my input is required"). No question
is open for the owner.

Parent plan: [clean-slate rewrite](2026-12-02-clean-slate-rewrite.md), phase P3.
Previous phase: [P2 systems](2026-12-29-rewrite-p2-systems.md).
Behaviour is described in [`next/spec/domain.md`](../../../next/spec/domain.md)
Sections 3, 6 and 8.4 to 8.8, [`rules-language.md`](../../../next/spec/rules-language.md)
and [`api.md`](../../../next/spec/api.md) Sections 3, 4, 6 and 8.

## 1. Scope

The parent plan's P3 row lists: commands, rolls, push, apply roll, entries,
decks, portraits, export and composition changes. This plan covers the server
and the API for **standalone characters**: one owner, no campaign.

**Not in P3:**

- Everything that needs a campaign (P4): placement, controllers, adoption, roll
  audiences other than the owner, targets, responses, `roll-options`, campaign
  templates in the entry picker, and decks shared by a campaign. P3 refuses these
  inputs in the way the current app does for a standalone character.
- Physical dice and event streams (P5). Commands already send change topics.
- The sheet screens (P6).

## 2. Decisions

Settled as recommended, as the owner asked on 2026-12-29. The owner can change
any of them.

| ID | Question | Settled as |
|---|---|---|
| C1, [W25](../../../next/spec/decisions/W25-keep-v1-character-shapes.md) | **The `/api/v1` shapes of the character routes.** | Keep them, as W23 does for systems. Error codes follow W20. Additions: every roll has an ID (C2), and one new read gives the sheet screen all it needs (C4). |
| C2, [W26](../../../next/spec/decisions/W26-one-rolls-table.md) | **Where rolls are kept.** The current app keeps the rolls that can be pushed in a table with a separate ID, and the API gives no ID for the others. | One `rolls` table holds every roll, and activity refers to it. Every answer that contains a roll has its ID. |
| C3, W26 | **When a roll's ID is made.** The spec said that the server records it before evaluating, so that a retry after a crash gives the same dice. | The ID is made in the command and saved with the roll and the receipt in one transaction. A retry then finds the receipt, or nothing was saved and nobody saw a result. |
| C4, W25 | **What the sheet screen reads.** `/api/v1` has the stored values but not the view that the browser draws. | `GET /characters/{id}/play` answers the sheet, its view, art, decks and applicable rolls in one response. The existing sheet read keeps its shape for scripts. |
| C5 | **`POST …/resources/{id}/set`**, a browser route that `/api/v1` lacks. | It is the same command as `PUT …/resources/{id}`, which replaces it. |

## 3. Tasks

Each task ends with its tests green, formatting and lint clean and budgets met.
The scenarios are written first, against the current app.

| Task | Work | Done when |
|---|---|---|
| **P3.1 Scenarios first** | Write `characters` (creation choices, create, list, change, archive and recover, duplicate, transfer, export, activity, and a stranger refused on every route), `character-play` (entries, item actions, reference data, decks, pushes and applying a roll), `character-images` (portrait and item art) and `character-composition` (upgrade, extensions, revert). | All four pass in-process and over HTTP against the current app. |
| **P3.2 Rules and contracts** | Export from `packages/rules` what the server needs for entries and pushes. Describe every P3 route in `packages/contracts`. | The contract comparison covers the character operations of the current document and names only the C1 differences. |
| **P3.3 Schema and policy** | Tables `characters` (composition now and before the last change, state, art), `rolls` and `deck_states`; `activity` refers to its roll and the character's revision. `policy/characters.ts` is one pure function from a principal and a character to rights. | PostgreSQL tests of the constraints. A table test covers owner and stranger, active and archived, session and token, against every right. |
| **P3.4 Create and read** | Creation versions and options, create (presets, initial values, extensions), list, sheet, play read, templates, reference data. | HTTP tests on PostgreSQL for each way to create and each refusal. A version in use stops its system from being deleted, also when the two happen at once. |
| **P3.5 Commands on the sheet** | Fields, resources and entries through one command path: prepare the rules outside the transaction, lock the character, resolve, save. | HTTP tests: limits, replays, stale revisions, archived characters, two commands at once. |
| **P3.6 Rolls** | Actions, item actions, pushes, applying a roll, and decks. | HTTP tests, and a test that a replay never rolls again. `resources`, `rules-data`, `rules-grammar` and `rules-outcomes` pass against the rewrite. |
| **P3.7 The character as a whole** | Rename, archive, recover, duplicate, transfer, export and activity. | `characters` and `character-play` pass against the rewrite. |
| **P3.8 Images** | Portrait and item art on the asset kernel, with art inherited from the item's template. | `character-images` passes against the rewrite. |
| **P3.9 Composition changes** | Options, check and change: one upgrade or one extension at a time, or back to the previous composition. | `character-composition` passes against the rewrite. |
| **P3.10 Exit** | A load tool that sends the same requests to both apps. Inventory, spec and docs. | The exit gate in Section 4 is met. |

## 4. Exit gate

These pass over HTTP against both apps in CI: `characters`, `character-play`,
`character-images`, `character-composition`, `resources`, `rules-data`,
`rules-grammar` and `rules-outcomes`. The following hold as well:

- The character authorization matrix is green.
- The character steps of `sweetroll-dnd5e` (create, add entries, read) work on
  the rewrite.
- Under the current app's load (50 characters, 500 reads, 200 resource changes,
  200 rolls, 8 at a time) the rewrite meets the targets of the product spec: p95
  below 300 ms for reads and writes and below 500 ms for rolls. It is not slower
  than the current app on the same machine.
- `next.yml` is green.

## 5. Risks

| Risk | Mitigation |
|---|---|
| The current character service is about 7,000 lines, and some rules are only in the code | Scenarios first, on every route. Refusals are compared between the two apps |
| A standalone design that does not fit campaigns | The policy function and the tables already have the campaign's place: rolls, activity and decks name their campaign or character. P4 adds columns, not a second path |
| A deleted system leaves a character without rules | Creation and composition changes lock the versions they use; deletion checks under the same lock |

## 6. Progress

| Task | State |
|---|---|
| P3.1 | Done. Eleven scenarios in four files pass in-process and over HTTP against the current app. They call 42 of the 43 character operations; `roll-options` needs a campaign and has its own scenario |
| P3.2 | Done. The contract comparison covers 62 operations; every difference names its decision |
| P3.3 | Done. A fourth table, `character_versions`, names every version a character is on or can go back to. Deleting a system needs no check of its own: the database refuses it |
| P3.4 | Done |
| P3.5 | Done. A sheet command does not retry when the character got other rules in the meantime: the new rules come with a new revision, so the command is stale anyway |
| P3.6 | Done. A pushed roll of a standalone character can be applied to a resource; the current app offers this only in a campaign |
| P3.7 | Done |
| P3.8 | Done. Systems and characters share the code that stores and attaches a picture |
| P3.9 | Done. Extensions that can be added include one that the character has just left, at its latest version; the current app offers only the way back |
| P3.10 | Done. See below |

**Exit gate, 2026-12-30.**

- The eight scenario files (15 scenarios) pass over HTTP against both apps.
- The publish script of `sweetroll-dnd5e` creates its character, adds the
  entries and reads the expected values on the rewrite.
- Load on one machine, one app after the other, with
  `next/tools/load/characters.ts` (95th percentile):

  | | Current app | Rewrite | Target |
  |---|---|---|---|
  | 500 sheet reads | 13.4 ms | 6.7 ms | 300 ms |
  | 200 resource changes | 29.0 ms | 21.0 ms | 300 ms |
  | 200 rolls | 28.9 ms | 20.8 ms | 500 ms |

- A race that the tests found and that is fixed: creating a character and
  deleting its system at the same moment could deadlock. Both now lock systems
  before versions.
