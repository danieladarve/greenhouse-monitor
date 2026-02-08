# Greenhouse Monitor

## Overview
An ESP32-based sensor network that tracks temperature, humidity, and soil moisture at multiple points across a greenhouse. Each sensor node publishes readings over MQTT to a Raspberry Pi hub that stores the data in SQLite and serves a real-time Node.js dashboard. The system alerts via Telegram when conditions fall outside safe ranges, helping growers catch problems before crops are damaged.

## Tech Stack
- **ESP32 (DevKit V1)** - Microcontroller for each sensor node; handles WiFi and MQTT publishing
- **DHT22** - Digital temperature and humidity sensor (one per node)
- **Capacitive Soil Moisture Sensor v1.2** - Analog soil moisture reading (one per node)
- **Raspberry Pi 4 (2GB+)** - Runs Mosquitto MQTT broker, Node.js backend, and SQLite database
- **Mosquitto** - Lightweight MQTT broker for message transport
- **Node.js 20 + Express** - Backend API and dashboard server
- **SQLite via better-sqlite3** - Time-series storage for sensor readings
- **Socket.IO** - Real-time push from backend to dashboard
- **Chart.js** - Client-side charting for historical data
- **Telegram Bot API** - Push notifications for threshold alerts
- **PlatformIO** - Firmware build and flash toolchain for ESP32

## Hardware Required
| Component | Qty | Approx Cost |
|-----------|-----|-------------|
| ESP32 DevKit V1 | 3 | $6 each |
| DHT22 sensor | 3 | $4 each |
| Capacitive Soil Moisture Sensor v1.2 | 3 | $3 each |
| 10k ohm resistor (pull-up for DHT22) | 3 | $0.10 each |
| Breadboard + jumper wires | 1 kit | $8 |
| Micro-USB cables (for ESP32 power) | 3 | $3 each |
| USB power adapters (5V 1A) | 3 | $5 each |
| Raspberry Pi 4 (2GB+) with SD card and power supply | 1 | $55 |
| **Total** | | **~$110** |

## Architecture

```
┌─────────────┐   ┌─────────────┐   ┌─────────────┐
│  ESP32 #1   │   │  ESP32 #2   │   │  ESP32 #3   │
│  DHT22      │   │  DHT22      │   │  DHT22      │
│  Soil Moist │   │  Soil Moist │   │  Soil Moist │
└──────┬──────┘   └──────┬──────┘   └──────┬──────┘
       │ WiFi            │ WiFi            │ WiFi
       │                 │                 │
       ▼                 ▼                 ▼
┌─────────────────────────────────────────────────┐
│              Raspberry Pi 4                     │
│  ┌──────────┐  ┌──────────┐  ┌───────────────┐  │
│  │Mosquitto │→ │ Node.js  │→ │   SQLite DB   │  │
│  │  MQTT    │  │ Backend  │  │ (readings.db) │  │
│  └──────────┘  └────┬─────┘  └───────────────┘  │
│                     │ Socket.IO                 │
│                ┌────▼─────┐                     │
│                │Dashboard │                     │
│                │ (port    │                     │
│                │  3000)   │                     │
│                └──────────┘                     │
└─────────────────────────────────────────────────┘
                      │
                      ▼
              Telegram Bot API
              (threshold alerts)
```

Data flow: ESP32 nodes read sensors every 30 seconds, publish JSON to `greenhouse/{node_id}/data` MQTT topic. The Node.js backend subscribes, stores each reading in SQLite, evaluates thresholds, and pushes live data to connected dashboards via Socket.IO.

## Step-by-step Build Instructions

### 1. Hardware Setup

**DHT22 Wiring (each ESP32 node):**

| DHT22 Pin | ESP32 Pin | Notes |
|-----------|-----------|-------|
| VCC (pin 1) | 3.3V | |
| DATA (pin 2) | GPIO 4 | 10k pull-up resistor between DATA and VCC |
| NC (pin 3) | - | Not connected |
| GND (pin 4) | GND | |

**Capacitive Soil Moisture Sensor (each ESP32 node):**

| Sensor Pin | ESP32 Pin | Notes |
|------------|-----------|-------|
| VCC | 3.3V | Do NOT use 5V; it damages the ESP32 ADC |
| GND | GND | |
| AOUT | GPIO 34 | ADC1 channel 6, input-only pin (safe for analog read) |

**Important notes:**
- GPIO 34 is input-only on ESP32, which is correct for analog reads.
- Use ADC1 pins only (GPIO 32-39). ADC2 pins conflict with WiFi.
- Power each ESP32 via micro-USB from a 5V adapter; the onboard regulator provides 3.3V to sensors.
- Keep sensor wires under 1 metre to avoid noise on the analog signal. Use shielded cable for longer runs.

**Raspberry Pi setup:**
- Flash Raspberry Pi OS Lite (64-bit) to an SD card using Raspberry Pi Imager.
- Enable SSH during imaging (Settings > Enable SSH).
- Connect the Pi to the same WiFi network as the ESP32 nodes, or use Ethernet.

### 2. Firmware / Microcontroller Code

**Toolchain: PlatformIO CLI**

```bash
# Install PlatformIO
pip install platformio

# Create project
mkdir greenhouse-node && cd greenhouse-node
pio init --board esp32dev --project-option "framework=arduino"
```

**platformio.ini:**
```ini
[env:esp32dev]
platform = espressif32
board = esp32dev
framework = arduino
monitor_speed = 115200
lib_deps =
    adafruit/DHT sensor library@^1.4.6
    adafruit/Adafruit Unified Sensor@^1.1.14
    knolleary/PubSubClient@^2.8
    bblanchon/ArduinoJson@^7.0.0
```

**src/main.cpp core logic:**

```cpp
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
```

**Flash each node:**
```bash
# Connect ESP32 via USB, then:
pio run --target upload
pio device monitor  # verify serial output
```

Change `NODE_ID` to `node_2`, `node_3` etc. for each additional board before flashing.

### 3. Backend / Data Pipeline

**On the Raspberry Pi:**

```bash
# Install Mosquitto MQTT broker
sudo apt update && sudo apt install -y mosquitto mosquitto-clients
sudo systemctl enable mosquitto

# Verify broker is running
mosquitto_sub -t "greenhouse/#" -v  # should see ESP32 messages
```

**Node.js backend project:**

```bash
mkdir ~/greenhouse-backend && cd ~/greenhouse-backend
npm init -y
npm install express better-sqlite3 mqtt socket.io node-telegram-bot-api dotenv
```

**Directory structure:**
```
greenhouse-backend/
├── .env
├── server.js
├── db.js
├── mqtt-handler.js
├── alerts.js
├── public/
│   ├── index.html
│   ├── style.css
│   └── dashboard.js
```

**.env:**
```
MQTT_BROKER=mqtt://localhost:1883
TELEGRAM_BOT_TOKEN=your_bot_token_here
TELEGRAM_CHAT_ID=your_chat_id_here
PORT=3000
TEMP_MIN=15
TEMP_MAX=35
HUMIDITY_MIN=40
HUMIDITY_MAX=90
SOIL_MIN=20
```

**db.js** - Database initialization and queries:
```javascript
const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'readings.db'));

db.exec(`
    CREATE TABLE IF NOT EXISTS readings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        node TEXT NOT NULL,
        temp_c REAL NOT NULL,
        humidity_pct REAL NOT NULL,
        soil_pct INTEGER NOT NULL,
        soil_raw INTEGER NOT NULL,
        uptime_s INTEGER NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_readings_node_time ON readings(node, created_at);
`);

const insertReading = db.prepare(`
    INSERT INTO readings (node, temp_c, humidity_pct, soil_pct, soil_raw, uptime_s)
    VALUES (@node, @temp_c, @humidity_pct, @soil_pct, @soil_raw, @uptime_s)
`);

const getRecent = db.prepare(`
    SELECT * FROM readings WHERE node = ? ORDER BY created_at DESC LIMIT ?
`);

const getLatestPerNode = db.prepare(`
    SELECT r.* FROM readings r
    INNER JOIN (SELECT node, MAX(id) as max_id FROM readings GROUP BY node) g
    ON r.id = g.max_id
`);

module.exports = { db, insertReading, getRecent, getLatestPerNode };
```

**alerts.js** - Threshold checking and Telegram notifications:
```javascript
const TelegramBot = require('node-telegram-bot-api');

let bot = null;
const cooldowns = new Map(); // Prevent alert spam: one alert per node per metric per 15 min

function init(token) {
    if (token && token !== 'your_bot_token_here') {
        bot = new TelegramBot(token, { polling: false });
    }
}

function checkThresholds(reading, config, chatId) {
    if (!bot) return;
    const alerts = [];

    if (reading.temp_c < config.TEMP_MIN) alerts.push(`Low temp: ${reading.temp_c}C (min ${config.TEMP_MIN}C)`);
    if (reading.temp_c > config.TEMP_MAX) alerts.push(`High temp: ${reading.temp_c}C (max ${config.TEMP_MAX}C)`);
    if (reading.humidity_pct < config.HUMIDITY_MIN) alerts.push(`Low humidity: ${reading.humidity_pct}% (min ${config.HUMIDITY_MIN}%)`);
    if (reading.humidity_pct > config.HUMIDITY_MAX) alerts.push(`High humidity: ${reading.humidity_pct}% (max ${config.HUMIDITY_MAX}%)`);
    if (reading.soil_pct < config.SOIL_MIN) alerts.push(`Dry soil: ${reading.soil_pct}% (min ${config.SOIL_MIN}%)`);

    for (const msg of alerts) {
        const key = `${reading.node}:${msg.split(':')[0]}`;
        const now = Date.now();
        if (cooldowns.has(key) && now - cooldowns.get(key) < 900000) continue;
        cooldowns.set(key, now);
        bot.sendMessage(chatId, `[Greenhouse] ${reading.node}: ${msg}`);
    }
}

module.exports = { init, checkThresholds };
```

**mqtt-handler.js** - Subscribe and process messages:
```javascript
const mqtt = require('mqtt');
const { insertReading } = require('./db');
const { checkThresholds } = require('./alerts');

function start(brokerUrl, config, chatId, io) {
    const client = mqtt.connect(brokerUrl);

    client.on('connect', () => {
        console.log('Connected to MQTT broker');
        client.subscribe('greenhouse/+/data');
    });

    client.on('message', (_topic, message) => {
        try {
            const data = JSON.parse(message.toString());
            insertReading.run(data);
            checkThresholds(data, config, chatId);
            io.emit('reading', data); // Push to dashboard
        } catch (err) {
            console.error('Bad MQTT message:', err.message);
        }
    });

    return client;
}

module.exports = { start };
```

**server.js** - Express + Socket.IO:
```javascript
require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { getRecent, getLatestPerNode } = require('./db');
const alerts = require('./alerts');
const mqttHandler = require('./mqtt-handler');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const config = {
    TEMP_MIN: Number(process.env.TEMP_MIN),
    TEMP_MAX: Number(process.env.TEMP_MAX),
    HUMIDITY_MIN: Number(process.env.HUMIDITY_MIN),
    HUMIDITY_MAX: Number(process.env.HUMIDITY_MAX),
    SOIL_MIN: Number(process.env.SOIL_MIN),
};

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/latest', (_req, res) => {
    const rows = getLatestPerNode.all();
    res.json(rows);
});

app.get('/api/history/:node', (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 1000);
    const rows = getRecent.all(req.params.node, limit);
    res.json(rows);
});

alerts.init(process.env.TELEGRAM_BOT_TOKEN);
mqttHandler.start(process.env.MQTT_BROKER, config, process.env.TELEGRAM_CHAT_ID, io);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Dashboard running on http://localhost:${PORT}`));
```

### 4. Dashboard / Web UI

**public/index.html:**
```html
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Greenhouse Monitor</title>
    <link rel="stylesheet" href="style.css">
    <script src="https://cdn.jsdelivr.net/npm/chart.js@4"></script>
    <script src="/socket.io/socket.io.js"></script>
</head>
<body>
    <h1>Greenhouse Monitor</h1>
    <div id="cards"></div>
    <h2>Temperature History</h2>
    <canvas id="tempChart" height="80"></canvas>
    <h2>Soil Moisture History</h2>
    <canvas id="soilChart" height="80"></canvas>
    <script src="dashboard.js"></script>
</body>
</html>
```

**public/dashboard.js** - Live-updating dashboard with Socket.IO and Chart.js:
```javascript
const socket = io();
const cardsEl = document.getElementById('cards');

// Track latest reading per node for the cards
const latest = {};

function renderCards() {
    cardsEl.innerHTML = Object.values(latest).map(r => `
        <div class="card">
            <h3>${r.node}</h3>
            <p>Temp: <strong>${r.temp_c} C</strong></p>
            <p>Humidity: <strong>${r.humidity_pct}%</strong></p>
            <p>Soil: <strong>${r.soil_pct}%</strong></p>
        </div>
    `).join('');
}

// Charts
const tempChart = new Chart(document.getElementById('tempChart'), {
    type: 'line',
    data: { labels: [], datasets: [] },
    options: { animation: false, scales: { y: { title: { display: true, text: 'Celsius' } } } }
});
const soilChart = new Chart(document.getElementById('soilChart'), {
    type: 'line',
    data: { labels: [], datasets: [] },
    options: { animation: false, scales: { y: { title: { display: true, text: '% Moisture' }, min: 0, max: 100 } } }
});

const history = {}; // { node_id: [readings] }
const MAX_POINTS = 120;
const colors = ['#22c55e', '#3b82f6', '#f59e0b'];

function updateCharts() {
    const nodes = Object.keys(history);
    tempChart.data.datasets = nodes.map((n, i) => ({
        label: n, data: history[n].map(r => r.temp_c), borderColor: colors[i % colors.length], fill: false
    }));
    tempChart.data.labels = history[nodes[0]]?.map(r => r.created_at || '') || [];
    tempChart.update();

    soilChart.data.datasets = nodes.map((n, i) => ({
        label: n, data: history[n].map(r => r.soil_pct), borderColor: colors[i % colors.length], fill: false
    }));
    soilChart.data.labels = tempChart.data.labels;
    soilChart.update();
}

socket.on('reading', (r) => {
    r.created_at = new Date().toLocaleTimeString();
    latest[r.node] = r;
    if (!history[r.node]) history[r.node] = [];
    history[r.node].push(r);
    if (history[r.node].length > MAX_POINTS) history[r.node].shift();
    renderCards();
    updateCharts();
});

// Initial load
fetch('/api/latest').then(r => r.json()).then(rows => {
    rows.forEach(r => { latest[r.node] = r; });
    renderCards();
});
```

### 5. Notifications / Alerts

**Telegram Bot setup:**

1. Message `@BotFather` on Telegram, send `/newbot`, follow the prompts. Copy the token.
2. Send a message to your new bot, then fetch your chat ID:
   ```bash
   curl https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates | jq '.result[0].message.chat.id'
   ```
3. Put both values in `.env` as `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.

Alerts fire when any reading crosses the thresholds defined in `.env`. A 15-minute cooldown per node per metric type prevents spam. Alert messages include the node name, the metric, and the threshold that was crossed.

### 6. Testing Strategy

**Firmware (without hardware):**
- Use the PlatformIO native environment with `ArduinoFake` to unit-test `soilPercent()` mapping logic.
- Use a local Mosquitto broker on your dev machine and `mosquitto_pub` to simulate sensor data:
  ```bash
  mosquitto_pub -t "greenhouse/node_1/data" -m '{"node":"node_1","temp_c":28.5,"humidity_pct":65.2,"soil_pct":45,"soil_raw":2300,"uptime_s":120}'
  ```

**Backend:**
- Test `db.js` with an in-memory SQLite database (pass `':memory:'` to `better-sqlite3`).
- Test `alerts.js` by mocking the Telegram bot and verifying `sendMessage` calls and cooldown logic.
- Test `mqtt-handler.js` by using the `mqtt` package to publish test messages to a local broker.
- Integration test: start the server, publish MQTT messages, verify `/api/latest` returns them.

**Dashboard:**
- Use the MQTT simulator above to push varied data and visually verify charts update.
- Test edge cases: NaN readings, missing nodes, rapid reconnects.

### 7. Deployment

**Raspberry Pi deployment:**

```bash
# On the Raspberry Pi
sudo apt install -y mosquitto mosquitto-clients nodejs npm

# Clone or copy the project
cd ~/greenhouse-backend
npm install --production

# Create a systemd service
sudo tee /etc/systemd/system/greenhouse.service > /dev/null <<'EOF'
[Unit]
Description=Greenhouse Monitor Backend
After=network.target mosquitto.service

[Service]
Type=simple
User=pi
WorkingDir=/home/pi/greenhouse-backend
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5
EnvironmentFile=/home/pi/greenhouse-backend/.env

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable greenhouse
sudo systemctl start greenhouse

# Access dashboard at http://<pi-ip>:3000
```

**Firmware deployment:**
- Flash each ESP32 with the correct `NODE_ID` using PlatformIO.
- For OTA updates later, add `ArduinoOTA` library to the firmware and call `ArduinoOTA.handle()` in the loop.

## Wokwi Simulation

Use [Wokwi](https://wokwi.com) to develop and test the ESP32 firmware without physical hardware.

**Setting up the simulation:**

1. Go to [wokwi.com](https://wokwi.com) and create a new ESP32 project.
2. Add components: ESP32 DevKit V1, DHT22, and a potentiometer (to simulate soil moisture analog input).
3. Wire the DHT22 data pin to GPIO4, and the potentiometer output to GPIO34.

**diagram.json (Wokwi config):**
```json
{
  "version": 1,
  "author": "Daniel G Adarve",
  "editor": "wokwi",
  "parts": [
    { "type": "board-esp32-devkit-c-v4", "id": "esp", "top": 0, "left": 0 },
    { "type": "wokwi-dht22", "id": "dht", "top": -80, "left": 60 },
    { "type": "wokwi-potentiometer", "id": "pot", "top": -80, "left": 160 }
  ],
  "connections": [
    ["dht:VCC", "esp:3V3", "red", []],
    ["dht:GND", "esp:GND.1", "black", []],
    ["dht:SDA", "esp:4", "green", []],
    ["pot:VCC", "esp:3V3", "red", []],
    ["pot:GND", "esp:GND.2", "black", []],
    ["pot:SIG", "esp:34", "orange", []]
  ]
}
```

**Testing with Wokwi:**
- Adjust the potentiometer slider to simulate different soil moisture levels.
- The DHT22 in Wokwi generates realistic temperature/humidity values that you can modify by clicking the sensor.
- Use the Serial Monitor in Wokwi to verify MQTT publish messages.
- For MQTT testing, point the firmware at a public broker like `broker.hivemq.com` since Wokwi has internet access.

**PlatformIO + Wokwi VS Code extension:**
```bash
# Install the Wokwi extension in VS Code for integrated simulation
# Add wokwi.toml to your PlatformIO project root:
```

```toml
[wokwi]
version = 1
firmware = ".pio/build/esp32dev/firmware.bin"
elf = ".pio/build/esp32dev/firmware.elf"
```

This lets you build with PlatformIO and simulate in Wokwi without flashing real hardware.

## Acceptance Criteria
- Each ESP32 node reads temperature, humidity, and soil moisture every 30 seconds and publishes valid JSON to the MQTT broker.
- The Node.js backend receives all MQTT messages and persists them in SQLite with no data loss during normal operation.
- The dashboard displays live-updating cards showing the latest reading for each node.
- Temperature and soil moisture history charts render correctly with data from all nodes.
- The `/api/latest` endpoint returns the most recent reading for every known node.
- The `/api/history/:node` endpoint returns up to 1000 historical readings for a given node.
- Telegram alerts fire within 30 seconds when a reading crosses a configured threshold.
- Alerts do not repeat more than once per 15 minutes per node per metric.
- The system recovers gracefully from WiFi disconnections, MQTT broker restarts, and ESP32 reboots.
- The backend runs as a systemd service that starts on boot and auto-restarts on crash.

## Estimated Build Time
- **Hardware assembly and wiring:** 1-2 hours (3 nodes)
- **Firmware development and flashing:** 2-3 hours (AI-assisted)
- **Backend and API:** 2-3 hours (AI-assisted)
- **Dashboard UI:** 2-3 hours (AI-assisted)
- **Telegram alerts:** 1 hour (AI-assisted)
- **Testing and calibration:** 2-3 hours
- **Deployment and systemd setup:** 1 hour
- **Total:** ~12-16 hours
