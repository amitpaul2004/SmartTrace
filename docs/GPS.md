# SmartTrace GPS upgrade

## Rollout

1. Stop local API processes holding the Prisma engine before regenerating. Run `npm run db:generate`, `npm run build:server` and `npm run build`. Apply `npm run db:deploy` against the intended database before starting the updated API. The migration in `prisma/migrations/20261227080000_live_tracking` creates one heartbeat and current request row per crate with RLS enabled. It adds a manual flag and a nullable unique request UUID to GPSLocation. Existing locations default to automatic because historical data has no source field. No historical rows are removed.
2. Keep the existing server secrets. Supply IOT_DEVICES as a private JSON array in the API environment. Each crate UUID, device ID and token must be unique. Generate an independent random secret of at least 32 characters per device. Restart the API after changes. Example shape with placeholders only

   `[{"crateId":"<database UUID>","deviceId":"SMARTTRACE-CRATE-001","token":"<unique random device secret>"}]`

   Use the database UUID for the device and the human-readable crate code for dashboard calls. The existing shared token works for ordinary ingestion only on unassigned crates with unassigned device IDs. It cannot poll or fulfill requests. Coordinate firmware cutover with the API upgrade. Old clients omitting GPS fix time will be rejected.
3. Open [SmartTrace.ino](../firmware/SmartTrace/SmartTrace.ino) in Arduino IDE. Select NodeMCU 1.0 ESP-12E with ESP8266 core 3.x. Install TinyGPSPlus, Adafruit DHT sensor library, Adafruit Unified Sensor and ArduinoJson 7. Follow the [firmware configuration guide](../firmware/README.md) for private credentials, local HTTP and production HTTPS. Allow NTP and DNS. Connect DHT22 data to D2 with a pull-up to 3.3 V if needed, GPS TX to D5 at 9600 baud, common ground and appropriate module power. Use 3.3 V logic. Open Serial Monitor at 115200.
4. Flash the device. The old ten-second firmware was absent from this repository. The new sketch attempts an automatic upload after network setup (HTTPS also requires clock sync), then every 900,000 ms. Dashboard refresh and device polling are independent. A missing fix permits sensor-only telemetry, timestamped by the server. Failed automatic samples are never queued for replay. The next scheduled time is estimated from the device countdown and may drift with network latency. Timing uses unsigned millis differences. HTTP and HTTPS calls are synchronous and can delay a poll on a slow connection.

## API contract

All paths below start with /api. Send JSON over HTTPS. Dashboard endpoints require an authenticated session for an administrator, owning farmer or assigned retailer. Existing dashboard role navigation remains in place.

| Method and path | Purpose and response |
| --- | --- |
| POST /crates/:code/live | Empty body. Returns 202 with requestId. Offline returns 503. Missing session returns 401 and inaccessible crate returns 404. A conditional database update allows one request per crate per minute across workers. The API also limits each user to 12 attempts per minute per process. Excess requests return 429. |
| GET /crates/:code/live | Returns connected, nextAuto, requestId, state and locations, newest first up to 100 rows. State may be absent before first contact, then idle, pending, success, unavailable or timeout. No contact within 20 seconds means offline. Requests expire after 60 seconds. |
| POST /iot/poll | Send X-Device-Token and JSON fields crateId, deviceId and nextInMs from 0 to 900000. Repeat every five seconds. Returns requestId or null. Include unavailable with the request UUID after 40 seconds without a fix. A poll updates heartbeat only and creates no telemetry. Limit of 240 polls per minute per IP per process. |
| POST /iot/readings | Use the same device header and identifiers. Send temperature in Celsius, humidity in percent and/or latitude and longitude with recordedAt in UTC ISO 8601. Include requestId only for a manual response. Returns 201 with data.sensor and data.gps. Invalid measurements return 400, wrong credentials 401 and invalid or replayed request IDs 409. |

The firmware checks a checksum-valid RMC fix against synchronized UTC, accepts a fix at most two seconds old and requires a later fix than receipt of a manual command. The server checks coordinate pairs, ranges, the zero pair, a 15-second transport window and at most two seconds of clock lead. It requires the manual fix to follow request creation and atomically completes the request with the GPS insert. The UI checks the returned UUID before reporting success. A trusted device remains responsible for truthful measurements.

## Verification and data protection

The production client and server built successfully. Vite warned about the existing large client bundle. All 12 automated tests passed with SMARTTRACE_WRITE_TEST=1 against an isolated PostgreSQL instance after applying all migrations. The workflow exercises automatic sensor and GPS storage, invalid and stale coordinates, anonymous and unrelated users, device mismatch, concurrent requests, offline heartbeat, unavailable GPS, timeout, replay, manual completion and public trace projection. Use a disposable database for write tests because they retain QA records.

Chrome tested the production bundle with simulated API responses. Monitoring refreshed after a manual request. Both monitoring and public trace opened new tabs with the original seven-decimal coordinates. At 390 pixels neither page exceeded viewport width. External Maps content was intercepted.

Hardware acceptance remains open. Compile and flash, observe at least two automatic cycles with five-second polls, compare timestamps to GPS UTC, request a fix outdoors, disconnect GPS to verify sensor-only uploads and unavailable status, then disable Wi-Fi to verify offline detection and reconnection. Verify the configured certificate chain and timing on the actual network.

A read-only preview for CRT-827123AFBD9B found 91 GPS rows on 27 December 2026 from 10:25:04.203 to 12:43:38.029 IST, plus 208 independent sensor readings. No test marker exists. No deletion is part of the migration. Confirm the exact subset before removal and recheck the preview for changes.
