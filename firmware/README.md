# SmartTrace NodeMCU local test

1. Open [SmartTrace.ino](SmartTrace/SmartTrace.ino) in Arduino IDE. Select NodeMCU 1.0 (ESP-12E Module) with the ESP8266 Arduino core 3.x. Install TinyGPSPlus, Adafruit DHT sensor library, Adafruit Unified Sensor and ArduinoJson 7. Use the core's SoftwareSerial library.
2. Check the private `SmartTrace/secrets.h` in this workspace. It contains the Wi-Fi settings moved from the sketch and a newly generated random token. Do not share or commit this file. On a fresh checkout copy [secrets.h.example](SmartTrace/secrets.h.example) to secrets.h and supply your own credentials. Use a unique random token of at least 32 characters.
3. Copy the commented IOT_DEVICES line from the private header into the backend's root `.env`, removing the leading comment markers. If assignments already exist, merge the entry into that JSON array, keeping each device, crate and token unique. For a fresh setup use this format with your own token

   `IOT_DEVICES='[{"crateId":"bf71ad2d-7db8-4710-b7bd-e39080ddcd86","deviceId":"SMARTTRACE-CRATE-001","token":"<same private token as TOKEN>"}]'`

   Keep the existing IOT_INGEST_TOKEN server variable. It cannot authorize polling. Restart the backend with `npm.cmd run dev:api` on the PC at 192.168.0.112. Assigned devices must use the matching private token for uploads too. Stop the old firmware before switching credentials.
4. Connect DHT22 data to D2 (GPIO4), GPS TX to D5 (GPIO14), and common ground. Use 3.3 V logic, suitable module power, and a pull-up on DHT data if needed. GPS RX is unused. Connect the board to a trusted 2.4 GHz LAN. Allow inbound TCP 4000 on the PC for the private network only. Disable client isolation if present. Allow DNS and outbound NTP (UDP 123).
5. Flash and open Serial Monitor at 115200 baud. Running the device sends real telemetry and updates heartbeats on the configured backend. Point API at a disposable backend first if you need a write-free production test.

## Expected behavior

- A successful poll logs HTTP 200 every five seconds under normal network conditions. Polls send the device identity and countdown only, plus an unavailable request ID if needed. Readings return 201. A negative code indicates a transport failure. Check the LAN address and firewall. For 401 check the assignment, for 400 check the clock and payload, and for 409 check request expiry or duplicate completion.
- The first automatic sample is attempted on connection, then every 900,000 ms. Missing GPS allows valid sensor-only uploads. Missing DHT values are omitted. If nothing is valid the sample is skipped. Automatic failures are never replayed. Rebooting restarts the schedule.
- Test outdoors. Look for UTC clock ready and fresh GPS messages. GPS runs at 9600 baud. Only checksum-valid RMC fixes with coordinates and UTC together are considered. A fix must be at most two UTC seconds old and less than 2.5 seconds old since parsing. Without NTP, LAN polling and sensor-only uploads continue.
- Click Fetch live location. The device discards its previous fix and waits for a GPS second later than request receipt. Manual fixes upload separately without resetting the automatic timer. Failed manual submissions can retry with fresh data every five seconds. The device reports unavailable after 40 seconds. The server expires requests after 60 seconds and marks a device offline after 20 seconds without a heartbeat.
- Scheduling uses unsigned millis subtraction across rollover. HTTP and TLS operations are synchronous and can delay polling or interrupt serial reception. The 3500 ms stream timeout is not a hard bound on the whole connection. Check actual intervals in timestamped Serial Monitor logs.

## HTTPS deployment

HTTP exposes the token and coordinates on the LAN. Rotate the test token before production. Set SMARTTRACE_TLS to 1, replace the HTTPS API base with the real hostname ending in /api, and add the issuing root certificate to the private header using the declaration below. TLS waits for time sync and validates the certificate. There is no insecure fallback.

```cpp
static const char ROOT_CA[] PROGMEM = R"PEM(-----BEGIN CERTIFICATE-----
<real root CA certificate body>
-----END CERTIFICATE-----
)PEM";
```

