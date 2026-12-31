# Glossary

Status: approved by the owner on 2026-12-30 (decision
[W43](decisions/W43-approved-screens.md)). This list is the single source of
user-facing terms; screens and translations use these words. The last column says
where the current app uses another word.

## 1. User-facing terms

| Term | Meaning | Note |
|---|---|---|
| System | A set of rules and a character sheet design, made in the creator | |
| Version | A published, unchangeable snapshot of a system | |
| Extension | Extra items and abilities for a system, published separately | |
| Rules and extensions | A character's or campaign's system version plus its extensions | Internal name: composition |
| Draft | The unpublished working copy of a system | |
| Publish | Make a draft into a new version | |
| Starter system | A ready-made system to start from (Blank is one) | Current app: "template" |
| Character | A sheet with its values, owned by a person or a campaign | |
| Sheet | The page that shows a character. The creator lays it out in the area Sheet | Current app: "sections" in the creator |
| Play | The sheet view used during a session | |
| Manage | The sheet view for setup, history, export and rules | |
| Attribute | A value on a sheet, such as Strength | Internal name: field |
| Resource | A value with a current amount and a maximum, such as health | |
| Action | A button on the sheet that rolls or changes a resource | |
| Roll | The result of an action's dice, saved with its details | |
| Outcome | The named result of a roll, such as "weak hit" | |
| Push | Rerolling some dice of a saved roll, where the rules allow | |
| Apply | Subtract or add a saved roll's total to a resource | |
| Item | Something placed in a sheet slot: equipment, spell, ability or effect. The creator makes them in the area Items | Current app: "template" in the creator. The `talent` kind is "ability" |
| Personal item | An item a player or GM added by hand to one character | |
| Campaign item | An item a GM made for one campaign | Current app: "campaign template" |
| Proposal | A player's suggestion for a campaign item, waiting for a GM | |
| Deck | A set of cards defined by the system; Draw and Shuffle use it | |
| Campaign | A group's shared space: members, characters, notes and session | |
| GM | A person who runs a campaign. "Game Master (GM)" where someone meets the word first, such as an invitation | |
| Co-GM | A GM who did not create the campaign | |
| Player | A member who plays characters in a campaign | |
| Member | Anyone in a campaign | |
| Invitation | A link that lets someone join a campaign | |
| Notes | Notes and handouts in a campaign | Current app: "content" |
| Reveal, Hide | Show a GM-only note to all players; make it GM only again | Current app: "hide" deletes |
| Delete, Recover | Remove a note and bring it back | Current app: "hide" |
| Audience | Who can see a roll or a note. Screens ask "Who sees it" | |
| GM only, All players, Selected players, Only you | Audiences of notes | |
| Everyone in the campaign, GM only, Only you | Audiences of rolls | Current app: "campaign", "owner only" |
| Session | The GM's play screen for a campaign | |
| Session board | The list of characters and their resources in Session | |
| Scene | A background image with fog and tokens | |
| Fog, Reveal, Conceal | Covering and uncovering parts of a scene | |
| Token | A marker placed on a scene | |
| Display | A tablet or screen that shows scenes to players | |
| Display code | The short code that pairs a display | |
| Activity | The history of changes and rolls | |
| Portrait | A character's picture | |
| Saved, Saving, Changes pending | Sync states | |
| Needs review | A change that conflicted and waits for a decision | |
| Available online only | A sheet this browser cannot keep offline | |
| Read-only | A sheet this tab or browser cannot edit | |
| Debug information | The Account option that shows technical IDs | |

## 2. Internal terms

| Term | Meaning |
|---|---|
| System version | An immutable, validated package used by campaigns and characters |
| Definition ID | A stable identifier for a field, action, entity type or binding |
| Entity | A structured record type, such as a character, monster or item |
| Character state | Stored values of one character, keyed by definition ID |
| Computed field | A value calculated from state and reference data |
| Composition | A system version plus extension versions |
| Principal | The authenticated account of a request, with its scopes |
| Receipt | The stored result of a command, replayed for the same idempotency key |
| Outbox | The client's queue of commands waiting to be sent |
| Reference system | An internal fixture that proves the platform handles real mechanics |
| Custody | A campaign's ownership of a character it created |
| Controller | A member who may play a campaign character |
| Designation | A GM's assignment that lets a member claim a character |
| Generation | A counter that grows each time a membership ends |
