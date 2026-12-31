# W34 A scene holds 200 tokens and 50,000 dabs, as rows

Status: Settled on 2026-12-30 as recommended in the P5 plan (S2). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

Tokens and fog strokes are rows of their own. The current app keeps them as one
value in the scene and writes all of it for every token that moves.

A scene holds at most 200 tokens and 50,000 dabs. A stroke has at most 512 dabs,
as before. When a dab covers the whole scene, everything under it is dropped, so
"reveal all" and "conceal all" also make room.

Each token carries whether it stands in the open. The command that moves a token
or changes the fog works it out, so a display's snapshot reads no fog.

## Consequences

50,000 dabs are 750 brush strokes across a whole map. Who reaches the limit is
told to reveal or conceal the whole scene first.
