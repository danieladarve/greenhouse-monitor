# Greenhouse Monitor

An ESP32-based sensor network that tracks temperature, humidity, and soil moisture at multiple points across a greenhouse. Each sensor node publishes readings over MQTT to a Raspberry Pi hub that stores the data in SQLite and serves a real-time dashboard. The system alerts via Telegram when conditions fall outside safe ranges.

## Architecture

```
┌─────────────┐   ┌─────────────┐   ┌─────────────┐
│  ESP32 #1   │   │  ESP32 #2   │   │  ESP32 #3   │
│  DHT22      │   │  DHT22      │   │  DHT22      │
│  Soil Moist │   │  Soil Moist │   │  Soil Moist │
└──────┬──────┘   └──────┬──────┘   └──────┬──────┘
       │ WiFi            │ WiFi            │ WiFi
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
│                │ :3000    │                     │
│                └──────────┘                     │
└─────────────────────────────────────────────────┘
                      │
                      ▼
              Telegram Bot API
              (threshold alerts)
```

ESP32 nodes read sensors every 30 seconds and publish JSON to `greenhouse/{node_id}/data`. The Node.js backend subscribes, stores each reading in SQLite, evaluates thresholds, and pushes live data to the dashboard via Socket.IO.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Sensor nodes | ESP32 DevKit V1, DHT22, Capacitive Soil Moisture Sensor v1.2 |
| Firmware | Arduino framework via PlatformIO |
| Transport | MQTT (Mosquitto broker) |
| Backend | Node.js 20 + Express + better-sqlite3 |
| Real-time | Socket.IO |
| Dashboard | Chart.js (temperature + soil moisture history) |
| Alerts | Telegram Bot API (15-min cooldown per node/metric) |
| Simulation | Wokwi (ESP32 + DHT22 + potentiometer) |

## Hardware Required

| Component | Qty | Approx Cost |
|-----------|-----|-------------|
| ESP32 DevKit V1 | 3 | $6 each |
| DHT22 sensor | 3 | $4 each |
| Capacitive Soil Moisture Sensor v1.2 | 3 | $3 each |
| 10k ohm resistor (pull-up for DHT22) | 3 | $0.10 each |
| Breadboard + jumper wires | 1 kit | $8 |
| Micro-USB cables | 3 | $3 each |
| USB power adapters (5V 1A) | 3 | $5 each |
| Raspberry Pi 4 (2GB+) with SD card and PSU | 1 | $55 |
| **Total** | | **~$110** |

## Wiring

**DHT22 (each node):**

| DHT22 Pin | ESP32 Pin | Notes |
|-----------|-----------|-------|
| VCC | 3.3V | |
| DATA | GPIO 4 | 10k pull-up resistor to VCC |
| GND | GND | |

**Soil Moisture Sensor (each node):**

| Sensor Pin | ESP32 Pin | Notes |
|------------|-----------|-------|
| VCC | 3.3V | Do NOT use 5V |
| GND | GND | |
| AOUT | GPIO 34 | ADC1, input-only pin |

## Project Structure

```
greenhouse-monitor/
├── greenhouse-node/          # ESP32 firmware (PlatformIO)
│   ├── platformio.ini
│   ├── src/main.cpp
│   ├── include/
│   │   └── secrets.h.example # Copy to secrets.h, fill in credentials
│   ├── diagram.json          # Wokwi simulation wiring
│   └── wokwi.toml            # Wokwi + PlatformIO integration
├── greenhouse-backend/       # Node.js backend + dashboard
│   ├── server.js             # Express + Socket.IO server
│   ├── db.js                 # SQLite schema and queries
│   ├── mqtt-handler.js       # MQTT subscriber
│   ├── alerts.js             # Telegram threshold alerts
│   ├── validate.js           # MQTT payload validation
│   ├── .env.example          # Copy to .env, fill in config
│   ├── greenhouse.service    # systemd service template
│   └── public/               # Dashboard UI
│       ├── index.html
│       ├── style.css
│       └── dashboard.js
```

## Quick Start

### 1. Firmware

```bash
# Install PlatformIO
pip install platformio

cd greenhouse-node

# Create secrets.h from template
cp include/secrets.h.example include/secrets.h
# Edit secrets.h with your WiFi, MQTT, and OTA credentials

# Build and flash (change NODE_ID in src/main.cpp per node)
pio run --target upload
pio device monitor
```

### 2. Simulate with Wokwi (no hardware needed)

Install the [Wokwi VS Code extension](https://marketplace.visualstudio.com/items?itemName=Wokwi.wokwi-vscode), then build with PlatformIO and run the simulation. The `diagram.json` provides an ESP32 with a DHT22 and potentiometer (simulates soil moisture). Point `MQTT_SERVER` at a public broker like `broker.hivemq.com` for testing.

### 3. Backend

```bash
cd greenhouse-backend

# Install dependencies
npm install

# Create .env from template
cp .env.example .env
# Edit .env with your MQTT broker, Telegram bot, and thresholds

# Run
npm start
# Dashboard at http://localhost:3000
```

### 4. Test without hardware

```bash
# Publish simulated sensor data
mosquitto_pub -t "greenhouse/node_1/data" \
  -m '{"node":"node_1","temp_c":28.5,"humidity_pct":65.2,"soil_pct":45,"soil_raw":2300,"uptime_s":120}'
```

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/latest` | Latest reading per node |
| GET | `/api/history/:node?limit=100` | Historical readings (max 1000) |

If `API_KEY` is set in `.env`, pass it as `X-Api-Key` header or `?api_key=` query param.

## Telegram Alerts

1. Message `@BotFather` on Telegram, send `/newbot`, copy the token.
2. Send a message to your bot, then fetch your chat ID:
   ```bash
   curl "https://api.telegram.org/bot<TOKEN>/getUpdates" | jq '.result[0].message.chat.id'
   ```
3. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env`.

Alerts fire when readings cross thresholds defined in `.env`. A 15-minute cooldown prevents spam.

## Raspberry Pi Deployment

```bash
# Install dependencies
sudo apt install -y mosquitto mosquitto-clients nodejs npm

# Configure Mosquitto auth
sudo mosquitto_passwd -c /etc/mosquitto/passwd greenhouse
# Add to /etc/mosquitto/mosquitto.conf:
#   allow_anonymous false
#   password_file /etc/mosquitto/passwd

# Install the systemd service
sudo cp greenhouse.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable greenhouse
sudo systemctl start greenhouse
```

## OTA Firmware Updates

After initial USB flash, update nodes over WiFi:

```bash
pio run --target upload --upload-port <ESP32_IP>
```

Requires the OTA password set in `secrets.h`.

## Security Features

- MQTT payload validation (type, range, regex on node IDs)
- XSS prevention (safe DOM construction, no innerHTML)
- Helmet security headers with Content Security Policy
- Rate limiting on API endpoints (100 req/15min per IP)
- Optional API key authentication on HTTP and WebSocket
- MQTT broker authentication support
- Hardware watchdog on firmware (auto-reboot on hang)
- Bounded reconnection with failure counters
- Credentials separated from source code (gitignored)
- SRI integrity hash on CDN scripts
- Graceful shutdown handling

## License

MIT
