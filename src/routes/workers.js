const { Router } = require('express');
const db = require('../db/database');

const router = Router();

// GET /api/workers?q=...  — autocomplete search (returns up to 10 matches)
router.get('/', (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) {
    // Return most recently used workers (last 10 distinct names from scan_events)
    const rows = db.prepare(`
      SELECT DISTINCT scanned_by AS name
      FROM scan_events
      WHERE scanned_by IS NOT NULL AND scanned_by != ''
      ORDER BY scanned_at DESC
      LIMIT 10
    `).all();
    return res.json(rows.map(r => r.name));
  }

  // Search workers table + recent scan_events names
  const workers = db.prepare(`
    SELECT name FROM workers WHERE name LIKE ? ORDER BY name LIMIT 10
  `).all(`%${q}%`);

  const fromScans = db.prepare(`
    SELECT DISTINCT scanned_by AS name
    FROM scan_events
    WHERE scanned_by IS NOT NULL AND scanned_by LIKE ?
    ORDER BY scanned_at DESC
    LIMIT 10
  `).all(`%${q}%`);

  // Merge and deduplicate (case-insensitive)
  const seen = new Set();
  const results = [];
  for (const row of [...workers, ...fromScans]) {
    const key = row.name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(row.name);
    }
    if (results.length >= 10) break;
  }

  res.json(results);
});

// POST /api/workers  — add a new worker name (manager only)
router.post('/', (req, res, next) => {
  if (!req.session.managerUnlocked) return res.status(401).json({ error: 'Manager PIN required' });
  next();
}, (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'name is required' });

  try {
    db.prepare('INSERT OR IGNORE INTO workers (name) VALUES (?)').run(name);
  } catch (err) {
    // already exists — that's fine
  }

  res.status(201).json({ name });
});

module.exports = router;
