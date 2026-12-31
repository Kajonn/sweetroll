# Domain

This file describes systems, characters, campaigns and play. The expression
language is in [rules-language](rules-language.md), the HTTP contract in
[api](api.md) and permissions in [security](security.md).

## 1. Systems and versions

A **system** is the creator-owned container for a rules design. A **system
version** is a validated, declarative package with a stable identifier for
every definition. Labels may change; identifiers never do. Characters and
campaigns store values by definition identifier, never by label.

| Definition | Purpose | Configuration |
|---|---|---|
| Field | A value stored on an entity | id, label, type, default, required, constraints |
| Computed field | A value calculated, never edited | expression, rounding, fallback |
| Sheet | Presentation of bound data | sections, elements, bindings |
| Action | A roll or simple stat change triggered by a person | inputs, roll expression, output text |
| Validation | A condition with a message | condition, severity, message, target |
| Reference data | Reusable content | tables of skills, items, conditions, lookups |
| Template | An item, spell, ability (stored kind `talent`) or effect placed in slots | fields, granted actions, art |

- **Presets.** An entity may name a dataset in `presetsFrom`. Each row is a
  ready-made character whose values are copied when a character is created with
  that preset, before `initialValues` apply. A row value is keyed by field ID; a
  number fills a resource's current value and maximum. The copy is not linked to
  the row. Publishing rejects rows that set unknown, computed, image or
  multi-choice fields or values of the wrong type. Creation options list an
  entity's presets.
- **Reference data.** Every reference table of a version is readable by anyone
  who may use the version or read a character on it. The sheet has a Rules
  panel over the same read.
- **Non-player entities.** An entity of kind `npc` is created only inside a
  campaign; standalone creation rejects it.
- A system is of kind `system` or `extension` ([Section 7](#7-extensions)).

## 2. Field types

| Category | Types | Notes |
|---|---|---|
| Scalar | text, integer, decimal, boolean | Numeric constraints and step |
| Choice | single choice, multi-choice | Options written by hand or taken from dataset rows |
| Resource | current and maximum | Bounded current value; manual or computed maximum |
| Computed | number, text, boolean | Read-only result of an expression |
| Media | image reference | Character portraits and item art ([Section 8.8](#88-images)) |

Not in the MVP: rich text, dates, entity references and embedded collections.

Each field type is one module in the rules package's field-type registry; a new
type needs no database, server or API change (decision
[W14](decisions/W14-rules-registries.md)).

## 3. The sheet

A sheet is one linear column that collapses predictably on phones. It contains
headings and dividers, labelled fields, resource rows with step controls and
direct input, item slots and a flat list of action buttons.

- **Resource editing.** Besides the one-step controls a resource row has an
  amount with **Subtract** and **Add** (one `adjustResource` command; the
  result stops at the resource's minimum and the character's maximum, and the
  amount must be a non-zero multiple of the step) and a **Set** editor for the
  current value and the character's maximum (one `setResource` command;
  lowering only the maximum lowers a higher current value with it; values
  outside the bounds or step are rejected). Both are revision-checked,
  idempotent commands like `bumpResource`, available to the same people, queued
  offline with a sequential estimate, and recorded as
  `character_resource_adjusted` and `character_resource_set`. The increase
  control stops at the stored maximum.
- **Applying a roll.** Rolls never change characters on their own. A person who
  may edit a character can apply a saved roll's total to one of its resources,
  subtracting it (damage, spending) or adding it (healing), in a
  revision-checked, idempotent command. The roll must be visible to that
  person and come from the character's campaign, or for a standalone character
  be one of its own rolls, pushed ones included; only positive totals apply.
  The change is recorded
  as `character_roll_applied`. The sheet lists up to 20 applicable rolls per
  resource. The control is online only.
- **Conditional layout.** Sections and elements take `visibleWhen`, a boolean
  field of the sheet's entity. Hidden parts are left out of the sheet view;
  their values stay readable through the API.
- **Builder.** Sections and elements are ordered with move up and move down
  controls and the keyboard. The builder lists the definitions and global
  actions not yet on the sheet and places each in a chosen section (the first by
  default), creating the first section when there is none. Placed elements get
  generated document-wide IDs; sheet, section and element IDs are read-only in
  the basic builder. Entity and binding references are labelled drop-downs of
  compatible definitions. Unresolved bindings are shown, never silently
  replaced; editing target IDs by hand is an advanced repair path.

Not in the MVP: tabs, multi-column grids, a drag-and-drop palette, a binding
inspector, reusable fragments and authoring per viewport beyond preview.

## 4. Drafts, validation and publishing

| State | Mutable | Use |
|---|---|---|
| Draft | Yes | Autosaved authoring state; not selectable for new campaigns |
| Preview | No | Compiled package of one draft revision, returned to the editor and not stored; shown with deterministic sample data |
| Published version | No | Addressed by system and semantic version |
| Deprecated version | No | Still usable where already in use; refused for new use |
| Archived system | Metadata only | No new campaigns or characters; existing use continues |

- A draft can be created blank, by cloning a version or by importing a bounded
  package. A person can clone a version of their own systems and the starter
  templates; being allowed to use someone else's version is not enough. Saving a
  draft returns its revision together with one assessment of the document, so
  callers need no second call.
- A document with an unknown property, a missing part, a duplicate ID or a
  reference to something that does not exist is refused, and the stored draft
  stays as it was. A document whose formulas are wrong is saved with the
  findings; preview and publishing need a valid assessment.
- Publishing assesses the exact draft revision being published: schema,
  expression types, references, accessibility warnings, responsive checks and a
  breaking-change comparison with the most recently published version. An
  earlier assessment is never proof. Changed types, removed definitions, actions or validations,
  and changed required flags, result types or contexts are breaking; publishing
  one needs an explicit acknowledgement and a higher major version. A semantic
  version is used once per system, and an archived system cannot publish.
  Publishing unchanged content under a new semantic version is allowed. The
  version is an immutable snapshot with release notes, a semantic version and a
  checksum, which covers its identifiers as well as its content. An open editor shows a new
  publication at once.
- Published versions, checksums and evaluation semantics never change.
- Imports are validated in full; a checksum alone proves nothing. Exports omit
  account identifiers and campaign or user data.
- A system can be archived, recovered and deleted. Its audit records survive
  deletion (decision [W6](decisions/W06-shared-kernel-tables.md)). A version
  stays while a campaign or character uses it.
- **Sharing.** The owner sets a system to `private`, `link` or `public`, which
  covers all its published versions, from the system library with confirmation
  when access widens; the change is audited as `system_sharing_changed`.
  `link` systems are unlisted but usable from the exact version ID; `public`
  systems are also listed by the creation picker. Discovery lists only the
  person's own systems and public ones; being allowed to use a version never
  means being allowed to discover it. Making a system private stops new use
  only; existing characters keep working. Creating a character from a shared
  system needs no campaign.
- Only the owner edits a draft. Several creators editing one draft is deferred
  (open decision OD-03), and campaign roles give no authoring rights.

## 5. Templates and reference systems

- Sweetroll ships starter templates so a GM can start a campaign without the
  creator, plus a **Blank** template. Templates are exported packages that users
  clone and change. Which open-licence systems ship is open (decision OD-08);
  any named open-licence template needs a licence review first.
- Three original, licence-neutral **reference systems** are the acceptance
  fixtures: a minimal rules-light system, a class-and-level fantasy system with
  computed statistics and inventory, and a dice-pool system with resources.
  Together they exercise every field type, sheet element, formula feature,
  action, visibility path and mobile width. The Ember Trail test system covers
  the same rules features as the 5e SRD system, which lives outside this
  repository.

## 6. Pinned rules and composition changes

This section is about **system (rules) versions**, not application versions
([product](product.md#10-release-policy)).

A character or campaign uses one **composition**: a published system version
plus a set of published extension versions,
`{ systemVersionId, extensions: [{ extensionId, versionId }] }`. Publishing a
new version never changes existing play. The owner of a character, or a GM or
co-GM of a campaign, can change the composition one step at a time:

- upgrade the base to a later version of the same system;
- add an extension, remove one, or upgrade one to a later version of the same
  extension;
- or revert to the composition recorded before the most recent change.

A request that changes more than one part is refused with `400`. An upgrade
must name a later version the person may use; an added extension must be
usable by the person and extend the same system; removal and revert need no use
authorization.

**Check (dry run).**

1. *Package comparison* between the current and target effective packages
   (base plus extensions, extension templates keyed by extension). Adding
   entities, fields with defaults, templates, slots, actions or granted
   actions, and changing template stats, labels, expressions with the same
   context and result type, or presentation are non-breaking. A breaking
   finding blocks only when it touches this character: its entity, an action on
   its sheet, a template or slot one of its entries uses, or an expression
   behind its computed fields or those actions. Other breaking changes are
   listed and do not block. A revert skips this step, because undoing additions
   always reads as removals.
2. *Character check.* The character's state and every entry are decoded against
   the target with the normal write-time checks: field values, entry values,
   slot acceptance and limits, system bases of campaign-derived entries and
   validations, and the target's data and formulas are evaluated. New stored
   fields get their defaults. The preview lists fields added or dropped, entry
   stats updated or kept, validation messages and blockers.

**Commit.** One revision-checked, idempotent transaction stores the target, the
defaulted state and a revision bump, and records the previous composition.
Activity records `system_version_upgraded`, `system_version_reverted`,
`extension_added`, `extension_removed` or `extension_upgraded` with version,
extension and definition identifiers only. Rolls, activity and history are kept.
Nothing is remapped: stable identifiers carry the values.

- Placing an item copies its template defaults into the entry. A change moves
  each entry value that still equals the old default to the new default and
  keeps values that were changed; the preview lists both. New template fields
  get their default, and item art follows the template unless it was changed.
  Campaign-derived entries re-pin their system base.
- **Revert** keeps current values by identifier, so play since the change is
  not lost. Values of fields missing from the previous composition are dropped
  and listed. An entry whose template or slot is missing there, or whose values
  no longer verify, blocks the revert. A revert clears the recorded previous
  composition, so a second revert waits for the next change.
- **Campaigns.** A campaign and its attached characters share one composition.
  The check covers every attached character and every campaign template with a
  system base; any blocker blocks the whole change. The commit locks the
  campaign, then its characters and templates, checks them again and writes the
  campaign, each character and a new template content revision with the
  re-pinned base in one transaction. Attached characters change only with their
  campaign. A standalone character joins a campaign only at the campaign's exact
  composition, so its owner may change it first. A blocked change returns `409`.
- The campaign feed shows composition changes to all members.
- In the GUI, **Rules and extensions** is in the character tools for
  standalone characters and in campaign Settings for GMs. Both run the check
  before offering **Upgrade** or **Revert**. Composition changes are online
  only.

Excluded: breaking upgrades, field mapping or renaming, reverting to any other
version, moving between systems, automatic upgrades on publish and lineage
tables. A blocked character stays where it is; a new character can use a
breaking version.

## 7. Extensions

An **extension** is an immutable package of templates (item, spell, ability,
effect) with their granted actions and expressions, built against one base
version. It is owned and shared like a system and is a system of kind
`extension` whose versions record their base version.

- A character's composition names its extension versions; entries from
  extension templates carry their `extensionId`.
- A campaign's extensions are those its GMs added and those brought by adopted
  characters, and every attached character uses exactly that set. A change to
  the campaign's set gives every attached character whose set changes a new
  revision and an `extensions_changed` activity event with extension and
  version identifiers only, so commands prepared on the old revision get `409`.
  The campaign is locked before its characters, and an entry naming an
  extension is checked again against the locked character's composition.
- Kept and upgraded campaign extensions keep their origin (who added them).
  GM add and remove commands record the previous composition, so a revert
  undoes the most recent GM change; adoptions that bring extensions record none.
- The system library shows a system's extensions and creates one on a
  published base version. The extension editor has Overview, Templates and
  Publish. Its formulas use the base version's character fields; template art
  is uploaded as for system templates.
- Character creation offers the extensions that fit the chosen version;
  campaigns add them in Settings. The item picker groups templates by origin:
  rules, each extension, campaign, your own.
- Deferred: campaign templates based on extension templates. An extension
  catalog for discovery is not authorized and depends on OD-07.

## 8. Campaigns and play

### 8.1 Campaign

- A campaign uses one composition and has an owner, settings, members,
  characters, content and an activity feed. Settings cover character ownership,
  the default roll audience and whether a player may have several characters.
  GMs see the full state of attached sheets, which is disclosed to players
  before they join, claim or bring a character (decision H2).
- A campaign can be archived and recovered. An archived campaign refuses
  changes, including content recovery, while its summaries stay readable.
- Campaign creation tells apart versions with the same name and semantic
  version by publication date and a short version identifier. The campaign's
  rules supply the character creation choices; nobody types an internal
  version ID.
- A GM without a character of their own is labelled as having GM access in the
  roster. Member, sharing and preview controls use roster display names;
  missing or duplicate names get an identifying suffix, colliding short IDs
  show in full, and debug mode shows full IDs. Requests carry exact user IDs and
  membership generations.
- Activity shows local dates and readable actor labels; the exact actor ID stays
  available. A sheet preview shows a section title once when its first heading
  repeats it.

### 8.2 Session board

The GM session board lists every attached character with its key resources
(health, stress, ammunition and so on). The GM steps any resource in one tap
without opening the sheet. Next to it, the session view shows the ten most
recent content items the person may read (content pinning is not offered),
recent rolls, quick character access and reveal and hide controls. The board
works on several GM devices at once and updates through change events
(decision [W4](decisions/W04-change-events.md)). If a safety cap of 2,000
characters cuts the list, the board says so.

### 8.3 Content and visibility

| Audience | Who can read | Typical use |
|---|---|---|
| GM only | Campaign owner and co-GMs | Plans, secrets, unrevealed places, private notes |
| All players | All active members | Handouts, recaps, rules references |
| Selected players | Named members plus GMs | Dreams, secret clues, private letters |
| Owner only | The creating player, plus GMs if campaign policy allows | Personal notes |

- Content is text notes with basic tags. GM content starts as GM only; player
  notes start as owner only. Another creator's owner-only note stays hidden
  from GMs, in a preview as a player too
  (decision [W31](decisions/W31-preview-keeps-private-notes.md)).
- A public link audience is deferred (decision H15). General document uploads,
  previews and link ingestion are deferred.
- Visibility is enforced in queries and storage access. Changing visibility or
  grants writes an audit record. Selected-player grants bind to the member's
  current membership generation.
- **Hide** is a soft delete, not a GM-only audience. The deleted list is shown
  only to people who may manage the note: its creator, or a GM who may read it.
  It returns summaries with the current revision, access revision and status,
  never bodies or grants, and pages like the active list. Reading a deleted
  item returns `404`. Recovery uses the listed revision.

### 8.4 Characters

- A character uses one composition and stores values by definition ID.
  Computed fields come from the stored state and the rules. Meaningful changes
  append activity; frequent cosmetic edits may be merged.
- Creation takes an entity, an optional preset, initial values and, where
  offered, extensions, then asks for required fields. The creation picker lists
  versions the person may discover ([Section 4](#4-drafts-validation-and-publishing));
  a known version ID can still be used directly.
- Characters can be renamed, duplicated, archived, recovered and exported.
  Duplicates keep immutable portrait and item art.
- **Standalone** characters have one owner, who can transfer them; only the
  owner sees them.
- **Campaign characters** are created in the campaign and stay in its custody,
  with zero or more active member **controllers**. They stay when controllers
  leave. Controller records survive a role change.
- A GM can **assign** a character to a member, which records a claim
  designation, or create it for them. A member lists the characters they may
  claim: active membership and an outstanding designation for them, excluding
  sheets they already control. Each row has only ID, name, revision and
  `active` or `archived`; nothing else about the sheet, its controllers or other
  designees is disclosed, and listing grants no sheet access. Claiming consumes
  only the caller's designation. An archived character cannot be claimed
  (`409` "Recover the character before claiming it.", nothing consumed and no
  receipt kept), so the member can claim once a GM recovers it.
- **Adoption** brings a standalone character into a campaign. It needs the
  campaign's exact composition and the current owner's explicit consent, and
  discloses that GM edits to sheet values return with the sheet. When the
  original owner leaves or is removed, the character returns to them with its
  current values and composition, in the same revision-safe transaction as the
  membership change; all other controllers lose access. The return right
  cannot be reassigned. A GM who adopts their own character keeps the same
  return rule. Campaign rolls, activity and receipts stay with the campaign and
  do not become personal history. Secrets belong in separate content, not on
  the sheet.
- Every character read, export and command checks current policy and the
  character's placement, not only standalone ownership.

### 8.5 Invitations and membership

- Members are the owner, co-GMs or players. A membership is active or removed,
  and its generation grows each time it ends, so grants and private reads of an
  earlier membership do not carry over to a later one.
- Invitations are expiring, high-entropy tokens given out of band; only a hash
  is stored. A GM issues, rotates and revokes them. Issue and rotation results
  hold no secret, so a lost token means rotating it. The invitee reviews the
  campaign before accepting or declining. Expired, revoked and replayed tokens
  disclose nothing. Email delivery is deferred.
- A GM changes roles and removes members; a member can leave. Removal and leaving
  end access to campaign data at once, with the adopted-character return of
  [Section 8.4](#84-characters).

### 8.6 Rolls and activity

- A roll is evaluated by the server with authoritative dice
  ([api](api.md#6-authoritative-dice)). The result has the normalized expression,
  each die, modifiers, total, outcome, actor, character, audience, time and the
  request ID. Rolls are facts; players apply effects by hand.
- Audiences are owner only, GM only and campaign, chosen per roll within the
  campaign's default and policy. A push or a response can keep the source
  roll's audience or narrow it.
- Recording manual or physical-dice results separately from platform rolls is
  deferred (decision H16); players announce physical rolls at the table.
- Character and campaign activity list meaningful changes, rolls, pushes, card
  draws and shuffles, with audience-filtered summaries. A role, grant or audience
  change shows or hides an entry at the next read
  (decision [W29](decisions/W29-visibility-at-read.md)).
- **Play overlay.** Signed-in screens show committed rolls, pushes, card draws
  and visible content changes. The roller sees the acknowledged result at once.
  Other people on the campaign or an attached sheet receive audience-filtered
  summaries through change events; the client joins the command result and the
  activity entry by roll ID.
- **Simulated dice.** An optional animated throw for online character rolls,
  from personal and campaign sheets and the session board. The server enables
  it with `SWEETROLL_PHYSICAL_DICE` (off by default); each person can hide the
  animation, and the account stores the 3D preference and the thrower's color.
  The session answer tells clients whether the server offers it.
  - Calibrated numbered models with collision hulls and pose-to-face reading for
    d4, d6, d8, d10, d12 and d20.
  - The client prepares an ordered throw. The server stores its versioned
    float32 launch state.
  - The same launch state falls the same way in every browser, bit for bit: a
    dedicated worker computes the whole throw in a fixed Z-up tray at 60 physics
    ticks a second, and the screen then plays it. Throws of the current app are
    kept with their digests and checked (decision [W51](decisions/W51-how-dice-fall.md)).
  - The initiating client runs the physics, saves the exact settlement and
    submits the settled poses. The command checks the poses and applies the rules
    once. A die that still rests tilted after its rethrows is read by the face
    closest to up.
  - Who hides the animation, prefers reduced motion or does not look at the page
    has the result at once. Their device still computes the throw at a table, so
    that the others see it; at home it is an ordinary roll.
  - The result shows when the dice lie. The dice are drawn over the page and take
    no taps, as large as the place where they come to lie allows.
  - Only the thrower can settle a throw, within a minute, and only while the
    character and what the roll is made against still ask for the same dice.
  - If the throw cannot finish, for example because the worker fails, the
    client sends the ordinary roll command, so the person still gets one roll.
    A throw and that command share one idempotency key, and only one of them
    counts.
  - The server prepares no throw for card draws, for dice that no model shows,
    for more than 50 dice, or when the first dice decide how many more fall. The client then sends the
    ordinary command.
  - A personal throw animates only for its owner. For a shared throw, the
    campaign and the roll's audience decide who sees it: viewers learn of it
    from the campaign change stream, read its launch state through an
    authorized read and let it fall in the thrower's color, at most two at once.
    What the roll came to is told when its dice lie.
  - The result card and campaign history use the committed roll.

### 8.7 Scenes and the player display

- A scene is a background image, a fog mask and GM-placed tokens with a label,
  an optional image and visibility. Coordinates are normalized to the scene.
  Edits are revision-checked commands. There are no grids, movement rules,
  initiative, automatic vision or combat automation.
- The GM view offers fit, pan and zoom. Dragging the map pans it; a token is
  dragged, or tapped and then put where the GM taps, and Escape puts it back. For
  the fog a GM paints an area on the map, takes strokes back, and then reveals or
  conceals what is painted; until then nobody else sees any of it. Everything
  also works with the keyboard alone, in small steps. A completed drag or a
  painted area (at most 512 dabs, enforced by the server) is one command, one
  transaction and one revision. The GM view uses the command's response and reads
  again only after a conflict or an uncertain outcome.
- Replacing the background resets the fog safely.
- **On the displays.** A GM chooses the scene that the displays of a campaign
  show, or none (decision [W50](decisions/W50-the-scene-on-the-displays.md)). A
  new scene is shown only when a GM says so.
- **Display.** A GM pairs a tablet or remote screen with a code of eight letters
  and digits that works once, for five minutes; five codes can be open at a time
  (bounds in decision [W38](decisions/W38-bounds-for-displays.md)). The display
  gets a revocable, display-only credential that can read only the
  scenes' redacted projection: never campaign administration, GM notes or
  original images. Fog-covered pixels are removed in server-generated images;
  hidden tokens and GM metadata are filtered before delivery. Entering display
  mode clears privileged browser state. The display blanks itself when
  authorization is uncertain, revoked or the connection is lost. Anything
  already revealed may survive in screenshots.
- The display receives scene snapshots over its own stream
  ([api](api.md#5-real-time)).

### 8.8 Images

- Characters have one optional portrait. Items have one optional image, on
  system templates, campaign templates and personal or placed entries. Scenes
  have background images and token art.
- Accepted types are PNG, JPEG and WebP, validated by content and bounded in
  size; uploads are scanned, stored privately on durable storage and served
  as safe derivatives. Image changes are online only.
- Read and edit rights follow the parent resource. Authoring a system gives no
  access to character or campaign images.
- Assets are immutable and may be shared by duplicates, clones, placed copies
  and approved proposals. Published and placed copies keep their exact art; a
  template edit never changes existing copies. Ownership transfer, adoption and
  return keep portrait links, and a returned character keeps the copies it was
  shown, without access to the campaign catalog.
- An asset is kept while a reference holds it. A superseded template revision
  does not hold its art on its own: only the current revision is read or placed.
  Removing the last reference releases the asset; its files are removed after
  commit, and assets without references are swept
  (decision [W17](decisions/W17-asset-quota-and-sweep.md)).
- The quota counts stored assets, thumbnails included (decision W17).
  It is checked before a replaced asset is released, so a replacement at the
  limit needs one free slot. Receipts replay only while the link still matches
  their result, so a replay never refers to released bytes.
- Images are not part of the offline cache except authorized character
  thumbnails. A missing or offline image never blocks play; offline sheets show
  a placeholder.

### 8.9 Adventure items

- **Personal entries.** A player or GM adds a data-only entry to a compatible
  slot: name up to 200 characters, description and notes up to 2,000 each, and
  a positive integer quantity, under the character revision and the offline
  outbox. The sheet marks them as Personal.
- **Campaign templates.** An active GM or co-GM creates and publishes a
  template. A data-only template has a bounded name, description and notes and,
  for items, a default quantity. A derived template uses a validated base from
  the campaign's system and inherits its actions; only presentation, typed field
  defaults and quantity can change. Editing raises the content revision, which is
  separate from the record's concurrency revision; only the current content is
  kept (decision [W30](decisions/W30-current-template-only.md)). Archive and
  recover change lifecycle only.
- **Placement** checks the chosen revision and stores a server-owned copy.
  Character-specific values never update the template. A placed copy keeps its
  exact template revision, reuses roll, nominal and entry-resource actions and
  push policies, and keeps working after the template is archived or the
  character returns, without reading the catalog. Archive blocks new placements
  and keeps copies. Offline placement freezes the fetched reference and asks
  for review if it changed before the first commit; a committed retry keeps its
  original result. Changing a template's base and converting copies are
  excluded.
- **Proposals.** A player submits a private proposal from a personal entry. A
  GM approves it, which publishes a data-only template in one transaction, or
  rejects it. The source entry stays unchanged. Proposal reads are private,
  bound to the membership generation and online only.
- **Restricted audiences.** A template draft can be restricted to GMs or to
  selected players for review. Restricted drafts never reach a sheet; a GM
  reveals the template to all players before ordinary placement. Preview as a
  player uses the real catalog policy. Restricted reads are transient and
  online only; copies already disclosed keep their offline behaviour.
- **Decks** are in [rules-language](rules-language.md#7-card-decks).
