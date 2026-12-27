# SmartTrace poultry traceability

SmartTrace is the existing React + TypeScript + Vite application with an Express REST API, PostgreSQL schema, and Prisma migrations. The existing Farmer, Retailer, NFC, pricing, and customer trace screens are retained.

## Local setup

Prerequisites: Node.js, npm, and a running PostgreSQL database.

1. Install dependencies:

   ~~~powershell
   npm install
   ~~~

2. Create a local environment file and set private values:

   ~~~powershell
   Copy-Item .env.example .env
   ~~~

   Set DATABASE_URL to your PostgreSQL database. Replace JWT_SECRET and IOT_INGEST_TOKEN with separate random values of at least 32 characters. Set the ADMIN_* values to the administrator account you want to bootstrap. Do not commit .env.

3. Generate Prisma Client and apply the checked-in migration:

   ~~~powershell
   npm run db:generate
   npm run db:migrate
   ~~~

4. Create the administrator account:

   ~~~powershell
   npm run db:seed:admin
   ~~~

5. Start the API and frontend in separate terminals:

   ~~~powershell
   npm run dev:api
   npm run dev
   ~~~

   The frontend is at http://localhost:5173; the API health check is http://localhost:4000/api/health. Vite proxies /api to the API.

Farmer and Retailer accounts can be registered from the sign-in page. Registration requires a unique email and Login ID and a password of at least 12 characters. There are no hard-coded test accounts. The administrator credentials are exactly the values supplied for the one-time seed.

For production, set WEB_ORIGIN, DATABASE_URL, JWT_SECRET, IOT_INGEST_TOKEN, and PORT through the hosting environment. Secure is applied to the HttpOnly JWT cookie in production. Use HTTPS and distinct, randomly generated secrets. In production, serve the API under the frontend site (for example, reverse proxy /api) so the same-site session cookie is sent.

## Commands

- npm run dev - Vite development server.
- npm run dev:api - compile TypeScript API and start Express.
- npm run db:generate - generate Prisma Client.
- npm run db:migrate - create/apply local development migrations.
- npm run db:deploy - apply checked-in migrations in deployment.
- npm run db:seed:admin - create or update the configured administrator.
- npm run build - type-check frontend and API, then build the frontend.
- npm run build:server - emit the API JavaScript into ignored dist-server.

## Project layout

- src/ - existing responsive Farmer/Retailer dashboards, NFC and customer portal; API client at src/services/client.ts.
- server/ - Express app, REST routes, Prisma client, role/JWT middleware, error handling and admin seed.
- prisma/schema.prisma - PostgreSQL relational schema.
- prisma/migrations/ - initial PostgreSQL migration.
- docs/API.md - endpoint, authorization, and request documentation.

## Data and hardware status

The database is the source of truth for authenticated accounts, batches, crates, NFC assignments, shipments, stock, and prices. Browser local storage retains only a non-secret signed-in indicator; JWTs are stored in HttpOnly, same-site cookies. The customer trace endpoint is public and returns an allow-listed projection.

## Phase 1 workflow

The farmer creates a batch from a saved farm profile and dispatches the assigned shipment. The retailer opens Incoming batches, checks Shipment details and confirms physical receipt. Stock and selling price edits save when the input loses focus. Public links use /trace/<UID>. The API returns only the tagged crate's shipment, selling prices and latest 500 records per telemetry stream. Background requests use ?refresh=1 to avoid recording additional scans.

Set VITE_REFRESH_MS before starting Vite or building the frontend. The default is 15000 ms with a 3000 ms minimum. The admin activity summary includes device polls and telemetry within five minutes. Location history uses a 20-second heartbeat window. See [GPS setup and verification](docs/GPS.md). The charts use recorded data only. No physical NFC, GPS or sensor integration has been verified. A future PN532 adapter can pass ISO 14443A UID bytes to normalizeUid in server/nfc.ts before registering a tag. Provision per-device credentials before production.

Run npm run db:generate and npm run db:deploy against the intended database before starting the API. The migrations scope selling prices by crate and enable row-level security. The Express API requires a trusted Prisma connection with table owner or BYPASSRLS permissions. Direct browser database access is intentionally blocked. Ambiguous historical selling prices stay batch-only.

## Verification

Run npm run build and npm test. The database-writing test is opt-in. Use an isolated migrated PostgreSQL database and set SMARTTRACE_WRITE_TEST=1 for npm test. Each run persists one batch with two separately tagged crates, shipments, stock, price and scan records, and disables the three new test accounts. It never clears existing tables.
