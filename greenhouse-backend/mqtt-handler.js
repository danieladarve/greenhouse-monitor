const mqtt = require('mqtt');
const { insertReading } = require('./db');
const { checkThresholds } = require('./alerts');
const { validateReading } = require('./validate');

function start(brokerUrl, mqttOpts, config, chatId, io) {
    const client = mqtt.connect(brokerUrl, mqttOpts);

    client.on('connect', () => {
        console.log('Connected to MQTT broker');
        client.subscribe('greenhouse/+/data');
    });

    client.on('message', (_topic, message) => {
        try {
            const raw = JSON.parse(message.toString());
            const result = validateReading(raw);

            if (!result.valid) {
                console.error('Invalid MQTT payload:', result.error);
                return;
            }

            const data = result.data;

            // Only insert if we have complete sensor data for DB schema
            if (data.temp_c !== null && data.humidity_pct !== null) {
                insertReading.run(data);
            }

            checkThresholds(data, config, chatId);
            io.emit('reading', data);
        } catch (err) {
            console.error('Bad MQTT message:', err.message);
        }
    });

    return client;
}

module.exports = { start };
