const NODE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

function validateReading(data) {
    if (typeof data !== 'object' || data === null) {
        return { valid: false, error: 'Payload is not an object' };
    }

    const { node, temp_c, humidity_pct, soil_pct, soil_raw, uptime_s } = data;

    if (typeof node !== 'string' || !NODE_ID_RE.test(node)) {
        return { valid: false, error: `Invalid node: ${typeof node}` };
    }

    if (!Number.isInteger(soil_pct) || soil_pct < 0 || soil_pct > 100) {
        return { valid: false, error: `Invalid soil_pct: ${soil_pct}` };
    }

    if (!Number.isInteger(soil_raw) || soil_raw < 0 || soil_raw > 4095) {
        return { valid: false, error: `Invalid soil_raw: ${soil_raw}` };
    }

    if (!Number.isInteger(uptime_s) || uptime_s < 0) {
        return { valid: false, error: `Invalid uptime_s: ${uptime_s}` };
    }

    // temp_c and humidity_pct are optional (DHT can fail)
    const hasTemp = temp_c !== undefined;
    const hasHumidity = humidity_pct !== undefined;

    if (hasTemp && (!Number.isFinite(temp_c) || temp_c < -50 || temp_c > 80)) {
        return { valid: false, error: `Invalid temp_c: ${temp_c}` };
    }

    if (hasHumidity && (!Number.isFinite(humidity_pct) || humidity_pct < 0 || humidity_pct > 100)) {
        return { valid: false, error: `Invalid humidity_pct: ${humidity_pct}` };
    }

    // Return a sanitized copy with only the expected fields
    const sanitized = {
        node,
        temp_c: hasTemp ? Math.round(temp_c * 10) / 10 : null,
        humidity_pct: hasHumidity ? Math.round(humidity_pct * 10) / 10 : null,
        soil_pct,
        soil_raw,
        uptime_s,
    };

    return { valid: true, data: sanitized };
}

module.exports = { validateReading };
