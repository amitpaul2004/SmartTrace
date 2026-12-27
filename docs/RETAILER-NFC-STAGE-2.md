# SmartTrace retailer NFC frontend

## Implementation

Stage 2 connects the existing role-specific APIs to the React dashboard. The continuation reused the implementation and populated QA databases already present in the workspace. No additional migration, live write, firmware edit or customer portal implementation was needed.

| File | Responsibility |
|---|---|
| [App.tsx](../src/App.tsx) | Administrator route, role navigation, handling every returned crate, shipment status, receipt, inventory and analytics |
| [RetailerCards.tsx](../src/RetailerCards.tsx) | Administrator directory, card lifecycle, copyable retailer URL, retailer account card and shared dialog and retailer details |
| [BatchModal.tsx](../src/BatchModal.tsx) | Digital selection, NFC lookup, manual crate weights, totals, purchase price, safe retries |
| [RfidReader.tsx](../src/RfidReader.tsx) and [rfid.ts](../src/rfid.ts) | Web Serial session, malformed input handling, repeat suppression and disconnect cleanup |
| [client.ts](../src/services/client.ts) | Typed Stage 1 API calls, separate original and available quantities, non-cancelled shipment mapping |
| [retailer.css](../src/retailer.css) | Responsive registry, dialog, dashboard and controls |
| [stage2-browser.mjs](../tests/stage2-browser.mjs) | Chrome verification against isolated PostgreSQL and the actual Express routes |

### Administrator

Open **Retailer NFC** at `/retailer-nfc`. The directory shows registered retailers, active cards and retailers without active cards. Search by name, business or Login ID. Choose Register Card, select the account, connect the reader, scan and review the detected UID before confirming. Both inactive retailer cards and legacy crate tags reserve UIDs. The availability message reflects the last directory refresh. The server enforces final uniqueness. Refresh after a concurrent registration conflict.

Use **Replace** on an active card to scan a new one. Use **Deactivate** to suspend it. Expand **Public URL & inactive cards** to activate an inactive card when the account has no active card. Replacement retains the retailer's public token. The legacy crate registry remains separate.

### Farmer

Open **Chicken batches → Register batch**. Select digitally or scan the retailer card. The form displays name, business, location and Login ID. Changing methods, unknown scans, malformed reader data and disconnections clear a stale selection. A newer scan supersedes an earlier lookup. Repeated reads of the same UID within 1.5 seconds are suppressed.

Enter origin, destination and optional purchase price. Add or remove crates, keeping at least one. Enter positive whole bird counts and kilograms with up to three decimals. Totals are calculated in integer grams. There is no interface count cap. The existing API request-size and transaction limits apply. Weight is manual.

Create batch sends the selected Login ID and all crate allocations. A submission lock prevents duplicate clicks. Retrying an unchanged payload in the same open form reuses its Idempotency-Key. Editing the payload or opening a new form starts a new submission. After an ambiguous network failure, check Shipments before starting a new form. The server generates the IDs and the dashboard retains each individual crate and shipment.

### Retailer

The overview shows the active UID or absence of an active card, the stable URL, incoming shipments and recent deliveries. The existing account endpoint returns only active cards, so it cannot distinguish an unregistered account from a deactivated card. Incoming crates lists ready and dispatched items. Open a shipment to confirm physical receipt after dispatch. Inventory separates original quantity and weight from editable available stock and selling price. Analytics includes crate IDs.

Both URL copy controls use the browser's current origin and the retailer profile token. Localhost links remain local. The retailer portal is explicitly marked as pending and should not be distributed to customers until Stage 3 and a public HTTPS origin are ready.

## Verification

- Production client and server builds passed. Vite reported a 706.55 kB minified JavaScript bundle, 210.33 kB gzip, above its 500 kB warning threshold.
- All 17 tests passed with zero skips. The database workflow used isolated PostgreSQL. Existing RFID parsing, GPS handling, Maps links, card permissions, legacy compatibility, concurrent registration, transaction rollback, shipment and stock tests passed.
- The separate Chrome workflow passed using the built frontend, Express routes, isolated test accounts and simulated Web Serial input. The test blocks external browser requests. It verified legacy and duplicate conflicts, bad data, repeated scans, disconnection, activation, replacement, stable URL copying, digital and scanned submissions, add/remove, distinct IDs, retry key reuse, independent reception, stock editing, prices and analytics.
- The two-crate example summed 15 and 22 birds and 31.125 and 44.2 kg to 37 birds and 75.325 kg. A different retailer saw no incoming shipments. Receiving one created one stock record and left the other shipment in transit. Available stock was edited to seven while the original quantity remained visible.
- Desktop 1366 × 900 and mobile 390 × 844 layouts passed browser overflow checks. Screenshots show synthetic QA accounts and URLs from isolated runs. No live retailer card was registered. Hardware and mobile-device testing remain pending.

### Screenshots

| Workflow | Desktop | Mobile |
|---|---|---|
| Administrator | [Registry](stage2-screenshots/admin.png), [scan confirmation](stage2-screenshots/registration.png) | [Registry](stage2-screenshots/admin-mobile.png) |
| Farmer | [Multi-crate batch](stage2-screenshots/farmer.png) | [Retailer selection](stage2-screenshots/farmer-mobile.png), [totals](stage2-screenshots/farmer-mobile-totals.png) |
| Retailer | [Overview](stage2-screenshots/retailer.png), [inventory](stage2-screenshots/inventory.png) | [Overview](stage2-screenshots/retailer-mobile.png), [incoming](stage2-screenshots/incoming.png) |

### Repeat the browser check

Use the existing provisioned local QA database and an installed Chrome browser with Playwright accessible through Node resolution or PLAYWRIGHT_PATH. Build both targets before running the browser test. The script only accepts a loopback test URL matching its stage2_ui database pattern. It adds isolated test fixtures and preserves previous rows. Rerun screenshots go to dist-server/stage2-screenshots when the database already contains users.

```powershell
$env:DATABASE_URL='postgresql://postgres@127.0.0.1:55439/stage2_ui3'
$env:DIRECT_URL=$env:DATABASE_URL
$env:SMARTTRACE_WRITE_TEST='1'
npm.cmd test
npm.cmd run build
node tests/stage2-browser.mjs
```

Use a dedicated test shell and close it after testing. Never enable write tests against live data.

## Physical acceptance checklist

1. Use an isolated QA backend for practice. Connect the existing ESP32 and RC522 by USB. Keep the installed firmware. Confirm the serial output at 115200 baud is a newline-terminated `RFID UID: <hex>` with 8, 14 or 20 hexadecimal characters including leading zeros. Close Serial Monitor so the browser can open the port.
2. Open the frontend on localhost or HTTPS in desktop Chrome or Edge. Sign in as an administrator and open Retailer NFC. Select an eligible test retailer, click Connect RFID Reader and choose the ESP32 serial port.
3. Scan an unused card. Compare its UID and retailer details. Hold it near the reader to check repeat suppression. Confirm once, refresh and check the active count. No write should occur before confirmation.
4. Try the same card for a different test retailer, then a legacy crate card. Confirm registration stays disabled. Disconnect USB, verify the selection clears, reconnect and scan again.
5. On a test account only, deactivate and reactivate the card. Replace it with another unused card. Confirm the URL stays unchanged and the old card no longer identifies the retailer.
6. Sign in as a farmer. Scan the active card, check all four identity fields, try an unknown card and verify an earlier selection cannot be submitted. Switch to digital selection and check the same retailer can be selected without the reader.
7. Register two crates with manual weights and an optional purchase price. Verify the totals and distinct server IDs. Dispatch each crate separately.
8. Sign in as the assigned retailer. Confirm both shipments appear, receive one, check the other remains in transit, update stock and selling price and verify history. Sign in as another test retailer and verify it cannot receive those crates.
9. Check an existing legacy crate trace and an existing GPS Maps button without altering any card assignments. The new retailer catalogue is outside Stage 2.
