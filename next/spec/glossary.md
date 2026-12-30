# Glossary

Status: **draft for owner approval (P0.6).** Once approved, this list is the
single source of user-facing terms (decision
[W13](decisions/W13-task-first-screens.md)); translations and screens use these
words. The "Open" column marks terms where the current app differs or a choice
is needed. Section 3 recommends an answer for each open term.

## 1. User-facing terms

| Term | Meaning | Open |
|---|---|---|
| System | A set of rules and a character sheet design, made in the creator | |
| Version | A published, unchangeable snapshot of a system | |
| Extension | Extra items and abilities for a system, published separately | |
| Rules and extensions | A character's or campaign's system version plus its extensions | Internal name: composition |
| Draft | The unpublished working copy of a system | |
| Publish | Make a draft into a new version | |
| Template | A ready-made system to start from (Blank is one) | Clashes with item templates; consider "starter system" |
| Character | A sheet with its values, owned by a person or a campaign | |
| Sheet | The page that shows a character | |
| Play | The sheet view used during a session | New |
| Manage | The sheet view for setup, history, export and rules | New |
| Attribute | A value on a sheet, such as Strength | Internal name: field |
| Resource | A value with a current amount and a maximum, such as health | |
| Action | A button on the sheet that rolls or changes a resource | |
| Roll | The result of an action's dice, saved with its details | |
| Outcome | The named result of a roll, such as "weak hit" | |
| Push | Rerolling some dice of a saved roll, where the rules allow | |
| Apply | Subtract or add a saved roll's total to a resource | |
| Item | Something placed in a sheet slot: equipment, spell, ability or effect | The creator shows the `talent` kind as "ability" |
| Personal item | An item a player or GM added by hand to one character | Current app: "Personal" origin |
| Campaign item | An item a GM made for one campaign | Current app: "campaign template" |
| Proposal | A player's suggestion for a campaign item, waiting for a GM | |
| Deck | A set of cards defined by the system; Draw and Shuffle use it | |
| Campaign | A group's shared space: members, characters, content and session | |
| Game Master (GM) | A person who runs a campaign | Current app uses both "GM" and "Game Master" |
| Co-GM | A GM who did not create the campaign | |
| Player | A member who plays characters in a campaign | |
| Member | Anyone in a campaign | |
| Invitation | A link that lets someone join a campaign | |
| Content | Notes and handouts in a campaign | Consider "notes" |
| Hide / Recover | Remove content from view and bring it back | Hide is not "GM only" |
| Audience | Who can see a roll or content | |
| GM only, All players, Selected players, Only you | Content audiences | Current app shows "Owner only" for rolls and "Only you" for content |
| Campaign | Roll audience: everyone in the campaign | Same word as the campaign itself |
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

## 3. Recommended answers to the open terms

Until the owner decides, new screens use these words.

| Open term | Recommendation | Why |
|---|---|---|
| Template (a system to start from) | **Starter system** | "Template" then has one meaning less, and the words say what it is |
| Template (an item in the creator) | **Item**, in the creator's area **Items** | Creators make items; that they are copied is an internal matter |
| Creator area "Sections" | **Sheet** | It is where the sheet is laid out |
| Play, Manage | Keep both | They name what a person is about to do |
| Personal item, Campaign item | Keep both | They say whom the item belongs to |
| Game Master (GM) | **GM** everywhere; "Game Master (GM)" where someone meets the word for the first time, such as an invitation | One short word, explained once |
| Content | **Notes**, holding notes and handouts | "Content" says nothing about what is inside |
| Reveal, Hide (a note) | **Reveal** shows a GM-only note to all players, **Hide** makes it GM only again | Today "Hide" deletes, which is not what a GM expects in a session |
| Hide, Recover (a deleted note) | **Delete** and **Recover** | Same words as for other things that can come back |
| Owner only | **Only you**, for rolls too | One audience, one name |
| Campaign (roll audience) | **Everyone in the campaign** | Not the same word as the campaign itself |
