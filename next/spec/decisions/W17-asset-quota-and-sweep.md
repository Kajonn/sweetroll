# W17 One asset quota and a sweep

Status: Proposed, waiting for owner confirmation. Made while implementing the command kernel (P1.6).

## Decision

One quota per uploading user covers all images: 100 MiB and 256 assets,
thumbnails included. Assets without references are swept after 24 hours.

## Consequences

Design Section 7.8 counted campaign media per campaign and item images per
user, and left the sweep for files a crash leaves behind as a follow-up. A GM's
uploads to several campaigns now share one quota.
