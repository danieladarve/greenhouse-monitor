const TelegramBot = require('node-telegram-bot-api');

let bot = null;
const cooldowns = new Map(); // One alert per node per metric per 15 min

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
