#include <WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>
#include <ArduinoJson.h>
#include <ArduinoOTA.h>
#include <esp_task_wdt.h>

#include "secrets.h"

// --- Node Configuration (change per node) ---
#define NODE_ID       "node_1"

// --- Pins ---
#define DHT_PIN       4
#define SOIL_PIN      34

// --- Intervals & Limits ---
#define READ_INTERVAL_MS      30000
#define WIFI_TIMEOUT_MS       10000
#define MQTT_RETRY_INTERVAL   5000
#define WATCHDOG_TIMEOUT_S    30
#define MAX_DHT_FAILURES      10
#define MAX_WIFI_FAILURES     5
#define MAX_MQTT_FAILURES     10

// --- Soil Calibration ---
#define SOIL_DRY   3200
#define SOIL_WET   1400

// --- Debug logging ---
#ifndef NDEBUG
  #define LOG(msg) Serial.println(msg)
  #define LOGF(...) Serial.printf(__VA_ARGS__)
#else
  #define LOG(msg)
  #define LOGF(...)
#endif

DHT dht(DHT_PIN, DHT22);
WiFiClient espClient;
PubSubClient mqtt(espClient);

unsigned long lastRead = 0;
unsigned long lastMqttAttempt = 0;
unsigned long bootTime = 0;
int dhtFailCount = 0;
int wifiFailCount = 0;
int mqttFailCount = 0;

int soilPercent(int raw) {
    const int pct = map(raw, SOIL_DRY, SOIL_WET, 0, 100);
    return constrain(pct, 0, 100);
}

bool connectWiFi() {
    if (WiFi.status() == WL_CONNECTED) return true;

    LOG("[WiFi] Connecting...");
    WiFi.begin(WIFI_SSID, WIFI_PASS);

    const unsigned long start = millis();
    while (WiFi.status() != WL_CONNECTED) {
        if (millis() - start > WIFI_TIMEOUT_MS) {
            LOG("[WiFi] Connection timed out");
            WiFi.disconnect();
            return false;
        }
        delay(250);
        esp_task_wdt_reset();
    }

    LOGF("[WiFi] Connected, IP: %s\n", WiFi.localIP().toString().c_str());
    wifiFailCount = 0;
    return true;
}

bool connectMQTT() {
    if (mqtt.connected()) return true;
    if (millis() - lastMqttAttempt < MQTT_RETRY_INTERVAL) return false;

    lastMqttAttempt = millis();
    const String clientId = String("gh-") + NODE_ID;
    LOG("[MQTT] Connecting...");

    if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS)) {
        LOG("[MQTT] Connected");
        mqttFailCount = 0;
        return true;
    }

    mqttFailCount++;
    LOGF("[MQTT] Failed (attempt %d/%d)\n", mqttFailCount, MAX_MQTT_FAILURES);
    return false;
}

void publishReading() {
    const float temp = dht.readTemperature();
    const float hum  = dht.readHumidity();
    const int soilRaw = analogRead(SOIL_PIN);
    const int soil = soilPercent(soilRaw);
    const bool dhtOk = !isnan(temp) && !isnan(hum);

    if (!dhtOk) {
        dhtFailCount++;
        LOGF("[DHT] Read failed (%d/%d consecutive)\n", dhtFailCount, MAX_DHT_FAILURES);
        if (dhtFailCount >= MAX_DHT_FAILURES) {
            LOG("[DHT] Too many failures, rebooting");
            ESP.restart();
        }
    } else {
        dhtFailCount = 0;
    }

    // Publish soil data even if DHT fails
    JsonDocument doc;
    doc["node"]     = NODE_ID;
    doc["soil_pct"] = soil;
    doc["soil_raw"] = soilRaw;

    if (dhtOk) {
        doc["temp_c"]      = round(temp * 10.0) / 10.0;
        doc["humidity_pct"] = round(hum * 10.0) / 10.0;
    }

    // Use 64-bit uptime to avoid 49-day overflow
    const unsigned long uptimeMs = millis() - bootTime;
    doc["uptime_s"] = static_cast<unsigned long>(uptimeMs / 1000UL);

    char buf[512];
    const size_t written = serializeJson(doc, buf, sizeof(buf));
    if (written >= sizeof(buf) - 1) {
        LOG("[JSON] Payload truncated, skipping publish");
        return;
    }

    const String topic = String("greenhouse/") + NODE_ID + "/data";
    if (mqtt.publish(topic.c_str(), buf)) {
        LOG(buf);
    } else {
        LOG("[MQTT] Publish failed");
    }
}

void setup() {
#ifndef NDEBUG
    Serial.begin(115200);
#endif

    bootTime = millis();

    // Hardware watchdog: reboot if loop stalls for WATCHDOG_TIMEOUT_S
    esp_task_wdt_init(WATCHDOG_TIMEOUT_S, true);
    esp_task_wdt_add(NULL);

    dht.begin();
    analogSetPinAttenuation(SOIL_PIN, ADC_11db);

    connectWiFi();

    mqtt.setServer(MQTT_SERVER, MQTT_PORT);
    mqtt.setBufferSize(512);

    // OTA updates
    ArduinoOTA.setHostname(NODE_ID);
    ArduinoOTA.setPassword(OTA_PASSWORD);
    ArduinoOTA.begin();

    LOG("[Boot] Setup complete");
}

void loop() {
    esp_task_wdt_reset();

    // WiFi recovery
    if (WiFi.status() != WL_CONNECTED) {
        if (!connectWiFi()) {
            wifiFailCount++;
            if (wifiFailCount >= MAX_WIFI_FAILURES) {
                LOG("[WiFi] Too many failures, rebooting");
                ESP.restart();
            }
            return;
        }
    }

    // MQTT recovery (non-blocking)
    if (!mqtt.connected()) {
        if (!connectMQTT()) {
            if (mqttFailCount >= MAX_MQTT_FAILURES) {
                LOG("[MQTT] Too many failures, rebooting");
                ESP.restart();
            }
            return;
        }
    }

    mqtt.loop();
    ArduinoOTA.handle();

    if (millis() - lastRead >= READ_INTERVAL_MS) {
        lastRead = millis();
        publishReading();
    }
}
