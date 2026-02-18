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
            io.emit('reading', data);
        } catch (err) {
            console.error('Bad MQTT message:', err.message);
        }
    });

    return client;
}

module.exports = { start };
