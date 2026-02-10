#include <WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>
#include <ArduinoJson.h>

// --- Configuration (change per node) ---
#define NODE_ID       "node_1"
#define WIFI_SSID     "YOUR_WIFI_SSID"
#define WIFI_PASS     "YOUR_WIFI_PASSWORD"
#define MQTT_SERVER   "192.168.1.100"  // Raspberry Pi IP
#define MQTT_PORT     1883

// --- Pins ---
#define DHT_PIN       4
#define SOIL_PIN      34

// --- Intervals ---
#define READ_INTERVAL_MS 30000

DHT dht(DHT_PIN, DHT22);
WiFiClient espClient;
PubSubClient mqtt(espClient);
unsigned long lastRead = 0;

// Soil moisture calibration: measure these for YOUR sensor
#define SOIL_DRY   3200   // ADC value in dry air
#define SOIL_WET   1400   // ADC value submerged in water

int soilPercent(int raw) {
    int pct = map(raw, SOIL_DRY, SOIL_WET, 0, 100);
    return constrain(pct, 0, 100);
}

void connectWiFi() {
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    while (WiFi.status() != WL_CONNECTED) { delay(500); }
}

void connectMQTT() {
    while (!mqtt.connected()) {
        String clientId = String("gh-") + NODE_ID;
        if (!mqtt.connect(clientId.c_str())) { delay(2000); }
    }
}

void setup() {
    Serial.begin(115200);
    dht.begin();
    analogSetAttenuation(ADC_11db); // Full 0-3.3V range
    connectWiFi();
    mqtt.setServer(MQTT_SERVER, MQTT_PORT);
}

void loop() {
    if (!mqtt.connected()) connectMQTT();
    mqtt.loop();

    if (millis() - lastRead >= READ_INTERVAL_MS) {
        lastRead = millis();
        float temp = dht.readTemperature();
        float hum  = dht.readHumidity();
        int soilRaw = analogRead(SOIL_PIN);
        int soil = soilPercent(soilRaw);

        if (isnan(temp) || isnan(hum)) {
            Serial.println("DHT read failed, skipping");
            return;
        }

        JsonDocument doc;
        doc["node"]        = NODE_ID;
        doc["temp_c"]      = round(temp * 10.0) / 10.0;
        doc["humidity_pct"] = round(hum * 10.0) / 10.0;
        doc["soil_pct"]    = soil;
        doc["soil_raw"]    = soilRaw;
        doc["uptime_s"]    = millis() / 1000;

        char buf[256];
        serializeJson(doc, buf);

        String topic = String("greenhouse/") + NODE_ID + "/data";
        mqtt.publish(topic.c_str(), buf);
        Serial.println(buf);
    }
}