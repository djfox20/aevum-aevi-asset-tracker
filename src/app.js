const express     = require('express');
const session     = require('express-session');
const helmet      = require('helmet');
const compression = require('compression');
const morgan      = require('morgan');
const path        = require('path');
const db          = require('./db/database');

const SqliteStore = require('better-sqlite3-session-store')(session);

const app = express();

// ── Production-readiness ─────────────────────────────────────────────────────

const isProd = process.env.NODE_ENV === 'production';

if (isProd && !process.env.SESSION_SECRET) {
  console.error('\n  FATAL: SESSION_SECRET environment variable is required in production.\n');
  process.exit(1);
}

if (isProd) {
  app.set('trust proxy', 1);
}

app.use(helmet({
  contentSecurityPolicy: false, // Would break inline scripts in HTML pages
}));

app.use(compression());
app.use(morgan(isProd ? 'combined' : 'dev'));

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use(session({
  name:              'aevum.sid',
  secret:            process.env.SESSION_SECRET || 'aevum-aevi-dev-secret-change-in-production',
  resave:            false,
  saveUninitialized: false,
  store: new SqliteStore({
    client: db,
    expired: { clear: true, intervalMs: 15 * 60 * 1000 }, // purge expired every 15 min
  }),
  cookie: {
    maxAge:   8 * 60 * 60 * 1000, // 8 hours
    httpOnly: true,
    sameSite: 'lax',
    secure:   isProd,
  },
}));

app.use(express.static(path.join(__dirname, '../public'), {
  maxAge: isProd ? '1d' : 0,
  etag: true,
}));

// ── Manager routes (PIN-gated) ────────────────────────────────────────────────

app.use('/manager', require('./routes/manager'));

// ── Public page routes ────────────────────────────────────────────────────────

app.get('/', (req, res) => res.redirect('/dashboard'));

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/dashboard.html'));
});

app.get('/scan/:tagId', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/scan.html'));
});

app.get('/activity', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/activity.html'));
});

app.get('/report', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/report.html'));
});

// POST /scan/:tagId/action
// Body: { action, scanned_by, job_number?, location?, notes? }
app.post('/scan/:tagId/action', (req, res) => {
  const { tagId } = req.params;
  const { action, scanned_by, job_number, location, notes, expected_return } = req.body;

  const VALID_ACTIONS = ['check-out', 'check-in', 'verify'];
  if (!action || !VALID_ACTIONS.includes(action)) {
    return res.status(400).json({ error: `action must be one of: ${VALID_ACTIONS.join(', ')}` });
  }

  if (action === 'check-out' && !scanned_by?.trim()) {
    return res.status(400).json({ error: 'scanned_by is required for check-out' });
  }

  const MAX_FIELD_LEN = 500;
  for (const [field, value] of [['scanned_by', scanned_by], ['job_number', job_number], ['notes', notes], ['expected_return', expected_return]]) {
    if (value && String(value).length > MAX_FIELD_LEN) {
      return res.status(400).json({ error: `${field} must be 500 characters or fewer` });
    }
  }

  const asset = db.prepare('SELECT * FROM assets WHERE tag_id = ?').get(tagId);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });

  const run = db.transaction(() => {
    if (action === 'check-out') {
      const result = db.prepare(`
        UPDATE assets
        SET status = 'checked-out', checked_out_by = ?, checked_out_at = CURRENT_TIMESTAMP,
            job_number = ?, location = ?, expected_return = ?
        WHERE id = ? AND status = 'available'
      `).run(scanned_by || null, job_number || null, location || null, expected_return || null, asset.id);
      if (result.changes === 0) throw Object.assign(new Error('conflict'), { status: 409 });
    } else if (action === 'check-in') {
      db.prepare(`
        UPDATE assets
        SET status = 'available', checked_out_by = NULL, checked_out_at = NULL,
            job_number = NULL, location = NULL, expected_return = NULL
        WHERE id = ?
      `).run(asset.id);
    }

    const { lastInsertRowid } = db.prepare(
      'INSERT INTO scan_events (asset_id, action, scanned_by, notes, job_number) VALUES (?, ?, ?, ?, ?)'
    ).run(asset.id, action, scanned_by || null, notes || null, job_number || null);

    return lastInsertRowid;
  });

  let eventId;
  try {
    eventId = run();
  } catch (err) {
    if (err.status === 409) return res.status(409).json({ error: 'Asset is already checked out by someone else.' });
    throw err;
  }

  const event   = db.prepare('SELECT * FROM scan_events WHERE id = ?').get(eventId);
  const updated = db.prepare(`
    SELECT a.id, a.name, a.tag_id, a.category, a.asset_type_id, a.location,
           a.status, a.checked_out_by, a.checked_out_at, a.expected_return,
           a.notes, a.created_at, a.job_number, a.retired_reason, a.retired_at,
           a.photo_url, t.name AS type_name, t.size AS type_size, t.category AS type_category
    FROM assets a
    LEFT JOIN asset_types t ON t.id = a.asset_type_id
    WHERE a.id = ?
  `).get(asset.id);

  res.status(201).json({ asset: updated, event });
});

// ── API routes ────────────────────────────────────────────────────────────────

app.use('/api/assets',  require('./routes/assets'));
app.use('/api/scans',   require('./routes/scans'));
app.use('/api/report',  require('./routes/report'));
app.use('/api/workers', require('./routes/workers'));

// ── Session status (used by dashboard to conditionally show manager controls) ─

app.get('/api/session', (req, res) => {
  res.json({ managerUnlocked: !!req.session.managerUnlocked });
});

// ── Health check ──────────────────────────────────────────────────────────────

app.get('/health', (req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'error', message: 'Database unreachable' });
  }
});

// ── 404 handler ──────────────────────────────────────────────────────────────

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ── Global error handler ─────────────────────────────────────────────────────

app.use((err, req, res, next) => {
  console.error('[ERROR]', err.stack || err);
  res.status(err.status || 500).json({ error: 'Internal server error' });
});

module.exports = app;
