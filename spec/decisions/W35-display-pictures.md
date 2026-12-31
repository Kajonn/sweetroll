# W35 A display's pictures are WebP of a bounded size, kept in memory

Status: Settled on 2026-12-30 as recommended in the P5 plan (S3). The owner asked to be consulted only where there is no certain recommendation; the owner can change it.

## Decision

The map for a display is WebP with at most 2,560 pixels on its longest side. A
token's art is WebP with at most 1,024 pixels. Hidden pixels are painted black in
the full size, before the picture is made smaller, so nothing hidden bleeds into
what is sent.

The results are kept in memory, up to a total size, instead of on disk.

## Consequences

The WebP encoder runs at its lowest effort. On a drawn map of 2,560 pixels a side
that takes 0.1 s instead of 0.6 s, for a file of the same size and quality.

Measured on a detailed map of 4,096 pixels a side: 0.3 MB instead of 15.8 MB, in
about the same time. A tablet on a venue's network shows a revealed room much
sooner.

No copy of a map stays behind on disk, so revoking a display and deleting an image
have nothing to clean up. After a restart the first request for a map draws it
again.
