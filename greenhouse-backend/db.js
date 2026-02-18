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
