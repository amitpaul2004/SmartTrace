// NodeMCU 1.0 (ESP-12E), ESP8266 Arduino core 3.x
// TinyGPSPlus, Adafruit DHT sensor library + Unified Sensor, ArduinoJson 7
#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <WiFiClientSecureBearSSL.h>
#include <SoftwareSerial.h>
#include <TinyGPS++.h>
#include <DHT.h>
#include <ArduinoJson.h>
#include <time.h>

#include "secrets.h"
#define SMARTTRACE_TLS 0
#if SMARTTRACE_TLS
const char* API = "https://your-host.example/api";
BearSSL::WiFiClientSecure client;
// Define ROOT_CA in secrets.h as a PEM string for the production host.
#else
const char* API = "http://192.168.0.112:4000/api";
WiFiClient client;
#endif
const char* DEVICE = "SMARTTRACE-CRATE-001";
const char* CRATE = "bf71ad2d-7db8-4710-b7bd-e39080ddcd86";

constexpr uint32_t AUTO_MS = 900000UL, POLL_MS = 5000UL;
SoftwareSerial serialGPS(D5, -1);
TinyGPSPlus gps;
DHT dht(D2, DHT22);
uint32_t lastAuto, lastPoll, lastWifi, started, lastAttempt, fixMillis;
String pending;
time_t fixTime = 0, afterRequest = 0;
double latitude, longitude;
bool automaticStarted = false;
bool connected = false, synced = false;
uint32_t lastReport, lastByte, lastClockLog;
bool receivedBytes = false;
constexpr uint32_t FIX_WAIT_MS = 40000UL;


void readGPS() {
  while (serialGPS.available()) {
    receivedBytes = true;
    lastByte = millis();
    if (!gps.encode(serialGPS.read())) continue;
    // Only accept a checksum-verified sentence updating date, time and location together (RMC).
    bool complete = gps.date.isUpdated() && gps.time.isUpdated() && gps.location.isUpdated();
    bool valid = gps.date.isValid() && gps.time.isValid() && gps.location.isValid();
    bool rmc = gps.date.isUpdated();
    int year = gps.date.year(), month = gps.date.month(), day = gps.date.day();
    int hour = gps.time.hour(), minute = gps.time.minute(), second = gps.time.second();
    double lat = gps.location.lat(), lon = gps.location.lng();
    bool noSatellites = gps.satellites.isUpdated() && gps.satellites.value() == 0;
    if (!complete || !valid) {
      if (rmc || noSatellites) fixTime = 0;
      continue;
    }
    fixTime = 0;
    if (!isfinite(lat) || !isfinite(lon) || fabs(lat)>90 || fabs(lon)>180 || (lat==0 && lon==0)) continue;
    if (year < 2020 || month < 1 || month > 12 || day < 1 || day > 31 ||
        hour > 23 || minute > 59 || second > 59) continue;
    tm utc = {};
    utc.tm_year=year-1900; utc.tm_mon=month-1; utc.tm_mday=day;
    utc.tm_hour=hour; utc.tm_min=minute; utc.tm_sec=second;
    time_t stamp=mktime(&utc), now=time(nullptr);
    if (stamp<=0 || stamp>now || now-stamp>2 || utc.tm_mday!=day || utc.tm_mon!=month-1) continue;
    fixTime=stamp; fixMillis=millis(); latitude=lat; longitude=lon;
  }
}

bool fresh() {
  time_t now=time(nullptr);
  return fixTime>0 && millis()-fixMillis<2500 && now>=fixTime && now-fixTime<=2;
}

bool post(const char* route, JsonDocument& body, String& response) {
  body["crateId"]=CRATE; body["deviceId"]=DEVICE;
  String payload;
  serializeJson(body,payload);
  HTTPClient http;
  if (!http.begin(client,String(API)+route)) {
    Serial.printf("[HTTP] Cannot initialize %s\n", route);
    return false;
  }
  http.setReuse(false);
  http.setTimeout(3500);
  http.addHeader("Content-Type","application/json");
  http.addHeader("x-device-token",TOKEN);
  int status=http.POST(payload);
  Serial.printf("[HTTP] POST %s -> %d\n", route, status);
  if (status < 0) Serial.println(HTTPClient::errorToString(status));
  if (status == 401) Serial.println("[Auth] Verify token and IOT_DEVICES assignment");
  if (status == 409) Serial.println("[GPS] Request expired, completed or mismatched");
  if (status == 429) Serial.println("[HTTP] Rate limited");
  bool polling = strcmp(route, "/iot/poll") == 0;
  if (polling && status == 200) response=http.getString();
  http.end();
  return status == (polling ? 200 : 201);
}

void pollDevice() {
  JsonDocument body, reply;
  uint32_t elapsed=millis()-lastAuto;
  body["nextInMs"]=automaticStarted && elapsed<AUTO_MS ? AUTO_MS-elapsed : 0;
  Serial.printf("[Poll] Checking device requests. Next auto in %lu ms\n", (unsigned long)body["nextInMs"].as<uint32_t>());
  if (pending.length() && millis()-started>=FIX_WAIT_MS) {
    Serial.println("[Manual] GPS unavailable after 40 s");
    body["unavailable"]=pending;
  }
  String result;
  if (!post("/iot/poll",body,result)) return;
  if (deserializeJson(reply,result) || !reply.as<JsonObject>().containsKey("requestId") ||
      !(reply["requestId"].isNull() || reply["requestId"].is<const char*>())) {
    Serial.println("[Poll] Invalid response");
    return;
  }
  String id=reply["requestId"] | "";
  if (id!=pending) {
    if (id.length() && id.length()!=36) { Serial.println("[Poll] Invalid request ID"); return; }
    Serial.println(id.length() ? "[Manual] Request received. Waiting for a newer GPS fix" : "[Manual] No longer pending");
    pending=id;
    started=millis(); afterRequest=time(nullptr);
    lastAttempt=started-POLL_MS;
    fixTime=0;
  }
}

void upload(bool manual) {
  JsonDocument body;
  if (!manual) {
    float temp=dht.readTemperature(), humidity=dht.readHumidity();
    if (!isfinite(temp) || !isfinite(humidity)) Serial.println("[DHT22] Missing reading. Check D2");
    if (isfinite(temp) && temp>=-40 && temp<=80) body["temperature"]=temp;
    if (isfinite(humidity) && humidity>=0 && humidity<=100) body["humidity"]=humidity;
  }
  readGPS();
  if (synced && fresh() && (!manual || fixTime>afterRequest)) {
    char iso[25];
    strftime(iso,sizeof(iso),"%Y-%m-%dT%H:%M:%SZ",gmtime(&fixTime));
    body["recordedAt"]=iso;
    body["latitude"]=latitude; body["longitude"]=longitude;
    if (manual) body["requestId"]=pending;
  } else if (manual || !body.size()) {
    Serial.println("[Upload] No valid data. Skipping");
    return;
  }
  Serial.printf("[%s] Uploading %s\n", manual ? "Manual" : "Auto",
                body["latitude"].isNull() ? "sensors only" : (manual ? "fresh GPS" : "telemetry with fresh GPS"));
  String result;
  if (post("/iot/readings",body,result)) {
    Serial.println(manual ? "[Manual] Fix accepted" : "[Auto] Telemetry accepted");
    if (manual) pending="";
  } else Serial.println("[Upload] Failed. No sample queued");
}

void setup() {
  Serial.begin(115200);
  serialGPS.begin(9600);
  dht.begin();
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  Serial.printf("\n[Startup] %s | %s\n", DEVICE, API);
#if !SMARTTRACE_TLS
  Serial.println("[Security] Plain HTTP: trusted test LAN only");
#endif
  Serial.println("[WiFi] Connecting...");
  WiFi.begin(SSID,PASSWORD);
  lastWifi=millis();
  configTime(0,0,"pool.ntp.org","time.google.com");
#if SMARTTRACE_TLS
  static BearSSL::X509List roots(ROOT_CA);
  client.setTrustAnchors(&roots);
#endif
  client.setTimeout(3500);
  lastPoll=millis()-POLL_MS;
}

void loop() {
  readGPS();
  yield();
  static bool wasFresh = false;
  bool valid = fresh();
  if (valid != wasFresh || millis()-lastReport >= 10000) {
    lastReport = millis();
    wasFresh = valid;
    if (valid) Serial.printf("[GPS] Fresh fix, age %lu ms since parsing\n", (unsigned long)(millis()-fixMillis));
    else if (!receivedBytes || millis()-lastByte > 3000) Serial.println("[GPS] No data. Check GPS TX -> D5, 9600 baud");
    else Serial.println("[GPS] Receiving data, waiting for a fresh valid UTC fix");
  }

  if (WiFi.status()!=WL_CONNECTED) {
    if (connected) Serial.println("[WiFi] Disconnected");
    connected=false;
    if (millis()-lastWifi>=15000) {
      lastWifi=millis();
      Serial.println("[WiFi] Reconnecting...");
      WiFi.reconnect();
    }
    return;
  }
  if (!connected) {
    connected=true;
    Serial.print("[WiFi] Connected, IP ");
    Serial.println(WiFi.localIP());
    lastPoll=millis()-POLL_MS;
    lastClockLog=millis()-10000;
  }
  if (time(nullptr)<1700000000) {
    synced=false;
    if (millis()-lastClockLog>=10000) {
      lastClockLog=millis();
      Serial.println("[Time] Waiting for NTP. Check DNS and UDP 123");
    }
#if SMARTTRACE_TLS
    return; // Certificate checks require a valid clock.
#endif
  } else if (!synced) {
    synced=true;
    if (pending.length()) afterRequest=time(nullptr);
    Serial.println("[Time] UTC clock ready");
  }

  // Poll even during local HTTP clock startup. Never send GPS without UTC.
  if (millis()-lastPoll>=POLL_MS) {
    lastPoll=millis();
    pollDevice();
    readGPS();
  }
  if (synced && pending.length() && millis()-started<FIX_WAIT_MS &&
      fresh() && fixTime>afterRequest && millis()-lastAttempt>=POLL_MS) {
    lastAttempt=millis();
    upload(true);
  }
  if (!automaticStarted || millis()-lastAuto>=AUTO_MS) {
    lastAuto=millis();
    automaticStarted=true;
    upload(false);
  }
}
