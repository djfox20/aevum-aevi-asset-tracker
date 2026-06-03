const Database = require('better-sqlite3');
const path = require('path');
const fs   = require('fs');

const dbPath = path.join(__dirname, '../../data/aevum.db');

if (fs.existsSync(dbPath)) {
  fs.unlinkSync(dbPath);
  console.log('Removed existing database.');
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

// ── Schema ───────────────────────────────────────────────────────────────────

db.exec(`
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE asset_types (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    size        TEXT,
    description TEXT
  );

  CREATE TABLE assets (
    id              INTEGER  PRIMARY KEY AUTOINCREMENT,
    name            TEXT     NOT NULL,
    tag_id          TEXT     UNIQUE,
    category        TEXT,
    asset_type_id   INTEGER  REFERENCES asset_types(id),
    location        TEXT,
    status          TEXT     NOT NULL DEFAULT 'available',
    checked_out_by  TEXT,
    checked_out_at  DATETIME,
    expected_return DATETIME,
    notes           TEXT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE scan_events (
    id          INTEGER  PRIMARY KEY AUTOINCREMENT,
    asset_id    INTEGER  NOT NULL,
    action      TEXT     NOT NULL,
    scanned_by  TEXT,
    scanned_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    notes       TEXT,
    FOREIGN KEY (asset_id) REFERENCES assets(id)
  );
`);

console.log('Tables created.');

// ── Seed asset types ─────────────────────────────────────────────────────────

const insertType = db.prepare(
  'INSERT INTO asset_types (name, size, description) VALUES (@name, @size, @description)'
);

db.transaction(rows => { for (const r of rows) insertType.run(r); })([
  { name: 'Thread Ladder',    size: '6ft',  description: null },
  { name: 'Thread Ladder',    size: '8ft',  description: null },
  { name: 'Thread Ladder',    size: '10ft', description: null },
  { name: 'Thread Ladder',    size: '12ft', description: null },
  { name: 'Red Platform',     size: null,   description: null },
  { name: 'Step-up Platform', size: null,   description: null },
]);

console.log('Seeded 6 asset types.');

// ── Seed assets ───────────────────────────────────────────────────────────────

const ladder6ft = db.prepare("SELECT id FROM asset_types WHERE name = 'Thread Ladder' AND size = '6ft'").get();

const insertAsset = db.prepare(`
  INSERT INTO assets (name, tag_id, category, asset_type_id, location, status)
  VALUES (@name, @tag_id, @category, @asset_type_id, @location, @status)
`);

db.transaction(rows => { for (const r of rows) insertAsset.run(r); })([
  { name: 'Ladder 01', tag_id: 'AAV-L001', category: 'ladder', asset_type_id: ladder6ft.id, location: 'Main Warehouse', status: 'available' },
  { name: 'Ladder 02', tag_id: 'AAV-L002', category: 'ladder', asset_type_id: ladder6ft.id, location: 'Main Warehouse', status: 'available' },
  { name: 'Ladder 03', tag_id: 'AAV-L003', category: 'ladder', asset_type_id: ladder6ft.id, location: 'Main Warehouse', status: 'available' },
  { name: 'Ladder 04', tag_id: 'AAV-L004', category: 'ladder', asset_type_id: ladder6ft.id, location: 'Main Warehouse', status: 'available' },
  { name: 'Ladder 05', tag_id: 'AAV-L005', category: 'ladder', asset_type_id: ladder6ft.id, location: 'Main Warehouse', status: 'available' },
]);

console.log('Seeded 5 assets.');

// ── Default PIN (1234) ────────────────────────────────────────────────────────
const { scryptSync, randomBytes } = require('crypto');
const salt = randomBytes(16).toString('hex');
const hash = scryptSync('1234', salt, 64).toString('hex');
db.prepare("INSERT INTO settings (key, value) VALUES ('pin_hash', ?)").run(`${salt}:${hash}`);
console.log('Default manager PIN set (1234).');

console.log('Setup complete.');

db.close();
