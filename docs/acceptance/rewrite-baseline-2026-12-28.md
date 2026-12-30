# Rewrite baseline, measured by script (2026-12-28)

The [rewrite plan](../superpowers/plans/2026-12-02-clean-slate-rewrite.md),
Section 2.1, set its browser baselines by hand on 2026-12-02. Task P0.1 of the
[implementation plan](../superpowers/plans/2026-12-15-rewrite-p0-p1-implementation.md)
turns them into a script, `next/tools/baseline/measure.ts`, which must reproduce
them on the current app. This record is that check.

**Setup.** The current app outside `next/` is unchanged since `c21d599`, the
commit measured on 2026-12-02. It runs as a production build (`vite build`,
`vite preview`) in front of the HTTP server, with `NODE_ENV=production` and test
sign-in. The setup also has local PostgreSQL 16, the seeded reference d20 system
and Playwright with Chromium build 1243. The throttled phone, three cold opens
(medians) and a 60 s idle window are as described in
[the tool's README](../../next/tools/baseline/README.md). The full output is
[rewrite-baseline-2026-12-28.json](rewrite-baseline-2026-12-28.json).

| Measure | By hand, 2026-12-02 | Script, 2026-12-28 | Target |
|---|---|---|---|
| Sheet open on the throttled phone, until the first roll button shows | 3.3 s, 308 KB | 3.27 s (3.22–3.31), 318 KB | ≤ 1.5 s |
| Same sheet, opened again | 1.0 s | 1.20 s | ≤ 0.5 s, also offline |
| Same sheet, opened again offline | not measured | 0.58 s | — |
| JavaScript before the first screen (gzip) | One 291 KB chunk | 291 KB: one 290 KB chunk, the service worker and a 0.3 KB chunk | ≤ 120 KB |
| API calls to open a sheet | 8, `/api/me` 3 times and `/api/me/preferences` twice | 8: the same, plus the character, its portrait and `/dev/signin/codes` | ≤ 2 |
| Idle GM campaign tab | 20 requests a minute | 20 a minute, all `GET /api/campaigns/:id/activity` | No requests |

**Result: reproduced.** The sheet open, its JavaScript, the API calls and the
idle GM traffic match. The cold transfer is 3% higher; the hand measurement
does not record whether 308 meant kB or KiB (318 kB is 311 KiB). Opening the
sheet again takes 0.2 s longer than by hand: the script waits until the
service worker controls the page before it reopens it, so the reopen is served
by the service worker's caches. The hand method was not recorded. The script's
number is the baseline from now on, and the rewrite is measured with the same
script.

The eighth API call is `GET /dev/signin/codes`. The production build asks it on
every load to find out whether the acceptance-only test sign-in is enabled
(design, "Railway deployment configuration"), so it counts against the target
of two calls unless the rewrite folds that answer into the session read.

The server percentiles of Section 2.1 come from the CI load tests, and the
200-table measurement belongs to P5; neither is part of this script.

## Correction of 2026-12-30

The script waited for the roll button with Playwright, which after a while looks
only every half second, so a time could come out up to 0.5 s too long. It now looks
in the page with every frame, and waits until the service worker is in control.
Measured again on the same machine, five opens (medians), next to the first
numbers of the rewrite's client:

| Measure | Current app | Rewrite, test sheet | Target |
|---|---|---|---|
| Sheet open on the throttled phone | 2.82 s, 317 KB | 1.14 s, 91 KB | ≤ 1.5 s |
| Same sheet, opened again | 0.65 s | 0.27 s | ≤ 0.5 s |
| Same sheet, opened again offline | 0.36 s | 0.22 s | ≤ 0.5 s |
| JavaScript before the first screen (gzip) | 291 KB | 92 KB | ≤ 120 KB |
| API calls to open a sheet | 8 | 2 reads and the change stream | ≤ 2 |
| Idle GM campaign tab | 21 requests a minute | 0 | No requests |

The rewrite's sheet and campaign screens do not exist yet. Its numbers are of a
test sheet that reads, stores and follows a character as the real one will but
draws little, and of an empty campaigns screen. They are measured again with the
real screens in P6.7 and P6.12.
