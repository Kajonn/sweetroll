# W26 One table for all rolls; a roll's ID is made in its command

Status: Settled on 2026-12-30 as recommended in the P3 plan (C2, C3). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

Every roll is one row in `rolls`, whether or not it can be pushed, and activity
refers to it. Every answer that contains a roll has its ID.

The server makes the ID in the command and saves it with the roll and the receipt
in one transaction. The dice derive from the ID.

## Consequences

A retry finds the receipt and gets the same roll. If the transaction failed,
nothing was saved and nobody saw a result, so the retry may roll other dice. The
current app records the ID first in a separate transaction; that step is gone.

A client that wants to know whether a roll can be pushed looks at `push`, not at
whether there is an ID.
