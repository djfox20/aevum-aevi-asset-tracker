const express   = require('express');
const crypto    = require('crypto');
const path      = require('path');
const rateLimit = require('express-rate-limit');
const router    = express.Router();
const db        = require('../db/database');

const pinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { ok: false, error: 'Too many attempts. Try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// ── PIN utilities ────────────────────────────────────────────────────────────

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPin(pin, stored) {
  const [salt, hash] = stored.split(':');
  const attempt = crypto.scryptSync(pin, salt, 64).toString('hex');
  // Constant-time compare to prevent timing attacks
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(attempt, 'hex'));
}

// ── Auth middleware ───────────────────────────────────────────────────────────

function requirePin(req, res, next) {
  if (req.session.managerUnlocked) return next();
  const next_path = encodeURIComponent(req.originalUrl);
  res.redirect(`/manager/login?next=${next_path}`);
}

// ── Public routes (no PIN required) ──────────────────────────────────────────

router.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '../../public/manager/pin.html'));
});

router.post('/unlock', pinLimiter, (req, res) => {
  const { pin } = req.body;

  if (!pin || !/^\d{4}$/.test(pin)) {
    return res.status(400).json({ ok: false });
  }

  const row = db.prepare("SELECT value FROM settings WHERE key = 'pin_hash'").get();
  if (!row) return res.status(500).json({ ok: false });

  let valid = false;
  try { valid = verifyPin(pin, row.value); } catch {}

  if (valid) {
    // Regenerate session to prevent session fixation attacks
    const oldSession = req.session;
    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ ok: false, error: 'Session error' });
      req.session.managerUnlocked = true;
      // Check if using the default PIN (1234)
      let isDefault = false;
      try { isDefault = verifyPin('1234', row.value); } catch {}
      res.json({ ok: true, defaultPin: isDefault });
    });
    return;
  } else {
    res.status(401).json({ ok: false });
  }
});

// Check if default PIN is still active (used by dashboard warning)
router.get('/pin-status', (req, res) => {
  if (!req.session.managerUnlocked) return res.json({ defaultPin: false });
  const row = db.prepare("SELECT value FROM settings WHERE key = 'pin_hash'").get();
  if (!row) return res.json({ defaultPin: false });
  let isDefault = false;
  try { isDefault = verifyPin('1234', row.value); } catch {}
  res.json({ defaultPin: isDefault });
});

router.post('/lock', (req, res) => {
  req.session.destroy((err) => {
    if (err) return res.status(500).json({ ok: false });
    res.clearCookie('aevum.sid');
    res.json({ ok: true });
  });
});

// ── Protected routes ──────────────────────────────────────────────────────────

router.use(requirePin);

router.get('/', (req, res) => {
  res.redirect('/manager/change-pin');
});

router.get('/change-pin', (req, res) => {
  res.sendFile(path.join(__dirname, '../../public/manager/change-pin.html'));
});

router.get('/assets/add', (req, res) => {
  res.sendFile(path.join(__dirname, '../../public/manager/add-asset.html'));
});

// Must come after /assets/add so 'add' is not matched as :id
router.get('/assets/:id', (req, res) => {
  res.sendFile(path.join(__dirname, '../../public/manager/asset-detail.html'));
});

router.post('/assets/:id/retire', (req, res) => {
  const { reason } = req.body;
  if (!reason || !reason.trim()) {
    return res.status(400).json({ error: 'reason is required' });
  }

  const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });
  if (asset.status === 'retired') {
    return res.status(400).json({ error: 'Asset is already retired' });
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE assets
      SET status = 'retired', retired_reason = ?, retired_at = CURRENT_TIMESTAMP,
          checked_out_by = NULL, checked_out_at = NULL
      WHERE id = ?
    `).run(reason.trim(), req.params.id);

    db.prepare(
      'INSERT INTO scan_events (asset_id, action, scanned_by, notes) VALUES (?, ?, ?, ?)'
    ).run(req.params.id, 'retire', 'Manager', reason.trim());
  })();

  res.json(db.prepare('SELECT * FROM assets WHERE id = ?').get(req.params.id));
});

router.post('/assets/:id/force-return', (req, res) => {
  const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });
  if (asset.status !== 'checked-out') return res.status(400).json({ error: 'Asset is not checked out' });

  db.transaction(() => {
    db.prepare(
      'INSERT INTO scan_events (asset_id, action, scanned_by, notes, job_number) VALUES (?, ?, ?, ?, ?)'
    ).run(asset.id, 'check-in', 'Manager (forced)', req.body.notes || 'Force returned by manager', asset.job_number || null);

    db.prepare(`
      UPDATE assets
      SET status = 'available', checked_out_by = NULL, checked_out_at = NULL,
          job_number = NULL, location = NULL, expected_return = NULL
      WHERE id = ?
    `).run(asset.id);
  })();

  res.json(db.prepare('SELECT * FROM assets WHERE id = ?').get(req.params.id));
});

router.get('/types', (req, res) => {
  res.sendFile(path.join(__dirname, '../../public/manager/types.html'));
});

router.get('/retired', (req, res) => {
  res.sendFile(path.join(__dirname, '../../public/manager/retired.html'));
});

router.post('/change-pin', (req, res) => {
  const { pin } = req.body;
  if (!pin || !/^\d{4}$/.test(pin)) {
    return res.status(400).json({ ok: false, error: 'PIN must be exactly 4 digits' });
  }
  db.prepare("UPDATE settings SET value = ? WHERE key = 'pin_hash'").run(hashPin(pin));
  res.json({ ok: true });
});

router.get('/reset', (req, res) => {
  res.sendFile(path.join(__dirname, '../../public/manager/reset.html'));
});

router.post('/reset', (req, res) => {
  const { confirm, pin } = req.body;
  if (confirm !== 'RESET') {
    return res.status(400).json({ ok: false, error: 'Type RESET to confirm' });
  }
  // Require PIN re-entry for destructive operations
  if (!pin || !/^\d{4}$/.test(pin)) {
    return res.status(400).json({ ok: false, error: 'PIN is required to reset' });
  }
  const row = db.prepare("SELECT value FROM settings WHERE key = 'pin_hash'").get();
  if (!row) return res.status(500).json({ ok: false });
  let valid = false;
  try { valid = verifyPin(pin, row.value); } catch {}
  if (!valid) return res.status(401).json({ ok: false, error: 'Incorrect PIN' });

  db.transaction(() => {
    db.prepare('DELETE FROM scan_events').run();
    db.prepare('DELETE FROM assets').run();
    db.prepare('DELETE FROM workers').run();
  })();
  res.json({ ok: true });
});

module.exports = router;
