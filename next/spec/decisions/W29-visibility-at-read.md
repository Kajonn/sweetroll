# W29 Activity follows the visibility of its source

Status: Settled on 2026-12-30 as recommended in the P4 plan (G3). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

An activity entry names what it is about: a roll, a note, a character or the
campaign. It stores no audience. The query that reads activity asks the source:

- a roll: its audience and whose roll it is;
- a note: its audience and readers now, and whether it is hidden;
- a character without a roll: only on that character's sheet;
- anything else: every member of the campaign.

## Consequences

Hiding a note or taking a reader away hides its entries at the next read, without
a second write. The audience columns that P1 added to `activity` are gone.
