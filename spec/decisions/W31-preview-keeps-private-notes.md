# W31 A preview as a player leaves out that player's private notes

Status: Settled on 2026-12-30 while the P4 scenarios were written. It follows from the domain spec; the owner can change it.

## Decision

A GM who previews the campaign as a player sees what that player can read, except
notes whose audience is "owner only". A GM cannot read those in any other way
either.

## Consequences

The current app shows them in the preview, with their text. The domain spec
(Section 8.3) says that another creator's owner-only note stays hidden from GMs,
so this is an error there and not a feature to keep.
