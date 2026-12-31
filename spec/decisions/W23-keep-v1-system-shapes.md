# W23 System and extension routes keep their `/api/v1` shapes

Status: Settled on 2026-12-29 as recommended in the P2 plan (S3). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

The system and extension routes keep the request fields, response fields and
status codes of the current `/api/v1`, with two exceptions:

- Error codes follow [W20](W20-error-codes.md): `invalid_package` becomes
  `unprocessable`, with the diagnostics in `details`.
- A preview is returned and not stored, so its response has no `snapshotId` and
  no `expiresAt`. No route of the current app reads a stored preview.

## Consequences

The scenarios run unchanged against both apps, and `sweetroll-dnd5e` needs no
update for these routes. Better shapes wait until after cutover. The extension
routes that the current OpenAPI file leaves out are documented.
