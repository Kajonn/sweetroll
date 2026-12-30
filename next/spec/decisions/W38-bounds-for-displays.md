# W38 Bounds for paired displays

Status: Settled on 2026-12-30 while building P5.5. The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

- A campaign has at most 50 displays that are not revoked. A GM who needs another
  one revokes one first. The current app has no limit, so the list of displays,
  which has no pages, could grow forever.
- A revoked display leaves the list seven days after it was revoked, as revoked
  sessions and tokens do.
- A GM can revoke a display in an archived campaign too. The current app answers
  `404` there until the campaign is recovered, and the display goes on showing
  its scenes until then.
- A code of an archived campaign pairs nothing, and still works when the campaign
  is recovered in time.

## Consequences

The list of displays stays short enough for one answer. What a table uses, a few
screens, is far below the limit.
