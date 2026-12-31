# Use the API from a program

A program can do what a person can do in the app, over the same API. The contract
is [`openapi.json`](../../packages/contracts/openapi.json); every server has its
own at `/api/v1/openapi.json`. This guide says what the contract does not.

## Start

1. Sign in, and make a token under **Account → API tokens**. It is shown once. In
   production there are none until there is a real sign-in.
2. Send it with every request, over HTTPS unless the server is on your machine:

   ```sh
   export SWEETROLL_API_TOKEN=…
   curl -H "Authorization: Bearer $SWEETROLL_API_TOKEN" http://localhost:3000/api/v1/systems
   ```

Two programs show the way through. They need Python 3 and nothing else:

| Program | What it does | Token |
|---|---|---|
| [`character.py`](character.py) | Checks a system, publishes it, makes a character and changes it. | Read and change systems and characters. |
| [`campaign.py`](campaign.py) | A GM makes a campaign and invites a player, who brings a character and rolls. Then a note, an item that the player proposes, a scene with fog, and a code for a display. | `SWEETROLL_GM_TOKEN` with all six rights, and `SWEETROLL_PLAYER_TOKEN` of another account with those for characters and campaigns. |

```sh
python3 docs/api/character.py --base-url http://localhost:3000
python3 docs/api/campaign.py --base-url http://localhost:3000    # --no-scene without an image scanner
```

[`d20.json`](d20.json) is the system that they publish. `--document` takes another.

## Rights

`x-required-scopes` in the contract names what a route needs. The right to change
something includes reading it. A token never does more than its owner can: a GM
sees every character of the campaign, a player their own, and for all others the
answer is `404`, as if there were nothing. What changes a character and its
campaign at once needs both rights.

A token has no access to other tokens, to browser sessions or to what a display
shows.

## Change something

- **Revision.** Send the revision that you read last, as `expectedRevision` or
  under the longer name that the contract has where there are several. When
  somebody was faster, the answer is `409 conflict` with
  `details.latestRevision`: read again, and decide again.
- **Key.** Send a new `idempotencyKey` with every command that has one, and the
  same key with the same body when you try once more because no answer came. You
  get the first answer again, and nothing happens twice. This works for 30 days.
  The same key with another body is `409 idempotency_mismatch`. A command without
  a key can be sent twice: it sets something, such as who may use a system.
- A repeated answer never has a secret in it: when the answer with the token of an
  invitation is lost, make the invitation a new token (`…/rotate`).

## Errors

Every error has a `code`, a `message` and a `requestId`; the codes are in
[API and server](../../spec/api.md#2-errors). A document that is not valid is no
error for `POST /systems/validate`: the answer has `valid: false` and the
`diagnostics`, each with its place in the document.

## Limits

- 600 reads and 120 changes a minute for an account, over all its tokens. Of the
  changes, 12 may check a document, 6 publish and 30 upload. `429` says in
  `Retry-After` how many seconds to wait.
- A list gives 25 entries, or up to 100 with `limit`. `nextCursor` goes into the
  next request as `cursor`, with the same filters; it is `null` at the end.
- A document and a picture have at most 5 MiB. `x-max-body-bytes` in the contract
  is the limit of a whole request.

## Good to know

- **Systems.** `SystemDocument` in the contract is the shape of a system, and the
  [grammar](../../spec/grammar.md) is what its formulas can say. A draft can start from nothing (`name`), from a version that you may
  use (`source` with `kind: "clone"`; the starter systems are at `GET /templates`)
  or from an export (`kind: "import"`). A published version never changes. Until
  you share a system, only you can use it.
- **Characters.** `GET /characters/creation-options` lists what a version offers: the
  fields with their limits, ready-made characters and the places for items. A
  character keeps its version until somebody changes it.
- **Items.** `GET /characters/{characterId}/templates` lists what fits. Send the
  `source` of a campaign item, or `templateId: null` with `values` for one that only
  this character has.
- **Rolls.** The server rolls. An action that needs a target or answers another roll
  says so in `…/actions/{actionId}/roll-options`. In a campaign, `audience` says who
  sees the roll. A roll changes nothing by itself: `…/resources/{resourceId}/apply-roll`
  takes its total from a resource, or adds it.
- **Pictures** go as `dataBase64` in JSON, and need a `description`.
- **Displays.** `POST /campaigns/{campaignId}/display-codes` gives a code for the page
  `/display`, which works for five minutes and once.
- **Changes as they happen.** `GET /characters/{characterId}/events` and
  `GET /campaigns/{campaignId}/events` stay open and say what has changed, not how.
  Use them instead of asking again and again.
