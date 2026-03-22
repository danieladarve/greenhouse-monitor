require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const { getRecent, getLatestPerNode } = require('./db');
const alerts = require('./alerts');
const mqttHandler = require('./mqtt-handler');

// --- Startup config validation ---
const REQUIRED_NUMERIC = ['TEMP_MIN', 'TEMP_MAX', 'HUMIDITY_MIN', 'HUMIDITY_MAX', 'SOIL_MIN'];
const config = {};
for (const key of REQUIRED_NUMERIC) {
    const val = Number(process.env[key]);
    if (!Number.isFinite(val)) {
        console.error(`FATAL: Missing or invalid env var: ${key}`);
        process.exit(1);
    }
    config[key] = val;
}

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.API_KEY || '';

// --- Express setup ---
const app = express();
const server = http.createServer(app);

// Security headers
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
            connectSrc: ["'self'", "ws:", "wss:"],
            styleSrc: ["'self'", "'unsafe-inline'"],
        },
    },
}));

// Rate limiting: 100 requests per 15 minutes per IP
app.use('/api/', rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
}));

// Optional API key authentication
if (API_KEY) {
    app.use('/api/', (req, res, next) => {
        const provided = req.headers['x-api-key'] || req.query.api_key;
        if (provided !== API_KEY) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        next();
    });
}

// Static files with dotfiles denied
app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'deny' }));

// Node ID validation for route params
const NODE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

app.get('/api/latest', (_req, res) => {
    try {
        const rows = getLatestPerNode.all();
        res.json(rows);
    } catch (err) {
        console.error('DB error in /api/latest:', err.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.get('/api/history/:node', (req, res) => {
    const { node } = req.params;
    if (!NODE_ID_RE.test(node)) {
        return res.status(400).json({ error: 'Invalid node ID' });
    }

    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 1000);

    try {
        const rows = getRecent.all(node, limit);
        res.json(rows);
    } catch (err) {
        console.error('DB error in /api/history:', err.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- Socket.IO with optional auth ---
const io = new Server(server, {
    connectionStateRecovery: {},
});

if (API_KEY) {
    io.use((socket, next) => {
        const token = socket.handshake.auth?.token || socket.handshake.query?.api_key;
        if (token !== API_KEY) {
            return next(new Error('Unauthorized'));
        }
        next();
    });
}

// --- MQTT connection ---
const mqttOpts = {};
if (process.env.MQTT_USER) {
    mqttOpts.username = process.env.MQTT_USER;
    mqttOpts.password = process.env.MQTT_PASS;
}

alerts.init(process.env.TELEGRAM_BOT_TOKEN, process.env.TELEGRAM_CHAT_ID);
mqttHandler.start(process.env.MQTT_BROKER, mqttOpts, config, io);

// --- Graceful shutdown ---
function shutdown(signal) {
    console.log(`${signal} received, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.listen(PORT, () => console.log(`Dashboard running on http://localhost:${PORT}`));
