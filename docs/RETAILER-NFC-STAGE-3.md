# Stage 3 customer traceability

## What changed

- `src/main.tsx`, `src/App.tsx` and `src/services/client.ts` route anonymous visits directly to the portal without dashboard session calls. Existing signed-in trace navigation remains available.
- `src/CustomerPortal.tsx` and `src/customer.css` implement lookup, catalogue and crate history. Visit `/trace/retailer/:publicToken` for retailer name, business, location, distinct batches, crate count and available birds. Search batch, crate, farm or origin and filter by farm and delivery date in the viewer's local time. Summary figures cover all eligible inventory. The match count reflects filters.
- Open **View Full Traceability** at `/trace/retailer/:publicToken/crate/:crateCode`. Each crate has its own quantities, original weight, farm, registration and shipment timeline, temperature, humidity, GPS and selling prices. Expand recorded histories for individual samples. Missing values are identified explicitly. Maps links keep the stored coordinate precision. Prices and sensor readings come from the selected crate only.
- `server/routes.ts` and `server/publicTrace.ts` implement the [public API](API.md). A database snapshot ties the active retailer to delivered shipments and positive stock for that same retailer. No card join is required for catalogue inclusion. Detail requests independently check ownership. GPS is limited to dispatch through receipt, inclusive. Missing or reversed bounds produce no locations. Customer views have no live GPS controls. Public field selection excludes private accounts, internal UUIDs, costs, margins, device IDs and secrets.
- `/trace-search` accepts the existing reader and manual UIDs. `/trace/:tag` and `/trace-search/:tag` resolve assigned cards. Retailer cards redirect to the stable public URL. Delivered legacy crate links retain historical access after sell-out. Unassigned and deactivated tags fail closed. The first successful UID lookup records a scan. Thirty-second refreshes skip duplicate logging. A public URL remains public after physical card replacement or deactivation.
- `src/RetailerCards.tsx`, `src/retailer.css`, `package.json` and `package-lock.json` add local QR generation with qrcode.react using the existing public URL.
- No Stage 3 database migration, live data changes, firmware edits or changes to dispatch, receipt, inventory, pricing or telemetry ingestion.

## Verification

Tests ran against isolated loopback PostgreSQL and the production build. All screenshots use QA fixtures. No production accounts or cards were registered.

| Check | Result |
|---|---|
| npm test with isolated write tests enabled | 18 passed, 0 skipped, 0 failed |
| npm run build | Client and server TypeScript and Vite passed |
| tests/workflow.test.mjs and tests/retailer-nfc.mjs | Pending, sold-out, wrong-owner and invalid token rejection, GPS bounds, field exclusion, sibling isolation, price history, legacy scan counting, active and replaced UIDs passed |
| tests/stage2-browser.mjs with tests/customer-portal.mjs | Dashboard regression, QR rendering, anonymous simulated serial and manual lookup, filters, stock totals, charts, Maps href, missing data and layout checks passed |

For reproduction use only a preconfigured disposable QA database. Set DATABASE_URL and DIRECT_URL to that database before enabling SMARTTRACE_WRITE_TEST=1 for npm test. Run npm run build and node tests/stage2-browser.mjs with Chrome and Playwright available. The browser runner requires its dedicated loopback stage2_ui database on port 55439. PLAYWRIGHT_PATH can specify an external Playwright installation.

[Reader](stage3-screenshots/lookup.png) · [Desktop catalogue](stage3-screenshots/catalogue.png) · [Desktop detail](stage3-screenshots/crate.png) · [Mobile catalogue](stage3-screenshots/mobile.png) · [Mobile detail](stage3-screenshots/mobile-detail.png) · [Missing readings](stage3-screenshots/missing.png)

## Deployment and physical acceptance

1. Deploy the built web assets and restart the updated API together. Proxy /api to Express and serve index.html for deep links under /trace and /trace-search. Confirm the public HTTPS hostname from outside the local network. URLs and QR codes reflect the dashboard origin. Never provision localhost or a private LAN address for customers.
2. Open the retailer URL in a signed-out browser. Compare delivered, in-stock crates with inventory, including older tagged crates. Try a crate code from a different retailer under this URL and confirm it is unavailable. Verify date filtering, maps, prices and missing-data messages.
3. Close Serial Monitor and other applications using the ESP32 port. Connect the existing RC522 reader by USB. In a Web Serial capable desktop browser on HTTPS or localhost open /trace-search, select **Connect RFID Reader**, choose the ESP32 port and tap a registered card. The adapter uses 115200 baud. Verify the correct catalogue. Repeat with manual UID entry and a delivered legacy tag. Check an unregistered card and an already inactive card without changing registrations.
4. Open **Show QR code** on the retailer profile. Scan it from a second phone and verify the exact public HTTPS URL and business before printing. Keep a high-contrast quiet border. The QR can be used independently of NFC.
5. For phone taps, inspect the card with a trusted NFC utility first. Confirm NDEF support, writable state, adequate capacity and permission to write. Preserve any existing contents. If uncertain, use the printed QR or a separate compatible NDEF sticker away from the reader card. A readable RC522 UID alone does not establish NDEF compatibility.
6. On an approved blank NDEF tag write the copied public HTTPS URL as the first NFC Forum URI record. Leave it unlocked during testing. Never encode a password, session, device token or private account details. Read it back, compare the complete URL, then tap with unlocked NFC-enabled Android and supported iPhone devices and follow the notification. Recheck the original reader UID and retailer assignment. See [Android NFC dispatch](https://developer.android.com/develop/connectivity/nfc/nfc) and [Apple background tag reading](https://developer.apple.com/documentation/corenfc/adding-support-for-background-tag-reading).

## Limits

No live deployment, physical Stage 3 reader, QR camera, phone NFC or external Google Maps navigation was verified. Chrome tests used simulated serial input, inspected destination links and checked 1366 and 390 pixel layouts. Full histories are fetched on each refresh even though long lists expand progressively. Measure high-volume crates before scaling. Vite warned about the 720.73 kB main JavaScript chunk (216.34 kB gzip). The customer component is separately loaded.
