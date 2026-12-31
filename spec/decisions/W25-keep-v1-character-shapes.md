# W25 Character routes keep their `/api/v1` shapes, with one read for the sheet

Status: Settled on 2026-12-30 as recommended in the P3 plan (C1, C4). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

The character routes keep the request fields, response fields and status codes of
the current `/api/v1`. The differences:

- Error codes follow [W20](W20-error-codes.md): `invalid_value` becomes
  `unprocessable`, and a stale revision is a `conflict`.
- Every roll has an ID ([W26](W26-one-rolls-table.md)).
- `GET /characters/{id}/play` is new. It answers the sheet, the view to draw, the
  portrait and item art, the decks and the applicable rolls in one response.

## Consequences

The scenarios run unchanged against both apps, and `sweetroll-dnd5e` needs no
update. The browser opens a sheet with one request besides the session read. The
plain sheet read stays small for scripts.
