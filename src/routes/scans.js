const express = require('express');
const router = express.Router();
const db = require('../db/database');

// Get scan events (joined with asset name and type) — supports ?limit=N&offset=N&from=YYYY-MM-DD&to=YYYY-MM-DD
router.get('/', (req, res) => {
  const limit  = Math.min(parseInt(req.query.limit)  || 500, 2000);
  const offset = Math.max(parseInt(req.query.offset) || 0, 0);

  const conditions = [];
  const params     = [];

  if (req.query.from && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)) {
    conditions.push('se.scanned_at >= ?');
    params.push(req.query.from + 'T00:00:00');
  }
  if (req.query.to && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)) {
    conditions.push('se.scanned_at <= ?');
    params.push(req.query.to + 'T23:59:59');
  }

  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

  const events = db.prepare(`
    SELECT se.id, se.action, se.scanned_by, se.scanned_at, se.notes, se.job_number,
           a.name AS asset_name, a.tag_id AS asset_tag_id,
           t.name AS type_name, t.size AS type_size
    FROM scan_events se
    JOIN assets a ON a.id = se.asset_id
    LEFT JOIN asset_types t ON t.id = a.asset_type_id
    ${where}
    ORDER BY se.scanned_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);
  res.json(events);
});

// Get scan history for an asset
router.get('/asset/:id', (req, res) => {
  const events = db.prepare(
    'SELECT * FROM scan_events WHERE asset_id = ? ORDER BY scanned_at DESC'
  ).all(req.params.id);
  res.json(events);
});

module.exports = router;
