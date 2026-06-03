const Database = require('better-sqlite3');
const path     = require('path');
const fs       = require('fs');

const dataDir = path.join(__dirname, '../../data');
const dbPath  = path.join(dataDir, 'aevum.db');

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

// ── Schema (idempotent) ──────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS asset_types (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    size        TEXT,
    description TEXT
  );

  CREATE TABLE IF NOT EXISTS assets (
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
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    retired_reason  TEXT,
    retired_at      DATETIME
  );

  CREATE TABLE IF NOT EXISTS scan_events (
    id          INTEGER  PRIMARY KEY AUTOINCREMENT,
    asset_id    INTEGER  NOT NULL,
    action      TEXT     NOT NULL,
    scanned_by  TEXT,
    scanned_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    notes       TEXT,
    FOREIGN KEY (asset_id) REFERENCES assets(id)
  );
`);

// ── Migrations: add columns to existing assets table if absent ───────────────
const assetCols = db.prepare('PRAGMA table_info(assets)').all().map(c => c.name);

if (!assetCols.includes('asset_type_id')) {
  db.exec('ALTER TABLE assets ADD COLUMN asset_type_id INTEGER REFERENCES asset_types(id)');
  console.log('  ✓ Migrated: added asset_type_id to assets.');
}

if (!assetCols.includes('retired_reason')) {
  db.exec('ALTER TABLE assets ADD COLUMN retired_reason TEXT');
  db.exec('ALTER TABLE assets ADD COLUMN retired_at DATETIME');
  console.log('  ✓ Migrated: added retired_reason, retired_at to assets.');
}

if (!assetCols.includes('job_number')) {
  db.exec('ALTER TABLE assets ADD COLUMN job_number TEXT');
  console.log('  ✓ Migrated: added job_number to assets.');
}

if (!assetCols.includes('photo_url')) {
  db.exec('ALTER TABLE assets ADD COLUMN photo_url TEXT');
  console.log('  ✓ Migrated: added photo_url to assets.');
}

// ── Migrations: add columns to scan_events if absent ────────────────────────
const scanCols = db.prepare('PRAGMA table_info(scan_events)').all().map(c => c.name);

if (!scanCols.includes('job_number')) {
  db.exec('ALTER TABLE scan_events ADD COLUMN job_number TEXT');
  console.log('  ✓ Migrated: added job_number to scan_events.');
}

// ── Migrations: add columns to asset_types if absent ────────────────────────
const typeCols = db.prepare('PRAGMA table_info(asset_types)').all().map(c => c.name);
if (!typeCols.includes('category')) {
  db.exec('ALTER TABLE asset_types ADD COLUMN category TEXT');
  console.log('  ✓ Migrated: added category to asset_types.');
}

// ── Seed asset types ─────────────────────────────────────────────────────────
const typeCount = db.prepare('SELECT COUNT(*) AS n FROM asset_types').get().n;
if (typeCount === 0) {
  const ins = db.prepare('INSERT INTO asset_types (name, size, description, category) VALUES (@name, @size, @description, @category)');
  db.transaction(rows => { for (const r of rows) ins.run(r); })([
    { name: 'Thread Ladder',    size: '6ft',  description: null, category: 'Access Equipment' },
    { name: 'Thread Ladder',    size: '8ft',  description: null, category: 'Access Equipment' },
    { name: 'Thread Ladder',    size: '10ft', description: null, category: 'Access Equipment' },
    { name: 'Thread Ladder',    size: '12ft', description: null, category: 'Access Equipment' },
    { name: 'Red Platform',     size: null,   description: null, category: 'Access Equipment' },
    { name: 'Step-up Platform', size: null,   description: null, category: 'Access Equipment' },
    { name: 'Scaffold Tower',   size: null,   description: null, category: 'Access Equipment' },
    { name: 'Power Drill',      size: '18V',  description: null, category: 'Power Tools' },
    { name: 'Impact Driver',    size: '18V',  description: null, category: 'Power Tools' },
    { name: 'Angle Grinder',    size: null,   description: null, category: 'Power Tools' },
    { name: 'Fibre Optic Tester', size: null, description: null, category: 'Test Equipment' },
    { name: 'Cable Certifier',  size: null,   description: null, category: 'Test Equipment' },
    { name: 'Multimeter',       size: null,   description: null, category: 'Test Equipment' },
    { name: 'Cable Reel',       size: '100m', description: null, category: 'Cable & Infrastructure' },
    { name: 'Cable Reel',       size: '50m',  description: null, category: 'Cable & Infrastructure' },
    { name: 'PPE Kit',          size: null,   description: null, category: 'PPE' },
    { name: 'Toolbox',          size: null,   description: null, category: 'PPE' },
  ]);
  console.log('  ✓ Seeded 17 asset types.');
}

// ── Migration: assign category to any uncategorised existing types ────────────
const uncategorised = db.prepare('SELECT COUNT(*) AS n FROM asset_types WHERE category IS NULL').get().n;
if (uncategorised > 0) {
  db.prepare("UPDATE asset_types SET category = 'Access Equipment' WHERE category IS NULL").run();
  console.log(`  ✓ Migrated ${uncategorised} existing type(s) → Access Equipment.`);
}

// ── Workers table (name autocomplete) ────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS workers (
    id         INTEGER  PRIMARY KEY AUTOINCREMENT,
    name       TEXT     NOT NULL UNIQUE COLLATE NOCASE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// ── Settings table + default PIN ─────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const pinExists = db.prepare("SELECT value FROM settings WHERE key = 'pin_hash'").get();
if (!pinExists) {
  const { scryptSync, randomBytes } = require('crypto');
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync('1234', salt, 64).toString('hex');
  db.prepare("INSERT INTO settings (key, value) VALUES ('pin_hash', ?)").run(`${salt}:${hash}`);
  console.log('  ✓ Default manager PIN set (1234).');
}

// ── Migration: assign default type to any untyped existing assets ─────────────
const untyped = db.prepare('SELECT COUNT(*) AS n FROM assets WHERE asset_type_id IS NULL').get().n;
if (untyped > 0) {
  const defaultType = db.prepare("SELECT id FROM asset_types WHERE name = 'Thread Ladder' AND size = '6ft'").get();
  if (defaultType) {
    db.prepare('UPDATE assets SET asset_type_id = ? WHERE asset_type_id IS NULL').run(defaultType.id);
    console.log(`  ✓ Migrated ${untyped} existing asset(s) → Thread Ladder 6ft.`);
  }
}

module.exports = db;
