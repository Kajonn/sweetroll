# Baseline measurements

`measure.ts` measures the browser numbers of the rewrite plan's Section 2.1
against a running app at any base URL, with Playwright Chromium, and writes
them as JSON. The current app was measured with it; P6 and the P7 cutover
measure the rewrite the same way.

| Output | What it measures |
|---|---|
| `sheetOpen.coldMs`, `coldTransferKB` | A signed-in player in a fresh browser opens a character sheet on the throttled phone, until the first roll button shows; bytes on the wire in that time |
| `sheetOpen.warmMs` | The same page opens the sheet again |
| `sheetOpen.offlineMs` | The same page opens it again with the network off (`null` if it cannot) |
| `firstScreenJavaScript` | The scripts loaded before the roll button showed, sized gzip-compressed (whether or not the server compresses) and as transferred |
| `apiCallsPerSheetOpen` | Requests to the app server from the cold open until no request has started or finished for 2 s (at most 10 s), by method and path |
| `idleGmCampaignTab` | Requests a GM's open campaign tab makes in a quiet window (60 s by default), 5 s after it loads |

Times and sizes are medians of `--runs` cold opens (3 by default); each run
uses a fresh browser context. 1 KB is 1000 bytes. The throttled phone is a
360 × 640 viewport, 150 ms latency, 1.6 Mbit/s down, 750 kbit/s up and a 4×
CPU slowdown, set through the Chrome DevTools protocol. Each run of the
script creates one character and one campaign.

## Measure the current app

The current app runs as a production build: `vite preview` in front of the
HTTP server, which runs with test sign-in. Use a database of its own:

```sh
# From the repository root, with PostgreSQL running.
export DATABASE_URL=postgres://sweetroll:sweetroll@localhost:5432/sweetroll_baseline
export AUTHORITATIVE_ROLL_SECRET=development-only-roll-secret-32-bytes
npm run web:build && npm run db:init
(cd web && IMAGE_SCAN_FIXTURE_PORT=3210 IMAGE_SCAN_FIXTURE_HEALTH_PORT=3211 node scripts/image-scan-fixture.mjs &)
NODE_ENV=production COOKIE_SECURE=false SWEETROLL_TEST_AUTH=1 PORT=3200 \
  SWEETROLL_CLAMD_HOST=127.0.0.1 SWEETROLL_CLAMD_PORT=3210 npx tsx src/bootstrap/http.ts &
(cd web && PREVIEW_PORT=4274 SWEETROLL_BACKEND_TARGET=http://localhost:3200 npm run preview &)

# From next/.
node tools/baseline/measure.ts --base-url http://localhost:4274 --out baseline.json
```

`--chromium <path>` launches another Chromium build, for example one installed
for a different Playwright version. `--label` is copied into the output, for
the commit and the machine. `--target` picks how the script signs in and what
it waits for (`targets.ts`).

## Measure the rewrite

Its server serves the web client. `SWEETROLL_BENCH` adds the sheet that is
measured until the real one exists; the idle window is on the empty campaigns
screen until then.

```sh
# From next/, with DATABASE_URL and AUTHORITATIVE_ROLL_SECRET set as in next/README.md.
SWEETROLL_BENCH=1 npx --workspace @sweetroll/web vite build --outDir dist/tested
SWEETROLL_WEB_DIR=apps/web/dist/tested node apps/server/src/main.ts &
node tools/baseline/measure.ts --target rewrite --base-url http://localhost:3000
```
