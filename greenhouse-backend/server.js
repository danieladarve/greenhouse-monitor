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
