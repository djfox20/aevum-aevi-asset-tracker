const express = require('express');
const router  = express.Router();
const db      = require('../db/database');

router.get('/', (req, res) => {
  const assets = db.prepare(`
    SELECT a.*, t.name AS type_name, t.size AS type_size, t.category AS type_category
    FROM assets a
    LEFT JOIN asset_types t ON t.id = a.asset_type_id
    ORDER BY a.name
  `).all();
  const events = db.prepare(
    'SELECT * FROM scan_events ORDER BY asset_id, scanned_at'
  ).all();

  const now = new Date();

  // Parse YYYY-MM-DD as local end-of-day to prevent false overdue detection
  function isDatePast(iso) {
    if (!iso) return false;
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d, 23, 59, 59) < now;
  }

  // ── Index events by asset ────────────────────────────────────────────────
  const byAsset = {};
  for (const ev of events) {
    if (!byAsset[ev.asset_id]) byAsset[ev.asset_id] = [];
    byAsset[ev.asset_id].push(ev);
  }

  // ── Person accumulator ───────────────────────────────────────────────────
  const people = {}; // name → { checkouts, returns, durations[] }

  function person(name) {
    if (name && !people[name]) people[name] = { checkouts: 0, returns: 0, durations: [] };
    return name ? people[name] : null;
  }

  // ── Asset stats ──────────────────────────────────────────────────────────
  const assetStats = assets.map(asset => {
    const evs = byAsset[asset.id] || [];
    let totalCheckouts = 0;
    const durations = [];

    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];

      if (ev.action === 'check-out') {
        totalCheckouts++;
        const p = person(ev.scanned_by);
        if (p) p.checkouts++;

        // Pair with the next check-in for this asset
        const nextIn = evs.slice(i + 1).find(e => e.action === 'check-in');
        if (nextIn) {
          const hrs = (new Date(nextIn.scanned_at + 'Z') - new Date(ev.scanned_at + 'Z')) / 3600000;
          durations.push(hrs);
          if (p) p.durations.push(hrs);
        }
      } else if (ev.action === 'check-in') {
        const p = person(ev.scanned_by);
        if (p) p.returns++;
      }
    }

    const isOverdue = asset.status === 'checked-out'
      && asset.expected_return
      && isDatePast(asset.expected_return);

    // Find last job number from events (most recent check-out with a job number)
    const lastCheckout = [...evs].reverse().find(e => e.action === 'check-out' && e.job_number);

    return {
      id:                  asset.id,
      name:                asset.name,
      tag_id:              asset.tag_id,
      type_name:           asset.type_name,
      type_size:           asset.type_size,
      type_category:       asset.type_category,
      status:              asset.status,
      checked_out_by:      asset.checked_out_by,
      job_number:          lastCheckout ? lastCheckout.job_number : null,
      total_checkouts:     totalCheckouts,
      avg_checkout_hours:  avgHours(durations),
      is_overdue:          Boolean(isOverdue),
    };
  });

  // ── People currently holding overdue assets ──────────────────────────────
  const overdueHolders = new Set(
    assets
      .filter(a =>
        a.status === 'checked-out' && a.expected_return && a.checked_out_by &&
        isDatePast(a.expected_return)
      )
      .map(a => a.checked_out_by)
  );

  const peopleStats = Object.entries(people)
    .map(([name, d]) => ({
      name,
      checkouts:        d.checkouts,
      returns:          d.returns,
      avg_return_hours: avgHours(d.durations),
      has_overdue:      overdueHolders.has(name),
    }))
    .sort((a, b) => b.checkouts - a.checkouts);

  res.json({ assets: assetStats, people: peopleStats });
});

function avgHours(arr) {
  if (!arr.length) return null;
  return Math.round(arr.reduce((a, b) => a + b, 0) / arr.length * 10) / 10;
}

module.exports = router;
