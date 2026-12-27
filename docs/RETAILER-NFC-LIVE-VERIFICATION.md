# SmartTrace live retailer NFC migration verification

December 27, 2026. All times below are IST. The configured pooled and migration URLs matched on project, account and database. The existing known crate matched its expected UUID and code. PostgreSQL reported 17.11. Only [20261227090000_retailer_nfc](../prisma/migrations/20261227090000_retailer_nfc/migration.sql) was pending. The SQL file SHA-256 at deployment was `0538bcac25e3914d28fb8dce50fe0e86d23d2b37124c87d31ee41368cc5eebea`.

## Recovery evidence

At 14:07 IST, PostgreSQL 17.12 pg_dump produced a consistent custom-format archive from an exported read-only snapshot. All 412 rows across 14 public tables were restored into a separate password-protected loopback instance and matched by primary key and original column digest. The live database still matched this backup after the API was stopped. No production restore was performed.

Verified archive on the Windows host

`%LOCALAPPDATA%\SmartTrace\Backups\pre-retailer-2026-12-27T08-37-09-947Z.dump.dpapi`

The decrypted dump is 55,156 bytes. Its SHA-256 is `9f9f5d2254ee841115ffd1078e71f397f10ee0f3759fbdd62f11338e54542b61`. Use this exact timestamped file. Earlier troubleshooting archives and stopped verification clusters remain under the same local folder. Treat the verification directories as sensitive database copies.

This is a logical backup of the complete SmartTrace public schema, including application accounts, data, constraints and Prisma history. It excludes ownership and grants, Supabase-managed schemas, storage objects and other platform settings. No provider snapshot or off-machine recovery was verified. Windows DPAPI CurrentUser requires the original Windows user profile and associated keys.

### Recovery procedure for a separate empty database

Use the original Windows account. Keep the decrypted archive in a restricted folder. The following Windows PowerShell snippet decrypts and verifies without accessing any database.

```powershell
Add-Type -AssemblyName System.Security
$folder = Join-Path $env:LOCALAPPDATA 'SmartTrace\Backups'
$archive = Join-Path $folder 'pre-retailer-2026-12-27T08-37-09-947Z.dump.dpapi'
$bytes = [Security.Cryptography.ProtectedData]::Unprotect(
  [IO.File]::ReadAllBytes($archive), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
$sha = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)).Replace('-', '')
if ($sha -ne '9f9f5d2254ee841115ffd1078e71f397f10ee0f3759fbdd62f11338e54542b61') { throw 'Archive verification failed' }
$dump = Join-Path $folder ("recovery-" + [guid]::NewGuid() + ".dump")
[IO.File]::WriteAllBytes($dump, $bytes)
```

Use pg_restore 17.12 or a compatible later version. The verification tools were extracted under `%TEMP%\smarttrace-pg-backup-tools\pgsql\bin`. Use a newly provisioned isolated PostgreSQL database with an empty public schema. Create a restore list with pg_restore --list. If public already exists, exclude only the SCHEMA entry for public, leaving its tables and all other dependent entries in place. Use --use-list, --no-owner, --no-privileges and --exit-on-error. Point the restore explicitly at that separate database. Check RLS, grants, counts and original data before any recovery cutover. Never restore over a populated live database. Newer telemetry and shipments would require reconciliation.

## Deployment and comparison

The SmartTrace API holding the Windows Prisma engine was stopped. No remaining API process, port listener on 4000/4001 or matching engine owner was found. A final read-only audit at 14:08:40 verified all five earlier migrations, the exact pending file and unchanged source rows. Prisma migrate deploy applied the single requested migration. A 14:09:34 read-only comparison before restarting the backend found no missing or changed historical rows. The only new row was the migration history entry.

| Table | Before | After |
|---|---:|---:|
| User | 8 | 8 |
| Farmer | 3 | 3 |
| Retailer | 4 | 4 |
| ChickenBatch | 9 | 9 |
| Crate | 10 | 10 |
| Shipment | 10 | 10 |
| NFCTag | 4 | 4 |
| ScanHistory | 18 | 18 |
| Stock | 3 | 3 |
| PriceHistory | 15 | 15 |
| SensorReading | 265 | 265 |
| GPSLocation | 57 | 57 |
| Tracking | 1 | 1 |
| CardEvent | absent | 0 |
| _prisma_migrations | 5 | 6 |

All six migrations are complete with matching checksums, allowing historical line endings. Prisma migrate status exited 0 with no pending changes. The four original NFC records remain assigned to crates, including two legacy UID formats. All four retailer profiles received distinct public tokens. No physical retailer card was assigned automatically. No normalized UID collisions, duplicate non-cancelled shipments, invalid retailer profile roles, unmatched stock rows or overallocated batches were found.

All 16 non-primary unique indexes were valid and ready. These include retailer public token, normalized UID, one active card per retailer, farmer submission key and one non-cancelled shipment per crate. The owner check, card event action check, and tag, registrar, retailer profile and event foreign keys were validated. RLS is enabled on all 15 public tables. Retailer, NFCTag and CardEvent have no public access policies.

## Service checks and exceptions

- Backup retries addressed the Tracking primary key, inherited Windows process handles, the default public schema and locale-dependent ordering. The verified run restored every original row with zero differences. All temporary database instances stopped.
- Prisma Client 6.19.1 regenerated normally after releasing the engine DLL. No DLL deletion was needed.
- All 17 automated tests passed with no skips or failures. Database write tests ran against isolated PostgreSQL. Production TypeScript and Vite builds passed. Vite warned about the 692.23 kB minified bundle.
- The backend was restarted on port 4000 and health returned HTTP 200 with status ok on repeat checks. Unauthenticated live GPS and device polling returned 401. An authenticated stale GPS payload returned 400. Positive automatic and manual GPS workflows ran against the isolated database. No synthetic live telemetry or real hardware testing was performed.
- No frontend, firmware or device configuration changes were made. Counts above precede normal backend traffic resuming.
