# Product

Sweetroll gives a group that plays a tabletop role-playing game shared,
mobile-first character sheets, rolls and campaign coordination for any rules
system, at a physical table or remotely. It captures the basics (stats, rolls,
results) and leaves it to the game master and players to update their own
numbers.

## 1. Workspaces

The web app has three role-oriented workspaces: **System Creator**, **Game
Master** and **Player**. One account can use any combination of them.

What sets Sweetroll apart:

- **Mobile-first for game masters and players.** Sheets and session screens are
  built for a phone held in one hand at a table.
- **At the table and online.** The digital sheet accompanies in-person play
  instead of replacing it; remote groups use the same sheets.
- **Any rules system.** Sweetroll ships original, licence-neutral templates and a
  no-code creator. Third-party game text is not part of Sweetroll (decision
  H22 in [decisions](decisions/README.md)).
- **Not a simulation.** Sweetroll makes rolls and shows results. It does not
  apply outcomes to characters by itself.

System definitions are declarative, versioned documents. Formulas and dice are
parsed and evaluated by the platform; creator code is never run. Published
system versions never change. Characters and campaigns use one exact published
version and can move to a later, non-breaking version of the same system after
a check ([domain](domain.md#6-pinned-rules-and-composition-changes)).

## 2. Scope limits

| Category | Examples | Their problem |
|---|---|---|
| Full virtual tabletop | Roll20, Foundry, D&D Beyond, Fantasy Grounds | Heavy setup, weak on phones, often one system, built for remote maps |
| Light virtual tabletop | Owlbear Rodeo | Maps only, no character depth |
| Character apps | D&D Beyond | One system, no campaign coordination |

Sweetroll is:

- mobile-first character sheets for players **and** game masters;
- usable at a physical table **and** online;
- system-agnostic through templates and a minimal creator;
- trustworthy: the server decides who sees what;
- simple math and dice, not a programming language.

Sweetroll is not, and does not grow towards:

- a full virtual tabletop. Simple background images, manual fog,
  GM-placed tokens and a restricted player display are in scope. Tactical
  grids, movement rules, vision, dynamic lighting and automated combat are not;
- a simulation that applies rules to everything;
- a system-locked builder;
- a marketplace or content store.

Outside the first release: video, voice, tactical movement, dynamic lighting,
payments, arbitrary scripting, native app binaries and app-store distribution.
The web app is an installable progressive web app (PWA) that also works
directly in supported mobile browsers. It depends on no native-only platform
interface.

## 3. Users, roles and tenancy

Roles are capabilities in context, not account types. The same person can
create a system, run one campaign and play in another. Authorization is decided
against the resource and the person's campaign membership
([security](security.md#1-authorization)).

| Role | Main jobs | Constraints |
|---|---|---|
| System creator | Model rules, design sheets, preview, validate, publish, maintain versions | Gains no access to campaigns or characters by authoring their system |
| Game master (GM) | Create a campaign, invite members, manage content, see permitted characters, reveal information | Authority only in campaigns they own or co-manage |
| Player | Join a campaign, create and play characters, read shared content, roll | Cannot read GM-only content or another player's private data |
| Independent player | Create a character from a public or personally accessible system | No campaign content or GM |
| Platform admin | Moderation, abuse response, support, recovery | Privileged access is audited and outside normal product flows |

**Tenancy.** A campaign is the main collaboration scope. A system is a reusable
definition. Characters, handouts, notes and memberships belong to a campaign or
to one user. The server enforces visibility; the interface never is the only
guard.

## 4. Screens and navigation

Screens follow tasks and roles, not API resources (decision
[W13](decisions/W13-task-first-screens.md)). The owner approved the wireframes on
2026-12-30 (decision [W43](decisions/W43-approved-screens.md)); they are drawn
with the real components in `apps/web/src/design/wireframes/`.

The app has four places for everyone: **Characters, Campaigns, Systems** and
**Account**. They are a bar at the bottom of a phone and one header row on a
larger screen. The app opens where the person was last, and on Characters the
first time.

| Screen | Layout | Responsive intent |
|---|---|---|
| Character sheet | **Play** and **Manage**. Play shows the sections in the order the system gives them. Manage holds the name and picture, rules, activity, copies, export and archive | Mobile-first, thumb-reachable controls. The last roll's result stays at the bottom of a phone; a larger screen shows it with the latest rolls beside the sheet |
| Campaign, for a GM | Opens on **Session**; everything else (characters, notes, items, members, settings) is grouped under **Prepare** | Mobile-first quick actions, richer desktop organization |
| Campaign, for a player | Their characters, notes and the latest activity | Mobile-first |
| System builder | **Basics, Attributes, Dice, Items, Sheet, Advanced**. Preview, problems and versions are header actions | Desktop-first with a live phone preview, tablet supported. Phones offer review and small edits, not layout authoring |
| Account | Appearance, dice, tokens for the API, developer tools, sign-out | One column on a phone |

Rows of views, such as Play and Manage, scroll sideways when they are wider than
the screen, with 44 px targets. Going to another view and changing the size of
the window keep what someone typed.

- **Player:** onboarding, profile, locale and sessions; a personal character
  library with search, recent characters and system choice; create, duplicate,
  archive, recover and delete; personal activity, export, sync status, storage
  warnings and guidance for queued writes that failed; sign-out that removes
  local data, also on offline devices and after an expired session.
- **Game Master:** a campaign library; campaign creation from an accessible
  system with its rules shown clearly; settings, archive and export;
  invitations, members, roles, co-GMs, character assignment and policy, with
  confirmation for security-sensitive changes; content with audiences, reveal
  and hide, persistent audience markers and preview as a player; the session
  board; mobile navigation from a list of NPCs and monsters to their sheets;
  audit views.
- **System Creator:** a system library; draft creation, details, autosave
  status, conflict recovery and archive; field, resource, computed, action,
  validation and reference data editors with server-backed validation;
  validation reports that link each error and accessibility warning to its
  editor; preview at phone and desktop widths from an immutable compiled package;
  publish confirmation with semantic version and release notes, version
  history, deprecation, export and clone. Errors show the request ID.

### 4.1 Interaction principles

- Drafts save automatically and show their last saved state; nobody has to
  guess whether data was kept.
- In-session actions come before administration. Destructive actions ask for
  confirmation and state their scope.
- Progressive disclosure: basic creation does not show formulas, validation or
  visibility logic until they are needed.
- Normal views show readable names and actionable state. Account → Developer
  tools has a device-local, off-by-default "Show debug information" preference
  for technical IDs, revisions, checksums, diagnostic paths and codes, and
  expression trees. It changes presentation only, never authorization or
  fetching. Identifier editing, field constraints, appearance and precise token
  positions stay available in collapsed disclosures that keep their values.
  Missing reference labels are shown as explicit repair fallbacks.
- The creator has one save indicator, one diagnostics action and one version
  history action; reasons that block publishing stay visible.
- Roll group totals, push availability and relevant face outcomes stay
  visible; per-die calculations are in the roll details.
- Appearance preferences are edited in Account; the shell keeps applying the
  effective device, account or operating-system theme.
- Definitions describe what a field means; character and campaign records hold
  current values.
- Every visibility control states its audience in plain words and offers a
  check as a player.
- Builder operations can be undone, and user content can be recovered after
  deletion where practical.
- Item slots show an item's name once and offer rename on request. Remove is
  visually secondary and asks for confirmation.
- Rolls, pushes and draws need a connection. Without one the sheet says so, and
  everything else is kept and sent later.
- After the server acknowledges a granted nominal action, the sheet confirms it
  with its authored output when that output means something; unresolved roll
  placeholders are never shown as a result.
- Templated entries expose their fields for editing on the sheet. Item entries
  change their positive integer quantity under the character revision and the
  offline outbox. Item rolls can use the carrying character's attributes next
  to item values; an item may have separate hit and damage rolls.
- Roll expressions and field bindings show attribute labels where known and
  keep the field identifier for unresolved references. The creator calls the
  `talent` template kind "ability" and stores the kind unchanged.

### 4.2 Several GM devices at once

A GM may use several devices in one session, each for a different task, for
example a tablet that shows images to the players and a phone with monster
sheets. Private devices share the GM's account; a device handed to players uses
restricted display access ([domain](domain.md#87-scenes-and-the-player-display)).

- Every signed-in GM device runs the normal responsive app; there is no
  single-session lock.
- Revisions keep the GM from corrupting their own data from two screens: the
  second write to the same record gets a conflict and a prompt to refresh.
- Changes reach the other devices through campaign and character change events
  (decision [W4](decisions/W04-change-events.md)).
- A device handed to players must not keep the GM's session or private cached
  data.

## 5. Core journeys

### 5.1 Start a campaign from a template

1. Choose a template, or a blank template for the creator.
2. Create a campaign from the template's published version and set its details.
3. Choose defaults: character ownership, GM visibility, roll audience and
   whether a player may have several characters.
4. Invite players with expiring links and optionally appoint co-GMs.
5. Add content for GM only, all players or selected players.
6. Check the campaign as a player before the first session.

### 5.2 Create and publish a custom system

1. Create a draft from blank or by cloning a template; set name, description,
   language and default dice.
2. Define fields, resources and actions with guided controls for common dice
   and an optional attribute modifier; writing expressions directly is the
   advanced path.
3. Arrange a single-column sheet into sections. The builder lists definitions
   not yet on the sheet and places each with one action, creating the first
   section when needed. Creators do not copy stable IDs on the basic path.
4. Validate, preview with sample data at phone and desktop widths, and publish
   an immutable version. Share it by link or make it public.

### 5.3 Join and play

1. Open an invitation, sign in, review the campaign and join.
2. Create a character on the campaign's rules, or claim one the GM assigned.
3. Complete required fields and resolve validation messages.
4. During play, update resources, use actions and rolls, and read shared
   content.
5. Review a clear history of meaningful changes and rolls.

### 5.4 Adventure-specific items

1. A player or GM adds a personal entry to a compatible slot of a character,
   with name, description, quantity and notes, without changing the system.
2. A GM or co-GM creates a campaign template for an item, spell, ability or
   effect. A data-only template can start blank; a template based on the
   campaign's system may inherit that system item's actions.
3. The GM shares the template with the campaign, then places it on a
   character. Character-specific values stay with the copy. A later template
   edit makes a new revision and never changes existing copies.
4. Removing an entry removes its actions from the sheet and keeps past rolls
   and activity.
5. A player can propose a template privately; a GM approves or rejects it.

The rules are in [domain](domain.md#89-adventure-items).

## 6. Layout and accessibility

### 6.1 Widths

| Viewport | Layout | Checks |
|---|---|---|
| Phone, 320–599 px | One column, bottom navigation, full-width sheets | No horizontal scroll, 44×44 px targets, long lists virtualized |
| Tablet, 600–1023 px | One or two columns, split content where useful | Portrait and landscape, keyboard, touch and pointer |
| Desktop, 1024 px and wider | Persistent navigation, multi-panel creator | Resizable panels, keyboard workflows, readable line lengths |

### 6.2 Player sheet

- Identity, sync status and resource sections scroll with the sheet; no header
  sticks over fields or actions on small screens.
- Platform-owned bottom navigation. A system cannot add navigation
  destinations or split the sheet into tabs.
- Prominent action buttons and resource controls; numbers take direct input
  and step controls.
- Changes show at once as pending, with visible error states; only idempotent
  commands retry automatically.
- A roll result appears below the header and leaves the sheet usable. Dice,
  modifiers, total, audience and push controls are on the sheet and in the
  character's history.
- Read-only states and their messages are in [offline](offline.md#4-what-the-sheet-shows).

### 6.3 GM session view

- Recent handouts and notes, recent activity, member status, quick character
  access and the session board ([domain](domain.md#82-session-board)).
- Reveal and hide in one tap with audience confirmation; shared items stay
  visibly marked.
- Works on several GM devices at once; conflicts between co-GMs or devices
  surface as a conflict with an immediate refresh prompt.

### 6.4 Accessibility and localization

- Target WCAG 2.2 AA for the app's own interface. The builder flags missing
  labels, low contrast, ambiguous names and controls that only work by drag.
- Display strings are stored apart from stable IDs. The interface is built for
  translation, plural rules, time zones and longer labels. Right-to-left layout
  is checked after the MVP unless launch needs it. The
  [glossary](glossary.md) is the single source of user-facing terms.
- The play overlay shows up to three cards and an overflow count. Each card
  stays six seconds after it arrives, then fades for 240 ms on its own;
  reduced motion removes the fade. A polite live region groups bursts without
  moving focus, and Activity lets readers revisit results.

### 6.5 Visual design and themes

- The visual reference is the Tablefolk mockup: clear hierarchy, restrained
  green accents, readable type, rounded panels, touch-friendly controls, a sage
  page with white cards and deep green text and actions. Sweetroll's branding
  and the navigation and linear-sheet constraints of this spec take precedence.
- Semantic tokens for color roles, type, spacing, borders, radii, shadows and
  focus. Shared components use only tokens.
- Light, dark and "follow device" presets, resolved device setting first, then
  account default, then the operating system. Portals inherit the theme. A
  third internal preset proves the token set extends. Restricted displays keep
  their preferences on the device.
- A system can choose a platform color preset and a platform component style
  (Default or Classic). The choice is saved with the draft revision and
  published with the version; existing characters and campaigns keep the
  version they use. It applies to system-bound content and its portals, never
  to the platform shell.
- Themes never permit custom CSS or scripts, a theme editor or a marketplace,
  and never change rules, permissions, navigation, uploaded art or fog and
  token visibility. Changing theme keeps unsaved and offline state; offline
  sheets use their cached choice.
- Every view has loading, empty, validation, saving, offline, conflict and
  permission states. Every theme keeps 44 px targets, visible focus and
  readable text.

## 7. Quality targets

| Quality | Requirement |
|---|---|
| Availability | 99.9% a month for signed-in HTTP and character reads and writes |
| Latency | p95 below 300 ms for ordinary reads and writes; below 500 ms for bounded rule actions; client network excluded |
| Scale | Designed and tested for 10,000 connected users, 1,000 active campaigns and bursty session traffic, validated by load tests before committing to infrastructure |
| Consistency | Strong consistency for character changes, membership, visibility, actions and published versions |
| Durability | Acknowledged writes survive the loss of one app instance |
| Accessibility | WCAG 2.2 AA for critical flows and platform components |
| Browsers | Current and previous major versions of Chrome, Safari, Firefox and Edge; responsive iOS and Android web |
| Observability | Request IDs, structured logs, domain metrics, audit records |
| Recovery | RPO at most 15 minutes, RTO at most 4 hours at first |
| Offline | Phone sheets render without a connection; queued writes sync once on reconnect |
| Package limits | Configurable caps on fields, expression size and depth, sheet elements, package bytes and collections |

How fast it opens, on a slow phone (150 ms away, 1.6 Mbit/s, a quarter of the
speed of a computer), and how little it asks (decision
[W12](decisions/W12-targets-are-gates.md);
[last measured](../docs/acceptance/rewrite-p7-2026-12-31.md)):

| What | At most |
|---|---|
| A sheet is there, the first time | 1.5 s |
| The same sheet again, with or without a connection | 0.5 s |
| JavaScript that the first screen needs, compressed | 120 KB |
| Calls of the API to open a sheet, next to the stream of changes | 2 |
| Requests of a campaign's page that nobody uses | None |
| Taps for a roll, from the open sheet | 2 |

## 8. Verification

- Server features are tested through their commands and reads against real
  PostgreSQL: policy matrices, direct object references, revision races,
  idempotency, rollback, canonical export and immutable publication.
- The rules engine is tested without a database, with published reference
  packages, deterministic dice and budget cases. Property and fuzz inputs go
  through draft save, import or evaluation.
- The API suite replays scripted multi-account sessions; each run gets a fresh
  PostgreSQL schema, scoped credentials and a request timeline. The same suite
  runs against a base URL.
- The authorization matrix is generated from the policy table
  ([security](security.md#12-required-tests)).
- Browser journeys run against isolated databases at 360, 768 and 1280 px, with
  accessibility and overflow checks and a small visual baseline set. Ordinary
  waits fail within 15 s, a journey within two minutes and the browser job
  within ten minutes. Screen-reader checks are manual.
- Offline tests prove the sheet renders without a network and queued writes
  sync without double effects.
- Load and soak tests are shaped like session bursts: many resource changes,
  rolls and views in a short window.
- Three internal reference systems are acceptance fixtures
  ([domain](domain.md#5-templates-and-reference-systems)).

| Test | Where | What it needs |
|---|---|---|
| Rules and other pure code | Next to the code, `npm test` | Nothing |
| Commands and reads | Next to the feature, `npm test` | PostgreSQL |
| Whole sessions over the API | `scenarios/` | PostgreSQL |
| Every component, at three widths, light and dark | `apps/web/src/design/` | A browser |
| Journeys through the app, and without a connection | `apps/web/tests/app/` | A browser and PostgreSQL |
| The container image, and the journeys against it | `tools/image/`, `apps/web/tests/deployed/` | Docker |
| Load | `tools/load/`, by hand | A running server |

## 9. Definition of done

A feature is done when:

- its main workflow runs end to end without database edits or unpublished
  procedures;
- its interface is documented in the OpenAPI document and usable through it;
- authentication, authorization, validation, concurrency, idempotency and audit
  are implemented where it introduces them;
- it has current-schema initialization, configuration, structured logs, health
  checks and relevant metrics;
- the unit, API, security, accessibility, responsive, offline and browser tests
  it needs pass in CI;
- failures and recovery are visible to the person or HTTP caller, and no
  operation silently loses or overwrites acknowledged state;
- the reference systems exercise it and it has an acceptance demonstration.

## 10. Release policy

Sweetroll has no released version and no users. Deployments are test
environments until the first application release tag (`v*.*.*`). Until then all
app and database state may be cleared, and the owner allows deleting and
recreating the development app and its database.

| Phase | Required behaviour |
|---|---|
| Before the first release tag (now) | Build and verify the app and schema as they are. Edit the schema baseline and recreate test databases and browser profiles when needed. No upgrade chains, data repairs, adapters for old payloads or caches, or support for mixed old and new clients, and no plan task or test may require them |
| The first release tag | Freeze and record the supported database, API, package and browser-storage baseline. Nothing converts never-released builds |
| After the first release tag | Add migrations and compatibility when a change affects data or clients of a supported released version; define supported versions and their retirement, and test those transitions |

Current-format validation, rejection of unsupported input, authorization,
transactional integrity, exact retry and reload recovery and offline behaviour
stay required. System (rules) version upgrades of characters and campaigns are
a product feature, not application migration, and are allowed now. The
[post-tag migration plan](../docs/superpowers/plans/2026-10-27-application-migration-policy.md)
holds the strategy for after the tag.

## 11. Release gates

These must hold before a public release:

- A complete reference system can be validated, published immutably, cloned,
  exported and evaluated through the API; hostile or over-budget packages are
  rejected safely.
- A non-programmer can reproduce or change a reference system in the GUI and
  publish it.
- A client can create, play and export a character through the API; retries do
  not duplicate effects and concurrent edits do not overwrite each other.
- The player sheet works at 360 and 1280 px, renders offline and syncs queued
  writes once on reconnect.
- A player can manage and play personal characters in a mobile browser or the
  installed PWA without a campaign.
- A player can join a campaign, create or claim a character and see only
  permitted content; guessed IDs, revoked memberships and replayed invitations
  disclose nothing.
- A GM can create a campaign from a template on a phone, invite four players,
  manage content visibility, check each player's view and run a session across
  two devices.
- A GM phone places image tokens by drag or tap and brushes fog on the image,
  with numeric and keyboard alternatives; a restricted tablet or remote display
  receives only revealed pixels and permitted tokens.
- Publishing a new system version never changes an existing character or
  campaign by itself.
- Users can export systems, characters and campaigns in documented formats.
- Real provider sign-in works (open decision OD-05).
- Routed visual review, real phone and iPad checks, a deployed frontend and API,
  and physical-table and remote playtests pass. Emulated touch is not
  physical-device acceptance.
- Backup restoration, monitoring, alerting, load tests and an incident runbook
  have been exercised.
