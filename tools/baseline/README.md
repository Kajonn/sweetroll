# Baseline measurements

`measure.ts` measures how fast the app opens in Chromium, and what it asks the
server, at any address, and writes it as JSON. The targets are in the
[product spec](../../spec/product.md); the app before the rewrite was measured
the same way ([record](../../docs/acceptance/rewrite-baseline-2026-12-28.md)).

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

## Measure

The server serves the web client. Start it as the [README](../../README.md)
says, with `SWEETROLL_WEB_DIR` and a database of its own, and leave the machine
alone while it measures:

```sh
npm run -w @sweetroll/web build
node tools/baseline/measure.ts --base-url http://127.0.0.1:3000 --out baseline.json
```

`--chromium <path>` launches another Chromium than the one of Playwright.
`--label` is copied into the output, for the commit and the machine.
