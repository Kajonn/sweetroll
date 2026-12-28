# Rules language

System packages hold data and simple expressions. They never run JavaScript,
make network requests, read files or start server commands. Expressions are
parsed into a small typed syntax tree and evaluated by the platform within hard
budgets. The grammar is specified in
[grammar 1.0](../../docs/contracts/grammar-v1.0.md), for system and extension
document and package 2.0.

## 1. Package outline

```yaml
systemPackage:
  metadata: { systemId, versionId, semanticVersion, name, language }
  entities: [ { id, label, fields } ]
  referenceData: [ { typeId, records } ]
  sheets: [ { id, targetEntityType, sections, elements, bindings } ]
  expressions: [ { id, context, resultType, ast, dependencies } ]
  actions: [ { id, inputs, rollNotation, output } ]
  validations: [ { id, condition, severity, messageKey, targetId } ]
  limits: { maxExpressionCost }
  integrity: { schemaVersion, checksum }
```

The package format is documented and versioned independently of any game
system. An encoded system document may be 5 MiB, and so may the package compiled
from it; validation and publishing reject a larger package with
`limit_exceeded`, so every published version can be exported and imported
again.

The rules package owns its versioned documents: the stored character state,
roll results and the character view, each with a schema and a
`schemaVersion`. Field types, expression functions, action kinds and dice-pool
reducers are registries of one module per kind. A new rules capability is a new
module and needs no database, server or API change (decision
[W14](decisions/W14-rules-registries.md)).

## 2. Expressions

- Arithmetic, comparison and logic: `+ - * / %`, `== != < <= > >=`, `&& ||`,
  and the functions `min`, `max`, `round`, `floor`, `ceil` and `abs`.
- Field access by stable identifier: an entity's fields through `fields.`, an
  action's inputs through `inputs.`. Resources expose `.current` and `.max`.
  Double-quoted choice IDs compare with `==`; multi-choice fields use `has`.
- `if(condition, a, b)` needs two branches of the same scalar type and
  evaluates only the chosen branch.
- Computed fields may depend on other computed fields of the same owner;
  dependency cycles are rejected at publish.
- **Scopes.** Fields belong to an entity or a template. Option IDs are local to
  their choice field, inputs to their action and granted action IDs to their
  template. Pickers identify a field by owner and field ID. A granted roll reads
  the character's common fields through `fields.` and its own entry through
  `item.`; a template formula reads its own fields through `item.`.
- **Reference tables** declare a key column and typed columns. `lookup` finds an
  exact key; `lookupBand` finds the highest numeric key at or below its
  argument. A choice field can take its options from the IDs and labels of
  dataset rows.
- **Slot aggregates** read one slot. A template lists its per-unit number
  fields (`quantityFields`, such as weight); sums multiply only those by the
  entry's quantity, so two carried armours weigh double but grant their bonus
  once. Counts count entries; `maxOf` takes the largest value; `sumWhere` and
  `countWhere` take a boolean filter, which may be a computed boolean field.
  Aggregates may read computed number fields. Composition checks the field types
  of every template a slot accepts, extensions included.
- **Template formulas.** A computed template field reads its own entry and
  reference data. Template computed fields and resource maxima may also read
  the character's stored fields (never its computed values) through `fields.`,
  for fields every entity that shows the slot defines. The sheet and the API
  return an entry's computed fields with the entry, read-only. Quantity never
  multiplies a computed field. This is how "one entry per class" works: a class
  entry computes what it contributes at its level and the character sums the
  slot; multiclassing adds entries.
- **Shared formulas.** Several templates may use one computed or roll
  expression. It compiles against the fields every owning template defines
  with the same type. Granted actions that share a roll formula declare the
  same inputs, target, outcomes and details; their labels may differ. Entity
  expressions and extension templates have one owner.
- Changing an expression is non-breaking when its context and declared result
  type stay the same. Creator previews and the server compile the same grammar.

Not supported: an effect engine (set, increment, append) and action chains such
as "against target.defense". Resource changes are built-in actions.

## 3. Resources

- A computed maximum is rounded down to the resource's step within its bounds.
  When the maximum falls, the current value is clamped.
- `startFull` starts a resource at its maximum on a new character and fills it
  when a computed maximum first rises from 0; later rises leave the current
  value alone.
- A template resource may have a computed maximum, normalized for each entry
  before the sheet is evaluated.
- `resourceBatch` applies ordered resets and amounts to the entity's own
  resources in one revision; amounts stop at the bounds. Entry resources are not
  part of a batch.

## 4. Dice

- Standard notation (`2d6`, `d20 + 2`), keep highest or lowest (`4d6kh3`),
  `adv(d20)` and `dis(d20)` (two dice, keep one), dice counts and sides from
  fields, and counted successes at a threshold.
- Dynamic dice parameters, reroll once, bounded explosion, one reducer per pool
  (keep, count or symbol) and reuse of an earlier named group.
- **Named groups.** `group("attribute", "Attribute", dice(fields.attribute, 6))`
  names a pool. `countSuccesses` may count a group; a bare group sums its dice.
  Each branch of an `if` may name the same group; a group named on every branch
  can be read afterwards with `rolled`. Success counts need direct dice
  operands; a valid zero pool is legal.
- **Custom dice.** A system defines up to 16 custom dice of up to 20 equally
  likely faces. A face has a number, an optional label and optional symbol
  counts. `dice(4, "fudge")` sums four draws; `countSymbol` counts a symbol over
  a pool's final faces, including earlier named pools. Previews, the sheet, the
  session board, activity and exports show face labels and symbols. Push
  policies apply to standard dice.
- A roll expression produces a number.
- **Breakdown.** Every roll saves one breakdown graph: group subtotals,
  thresholds, each die with a stable identity, original and replacement faces,
  explosion chains, reductions and group reuse. Activity and campaign export keep
  it; character state exports exclude history. Grouped details go only to
  readers who may see the roll, independently of sheet access. Creator preview,
  play, the session board and cached activity show the same breakdown.
- If a roll's arithmetic fails, the command is rejected with a reviewable `422`
  and no fallback or partial roll is saved. Computed fields and validations
  keep their scalar fallbacks.

## 5. Rolls, outcomes and pushes

- A roll is a button press: the server evaluates it and returns the normalized
  expression, each die, modifiers, total, outcome and audience. Rolls never
  change the character; a person may apply a saved total to a resource
  ([domain](domain.md#3-the-sheet)).
- **Outcomes.** A roll action lists ordered outcome bands and named details,
  each an expression evaluated after the roll with `roll.total`, the action's
  values and its named groups (`rolled("group")`), never new dice. The first
  true band names the result (a miss, weak hit or strong hit; a critical,
  success, fumble or failure); details are numbers such as a margin. The result
  carries `outcome { id, label }` and `details`. The output template accepts
  `{outcome}`, `{detail.id}`, `{fields.id}`, `{inputs.id}` and, for granted
  actions, `{item.id}`, checked at publish; the outcome label is appended when
  the template omits it. A pushed roll is described again. Extensions cannot
  define outcomes yet.
- **Pushes.** Action and group push policies opt dice in, including modified
  pools. An online command names a saved parent roll and rerolls only eligible
  dice of its original pool, each chain from its starting die. A parent has at
  most one child, enforced by the database together with the lineage and
  receipt, independently of the character revision. A push keeps the root
  roll's audience or narrows it, and stays readable by the person who made it.
  Its eligibility is checked against the revision the server read, under the
  character lock. Pushes are never created offline and change no resources.

## 6. Targeted and opposed rolls

- A roll action can declare a target entity and read its fields through
  `target.<fieldId>`. `target.otherEntityIds` lets the target be a character of
  several entities, read through their common fields. `target.optional` lets the
  action run without a target; then the roll formula cannot read `target.`, and
  outcomes and details that read it are skipped.
- A response action reads `opposed.total` from a saved roll the responder can
  see under current membership. Each account responds once per source roll.
- Both run on active campaign sheets. The server locks the campaign before
  reading the actor's and target's sheets and requires the same rules
  composition. Responses and pushes share the stored roll lineage, with
  separate links for a response's source and a push's parent.
- A targeted roll shows the target values it read to the roll's audience. The
  target picker shows eligible character names; sheet access follows the normal
  controller and GM permissions. Opposed rolls have no separate privacy layer.
- Players pick targets and recent rolls on the sheet or the session board.

## 7. Card decks

- A system defines up to 4 decks. A deck names a dataset whose records (1 to
  200) are its cards. A deck's only state is its remaining order.
- A campaign shares one state per deck among its characters; a standalone
  character has its own.
- `draw` takes a fixed number of cards (1 to 10) from the top; `shuffle`
  returns all cards and reorders them. The order follows from the roll secret
  and a shuffle ID: the server-generated ID of the shuffle command, or of the
  first draw from a never-shuffled deck.
- Both commands are online only and idempotent and run inside the command
  transaction after the deck state is locked, so concurrent draws never deal
  the same card. They leave the character revision unchanged.
- A draw is saved like a roll, with the same audiences, activity, session board
  and export. Its result lists each card's label and columns and the cards left.
  A draw larger than the deck deals what is left; a draw from an empty deck is
  refused with a readable message until a shuffle. A shuffle is recorded in the
  character's activity.
- Cards that a later version removes are skipped; new cards enter at the next
  shuffle. The API returns the cards left per deck.
- The creator edits decks and cards in the Dice tab, over the dataset editor.
- There are no hands, discard piles, peeking, dealing to others or returning
  single cards. Formulas cannot read drawn cards; templates and extensions cannot
  grant deck actions.

## 8. Budgets

| Limit | Value |
|---|---|
| Expression size | 1,024 bytes |
| Nodes per expression | 256 |
| Expression depth | 32 |
| Nodes per sheet (all computed fields and validations of one sheet) | 8,192 |
| Draws per roll, rerolls and explosions included | 100 |
| Sides per die | 1,000 |
| Explosions per starting die | 10 |
| Custom dice per system | 16, of up to 20 faces |
| Decks per system | 4, of 1 to 200 cards |

The sheet budget is recorded in the package's effective limits. Publishing
rejects a sheet above it with `limit_exceeded` at the entity, so a published
system cannot fail every character with `budget_exceeded`. Slot aggregates
charge the slot's full capacity against it; each read of a computed template
field is charged for every entry the slot can hold, as the field's formula plus
the computed fields it depends on.

Evaluation that exhausts a budget fails with `budget_exceeded` (HTTP 422),
with no partial output and nothing saved.
