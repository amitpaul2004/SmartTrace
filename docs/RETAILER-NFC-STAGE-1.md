# Retailer NFC stage 1

Live migration completed December 27, 2026. See the [deployment and recovery report](RETAILER-NFC-LIVE-VERIFICATION.md). The following stage 1 audit and rollout notes describe the earlier pre-deployment state.

## Live audit

The configured Supabase connection was checked at 08:14:07 UTC (13:44:07 IST) in a repeatable-read transaction with transaction_read_only confirmed on. Counts reflect that snapshot, and telemetry may continue to arrive.

| Table | Rows | Table | Rows |
|---|---:|---|---:|
| User | 8 | Farmer | 3 |
| Retailer | 4 | ChickenBatch | 9 |
| Crate | 10 | Shipment | 10 |
| NFCTag | 4 | ScanHistory | 16 |
| Stock | 3 | PriceHistory | 15 |
| SensorReading | 263 | GPSLocation | 55 |
| Tracking | 1 | _prisma_migrations | 5 |

All five migrations completed without rollback. The crate price and API-only migration checksums matched after reproducing the original LF body with CRLF final newline. The other three matched using normal LF/CRLF checks. No migration files or history entries were rewritten. RLS was enabled on all 14 listed tables.

Four tags were assigned to crates. Two IDs used nonstandard formats. No collisions after normalizing case, spaces, hyphens and colons. No duplicate non-cancelled shipments per crate, retailer profiles with incorrect account roles, stock without a matching delivered shipment, or batches exceeding allocation totals were found.

The connected project reported healthy. The connector does not expose a backup listing, no management token was available for the backup API, and no recoverable workspace dump was verified. Backup status remains unknown. Confirm an available restore point or a tested backup before rollout.

## Migration preview

[20261227090000_retailer_nfc](../prisma/migrations/20261227090000_retailer_nfc/migration.sql) runs in one transaction with a five-second lock timeout. It adds a UUID publicToken with a unique index and per-profile random default on Retailer. Card changes leave this value intact. NFCTag gains a CRATE/RETAILER enum with CRATE as the default, a retailer account link to Retailer.userId, an administrator reference and ownership checks. No historical card is converted into a retailer card.

The existing unique UID remains. An expression index reserves physical UIDs across legacy separator variants, including inactive cards. A partial unique index allows at most one ASSIGNED card per retailer. The CardEvent table records lifecycle changes and has RLS enabled. Administrator roles are validated in Express. ChickenBatch gains two internal fields for duplicate prevention. A partial unique shipment index allows only one non-cancelled shipment per crate, including delivered shipments. These PostgreSQL-specific indexes and checks live in the SQL migration. Keep them when creating future migrations.

The migration adds no shipment or telemetry data. No drop, reset, delete or historical reassignment is performed. The token default and index creation can acquire locks. Recheck the live audit immediately before deployment.

## API contract

Use the existing session cookie or bearer token with the /api prefix. Authenticated requests now recheck the current active account, role and login ID. A card identifies a retailer only. Successful JSON responses use the data envelope.

| Endpoint | Access and behavior |
|---|---|
| GET /admin/retailers | Admin directory including inactive accounts, business, location, profile token and active card |
| GET /admin/retailer-cards | Admin card history including inactive cards, registering administrator and events |
| POST /admin/retailer-cards | Admin submits retailerId (User.id) and uid. Creates an assigned card and registration event, returns 201 |
| PATCH /admin/retailer-cards/:id/deactivate | Admin disables an assigned card by tag UUID, returns 200 |
| PATCH /admin/retailer-cards/:id/activate | Admin enables an inactive card if the retailer is active and has no active card, returns 200 |
| POST /admin/retailer-cards/:id/replace | Admin supplies a new uid for an active card. Deactivation, new registration and both events commit together, returns 201 |
| POST /retailers/resolve-nfc | Farmer supplies uid. Returns account id, loginId, name and nested retailer.businessName and retailer.location. Limit 60 scans per farmer per minute per process |
| GET /retailer/card | Retailer receives own publicToken and card or null |
| GET /retailers | Existing farmer digital selection |
| POST /batches | Farmer submits retailerLoginId and batch details in either format below |

Submit physical UIDs as 8, 14 or 20 contiguous hexadecimal characters. Leading zeros are preserved and case normalized. Invalid input returns 400, missing or inactive account 401, forbidden role 403, unknown or disabled lookup 404, conflicts 409 and throttled scans 429. Legacy /nfc operations and /public/trace/:uid remain scoped to CRATE records. Public retailer catalogues are a later stage.

### Batch example

```json
{
  "origin": "Farm district",
  "quantity": 30,
  "totalWeightKg": 60.5,
  "retailerLoginId": "<selected login ID>",
  "destination": "Shop location",
  "crates": [
    {"quantity": 10, "weightKg": 20.25},
    {"quantity": 20, "weightKg": 40.25}
  ]
}
```

Use a new Idempotency-Key header per intended submission and reuse it on retries. A reused key for the same farmer returns 409. Unkeyed clients receive a 30-second identical-payload guard. Explicit distinct keys allow intentional identical orders. Generated codes are unique and all crates get independent READY shipments. Dispatch remains a separate action.

Omitting crates preserves the legacy crateCode, crateQuantity, crateWeightKg and optional nfcUid fields. Combining those fields with crates returns 400. A nonempty array has no fixed count cap. Existing HTTP request size (128 KB), database limits and transaction timeouts still apply. Weights use at most three decimals. Aggregate totals may be lower to support adding more crates later. Standalone additions lock the batch and check remaining capacity. All batch, price, crate, shipment and optional legacy tag writes share one transaction.

## Verification and rollout

A populated loopback PostgreSQL instance was migrated from five migrations to six. The before/after checksum over preexisting columns of the 13 application tables matched. Prisma migration status was current and schema diff was empty. Windows locked the standard generated engine DLL. A separate Prisma 6.19.1 client generation succeeded using a temporary output directory. Stop processes holding the DLL before regenerating the deployment client.

The opt-in database workflow and unit tests passed 17/17 using isolated PostgreSQL. Cases cover authorization, disabled sessions, malformed, unknown and duplicate cards, leading zeros, concurrent registration, replacement rollback, token stability, database ownership checks, concurrent batch retries, decimal totals, duplicate shipments, failed batch rollback, legacy links, inventory, selling prices, GPS, RFID and Maps. Production build passed with the Vite bundle-size warning. Physical readers were not exercised.

After explicit approval and backup confirmation, repeat the audit, confirm only this migration is pending, and apply it using the configured Prisma migration connection. Verify existing column values and counts allowing for new telemetry, four legacy assignments, distinct profile tokens, RLS and indexes. Generate and deploy the matching API build. If application rollback is necessary, restrict new card writes and retain the additive schema. An older API lacks retailer-tag filtering, so keep legacy NFC mutation endpoints restricted during rollback.

Next stage covers the administrator and farmer reader interfaces, retailer dashboard, multi-crate form, public catalogue and smartphone provisioning. No ESP8266, frontend, Maps or GPS code changes were made in this stage.
