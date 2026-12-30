# Rewrite P4: campaigns

**Status: in progress.** Written on owner instruction 2026-12-30 ("Continue with
the whole plan until you reach a point where my input is required"). No question
is open for the owner.

Parent plan: [clean-slate rewrite](2026-12-02-clean-slate-rewrite.md), phase P4.
Previous phase: [P3 characters](2026-12-30-rewrite-p3-characters.md).
Behaviour is described in [`next/spec/domain.md`](../../../next/spec/domain.md)
Section 8, [`security.md`](../../../next/spec/security.md) Section 1 and
[`api.md`](../../../next/spec/api.md) Sections 3, 4 and 8.

## 1. Scope

The parent plan's P4 row lists: membership, invitations, claim and adopt, content
and visibility, templates with revisions and audiences, proposals, rolls and
activity with audiences, and campaign extensions. This plan covers the server and
the API: 65 operations, 58 of them under campaigns and content.

**Not in P4:**

- Scenes, display pairing, event streams and physical dice (P5). Campaign images
  are in P4, because they are a list of files; scenes that show them are not.
- The campaign screens (P6).

## 2. Decisions

Settled as recommended, as the owner asked on 2026-12-29. The owner can change
any of them.

| ID | Question | Settled as |
|---|---|---|
| G1, [W27](../../../next/spec/decisions/W27-keep-v1-campaign-shapes.md) | **The `/api/v1` shapes of the campaign routes.** | Keep them, as W23 and W25 do. Error codes follow W20. |
| G2, [W28](../../../next/spec/decisions/W28-members-get-forbidden.md) | **What a member is told who may not do something.** The spec says `403 forbidden`; the current app answers `404` for most of them. | Follow the spec. What a person cannot see stays `404`. |
| G3, [W29](../../../next/spec/decisions/W29-visibility-at-read.md) | **Where the audience of an activity entry is kept.** P1 gave each entry its own audience. A note can be shared or hidden later, and then the entry has to follow. | Not stored. An entry names its source (a roll, a note, a character), and the reader query asks the source who may see it. |
| G4, [W30](../../../next/spec/decisions/W30-current-template-only.md) | **Whether old contents of a campaign template are kept.** The current app keeps every one in a table that nothing reads. | Keep the current content and its number. Placed copies carry their own snapshot, and the audit log says who changed what. |
| G5 | **Campaign settings.** The spec names three: character ownership, the default roll audience and several characters per player. The current app offers no way to change any of them. | Not built. A campaign has the values that the current app uses: ownership as in Section 8.4, rolls shown to the campaign, any number of characters. |
| G6 | **Locks in a busy campaign.** The current app locks the campaign row for every roll, so rolls wait for each other. | Play shares the campaign's lock and holds only its character's; changes to the campaign take it alone. A shared deck has a lock of its own. |

## 3. Tasks

Each task ends with its tests green, formatting and lint clean and budgets met.
The scenarios are written first, against the current app.

| Task | Work | Done when |
|---|---|---|
| **P4.1 Scenarios first** | Write `campaigns` (lifecycle, activity, export), `campaign-membership` (roles, leaving, invitations, assign, claim, adopt and return), `campaign-content`, `campaign-templates` (templates, proposals, art, placement on a sheet) and `campaign-images`. | All five pass in-process and over HTTP against the current app, and every campaign operation outside scenes has a scenario. |
| **P4.2 Contracts** | Describe every P4 route in `packages/contracts`. | The contract comparison covers the campaign operations and names only the differences of Section 2. |
| **P4.3 Schema and policy** | Campaign tables; characters in campaign custody; rolls with an audience, target and response; shared decks. `policy/campaigns.ts` says who may do what and which audiences a person reaches. | PostgreSQL tests of the constraints. The authorization matrix is generated from the policy table: role, membership, audience, ownership. |
| **P4.4 Campaigns, members and invitations** | Create, read, change, archive, recover, roles, removal, invitations. | `campaign-isolation` and the first half of `campaign-membership` pass against the rewrite. |
| **P4.5 Characters in a campaign** | Create, assign, claim, adopt, return; the character routes for controllers and GMs. | `campaign-membership` passes against the rewrite. |
| **P4.6 Rolls at the table** | Audiences, targets, responses, roll options, shared decks, activity. | `card-decks`, `custom-dice`, `dice-pool`, `dynamic-pools` and `opposed-rolls` pass against the rewrite. |
| **P4.7 Content** | Notes with audiences, grants, hiding, recovery and preview. | `campaign-content` passes against the rewrite. |
| **P4.8 Templates and proposals** | Campaign items, their art, sharing and preview, placing them on a sheet; proposals and their decision. | `campaign-templates` passes against the rewrite. |
| **P4.9 Images and rules** | Campaign images; composition options, check and change for a campaign with all its characters. | `campaign-images`, `extensions` and `ember-trail` pass against the rewrite. |
| **P4.10 Exit** | Export, a campaign load tool, revocation and object reference tests, inventory, spec and docs. | The exit gate in Section 4 is met. |

## 4. Exit gate

These pass over HTTP against both apps in CI: the five new scenario files,
`campaign-isolation`, `card-decks`, `custom-dice`, `dice-pool`, `dynamic-pools`,
`ember-trail`, `extensions` and `opposed-rolls`. The following hold as well:

- The campaign authorization matrix is green.
- A removed member loses every campaign read and command at once.
- An ID from another campaign reads as `404` on every route that takes one.
- Campaign commands have a 95th percentile of at most 100 ms under the current
  app's load, and are not slower than in the current app on the same machine.
- `next.yml` is green.

## 5. Risks

| Risk | Mitigation |
|---|---|
| The campaign code is about 13,800 lines and its rules are spread over nine files | Scenarios first, on every route; refusals are compared between the two apps |
| A character gets a second set of rules when it joins a campaign | One policy function and one command path for both; placement is a fact that the policy reads |
| Campaign and character locked in different orders | Always the campaign first, then characters in ID order, then a deck. A character that changed campaign in between is refused as stale |
| A member learns something after leaving | Access is read inside every command and read, also when a retry gets a stored answer |

## 6. Progress

| Task | State |
|---|---|
| P4.1 | Done 2026-12-30: 12 scenarios in five files pass against the current app in-process and over HTTP. Every campaign operation outside scenes and displays has a scenario |
| P4.2 | Done 2026-12-30: every campaign route outside scenes and displays has a contract. The comparison names only the differences of Section 2 and [W27](../../../next/spec/decisions/W27-keep-v1-campaign-shapes.md) |
| P4.3 | Done 2026-12-30. `http/campaign-access.test.ts` asks every campaign route as an owner, a co-GM, two players, a removed member and a stranger, and with things of another campaign; it fails when a route has no row. `features/campaigns/visibility.test.ts` compares who sees notes, rolls and templates by audience |
| P4.4 | Done 2026-12-30 |
| P4.5 | Done 2026-12-30 |
| P4.6 | Done 2026-12-30 |
| P4.7 | Done 2026-12-30 |
| P4.8 | Done 2026-12-30 |
| P4.9 | Done 2026-12-30. A move of a campaign compares the two versions of the rules once, not once for each character |
| P4.10 | Done 2026-12-30. See below |

**Exit gate, 2026-12-30.**

- The scenario files that Section 4 names pass over HTTP against both apps.
- The matrix over HTTP covers every campaign route outside scenes and displays.
  It includes a removed member, and things of another campaign on every route
  that names one.
- Load on one machine, one app after the other, with
  `next/tools/load/campaigns.ts`: six tables of a GM and three players who
  share eight characters (95th percentile):

  | | Current app | Rewrite | Target |
  |---|---|---|---|
  | 720 reads of the campaign and its sheets | 13.5 ms | 6.5 ms | 100 ms |
  | 264 notes and resource changes | 45.5 ms | 16.4 ms | 100 ms |
  | 384 rolls | 46.2 ms | 26.6 ms | 100 ms |

`knave`, which draws a scene, follows with P5.
