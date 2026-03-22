const TelegramBot = require('node-telegram-bot-api');

let bot = null;
let validatedChatId = null;
const cooldowns = new Map();
const COOLDOWN_MS = 900000; // 15 minutes
const PRUNE_INTERVAL_MS = 300000; // 5 minutes

function init(token, chatId) {
    if (!token || token === 'your_bot_token_here') {
        console.log('[Alerts] Telegram disabled (no valid token)');
        return;
    }

    if (!chatId || chatId === 'your_chat_id_here') {
        console.log('[Alerts] Telegram disabled (no valid chat ID)');
        return;
    }

    bot = new TelegramBot(token, { polling: false });
    validatedChatId = chatId;
    console.log('[Alerts] Telegram alerts enabled');

    // Periodically prune stale cooldown entries
    setInterval(pruneCooldowns, PRUNE_INTERVAL_MS).unref();
}

function pruneCooldowns() {
    const now = Date.now();
    for (const [key, timestamp] of cooldowns) {
        if (now - timestamp >= COOLDOWN_MS) {
            cooldowns.delete(key);
        }
    }
}

function checkThresholds(reading, config) {
    if (!bot || !validatedChatId) return;

    const alerts = [];

    if (reading.temp_c !== null) {
        if (reading.temp_c < config.TEMP_MIN) alerts.push(`Low temp: ${reading.temp_c}C (min ${config.TEMP_MIN}C)`);
        if (reading.temp_c > config.TEMP_MAX) alerts.push(`High temp: ${reading.temp_c}C (max ${config.TEMP_MAX}C)`);
    }

    if (reading.humidity_pct !== null) {
        if (reading.humidity_pct < config.HUMIDITY_MIN) alerts.push(`Low humidity: ${reading.humidity_pct}% (min ${config.HUMIDITY_MIN}%)`);
        if (reading.humidity_pct > config.HUMIDITY_MAX) alerts.push(`High humidity: ${reading.humidity_pct}% (max ${config.HUMIDITY_MAX}%)`);
    }

    if (reading.soil_pct < config.SOIL_MIN) alerts.push(`Dry soil: ${reading.soil_pct}% (min ${config.SOIL_MIN}%)`);

    for (const msg of alerts) {
        const key = `${reading.node}:${msg.split(':')[0]}`;
        const now = Date.now();
        if (cooldowns.has(key) && now - cooldowns.get(key) < COOLDOWN_MS) continue;
        cooldowns.set(key, now);

        bot.sendMessage(validatedChatId, `[Greenhouse] ${reading.node}: ${msg}`)
            .catch(err => console.error('[Alerts] Telegram send failed:', err.message));
    }
}

module.exports = { init, checkThresholds };
