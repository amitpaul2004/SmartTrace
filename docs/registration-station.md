# SmartTrace registration station

## Implementation and limits

The farmer batch modal uses one 115200 baud Web Serial session for RC522 UIDs, HX711 kilograms and the single-byte T command. Use Scan Retailer NFC Card to enable automatic lookup. Digital selection ignores scans. Captures update only the chosen row. Manual edits and the existing gram-based total calculation remain available. The existing registration API stores each crate weight and the batch total without schema changes.

Enter the measured combined mass of the platform, empty container and any other permanent load each time the modal opens. Include an extra safety allowance if needed. Hardware capture is limited to 10 kg minus that entry. The ESP32 reports net readings only. Taring cannot restore physical capacity, and software cannot prevent mechanical overload or verify the allowance. Manual entries can represent weights measured elsewhere.

Three positive samples must span at least 1.5 seconds, differ by at most 0.005 kg and all fit the net limit. Gaps above 2.5 seconds reset stability. Capture takes the latest sample. Times reflect browser receipt. These thresholds are provisional. A stable display does not establish measurement accuracy. Calibration factor 258210.0 is preliminary and remains in firmware.

## Physical acceptance checklist

1. Use a test environment and a registered test retailer card. Keep the verified wiring and firmware. Close Serial Monitor and other port users. Open the farmer batch modal in desktop Chrome or Edge on HTTPS or localhost.
2. Choose Scan Retailer NFC Card, connect the registration station and select the ESP32 once. Check for roughly one reading per second. Scan the card and verify the correct retailer while readings continue. Switch to digital selection and confirm scans do not replace it.
3. Enter the measured allowance. Place the empty container on the platform, press Tare / Zero and wait for confirmation and a near-zero display. Check that zero cannot be captured. Retry a reported failure with an empty container. After an eight-second timeout or write error, reconnect and tare again.
4. Apply known reference masses at several safe loads. Record displayed values, repeatability and return to zero. Compare against your required tolerance before operational use. Move the load gently and confirm unstable readings block capture. Test over-capacity rejection by temporarily increasing the allowance to lower the software limit while using a light reference mass. Never overload the cell. Restore the correct allowance.
5. Capture a stable mass into crate 1. Change the load, wait for stability and capture crate 2. Confirm crate 1 stays fixed. Edit a weight manually, add and remove another row and check the total.
6. Unplug USB. Verify capture and tare disable, saved row values remain and manual editing works. Reconnect, reselect the retailer if necessary, tare and wait for new stable readings. If telemetry stops with USB connected, expect stale status after 2.5 seconds.
7. Submit a test batch, dispatch and receive each shipment. Match crate codes and weights in inventory and the public retailer catalogue. Check the existing smartphone sticker link, customer reader and GPS, manual GPS request, Maps and temperature/humidity displays with the normal equipment.

## Verification

The production client and server built successfully with a Vite chunk-size warning. All 22 automated tests passed, including simulated serial traffic and isolated PostgreSQL lifecycle tests. Stage 2 and 3 Chrome checks passed with simulated Web Serial, including two separate captures, manual changes and mobile layouts. Existing migrations ran only on temporary local test databases. No physical hardware or phone tests were performed.
