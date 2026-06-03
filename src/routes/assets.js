const express = require('express');
const path    = require('path');
const fs      = require('fs');
const multer  = require('multer');
const router  = express.Router();
const db      = require('../db/database');

// Reusable SELECT with type join — job_number is included via a.*
const ASSET_SELECT = `
  SELECT a.id, a.name, a.tag_id, a.category, a.asset_type_id, a.location,
         a.status, a.checked_out_by, a.checked_out_at, a.expected_return,
         a.notes, a.created_at, a.job_number, a.retired_reason, a.retired_at,
         a.photo_url, t.name AS type_name, t.size AS type_size, t.category AS type_category
  FROM assets a
  LEFT JOIN asset_types t ON t.id = a.asset_type_id
`;

// ── Auth middleware ────────────────────────────────────────────────────────────

function requireManager(req, res, next) {
  if (req.session.managerUnlocked) return next();
  res.status(401).json({ error: 'Manager PIN required' });
}

// ── Photo upload ──────────────────────────────────────────────────────────────

const uploadsDir = path.join(__dirname, '../../public/uploads/assets');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename:    (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `asset-${req.params.id}-${Date.now()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
    if (allowed.has(ext) && /^image\//.test(file.mimetype)) cb(null, true);
    else cb(new Error('Images only (.jpg, .png, .gif, .webp)'));
  },
});

// List all active (non-retired) assets
router.get('/', (req, res) => {
  const assets = db.prepare(`${ASSET_SELECT} WHERE a.status != 'retired' ORDER BY a.created_at DESC`).all();
  res.json(assets);
});

// List all retired assets
router.get('/retired', (req, res) => {
  const assets = db.prepare(`${ASSET_SELECT} WHERE a.status = 'retired' ORDER BY a.retired_at DESC`).all();
  res.json(assets);
});

// List all asset types (with active asset count)
router.get('/types', (req, res) => {
  const types = db.prepare(`
    SELECT t.*, COUNT(a.id) AS asset_count
    FROM asset_types t
    LEFT JOIN assets a ON a.asset_type_id = t.id AND a.status != 'retired'
    GROUP BY t.id
    ORDER BY t.name, t.size
  `).all();
  res.json(types);
});

// Create asset type
router.post('/types', requireManager, (req, res) => {
  const { name, size, description, category } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'name is required' });
  const result = db.prepare(
    'INSERT INTO asset_types (name, size, description, category) VALUES (?, ?, ?, ?)'
  ).run(name.trim(), size?.trim() || null, description?.trim() || null, category?.trim() || null);
  const type = db.prepare('SELECT * FROM asset_types WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json(type);
});

// Update asset type
router.patch('/types/:id', requireManager, (req, res) => {
  const type = db.prepare('SELECT * FROM asset_types WHERE id = ?').get(req.params.id);
  if (!type) return res.status(404).json({ error: 'Type not found' });
  const { name, size, description, category } = req.body;
  if (name !== undefined && !name.trim()) return res.status(400).json({ error: 'name cannot be empty' });
  db.prepare('UPDATE asset_types SET name = ?, size = ?, description = ?, category = ? WHERE id = ?').run(
    name !== undefined ? name.trim() : type.name,
    size !== undefined ? (size.trim() || null) : type.size,
    description !== undefined ? (description.trim() || null) : type.description,
    category !== undefined ? (category.trim() || null) : type.category,
    req.params.id
  );
  res.json(db.prepare('SELECT * FROM asset_types WHERE id = ?').get(req.params.id));
});

// Get asset by NFC tag ID
router.get('/tag/:tagId', (req, res) => {
  const asset = db.prepare(`${ASSET_SELECT} WHERE a.tag_id = ?`).get(req.params.tagId);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });
  res.json(asset);
});

// Get single asset
router.get('/:id', (req, res) => {
  const asset = db.prepare(`${ASSET_SELECT} WHERE a.id = ?`).get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });
  res.json(asset);
});

// Auto-generate the next sequential AAV-XXXX tag ID
function generateTagId() {
  const row = db.prepare(
    "SELECT tag_id FROM assets WHERE tag_id LIKE 'AAV-%' ORDER BY CAST(SUBSTR(tag_id, 5) AS INTEGER) DESC LIMIT 1"
  ).get();
  if (!row) return 'AAV-0001';
  const match = row.tag_id.match(/^AAV-(\d+)$/);
  const next = match ? parseInt(match[1], 10) + 1 : 1;
  return `AAV-${String(next).padStart(4, '0')}`;
}

// Create asset
router.post('/', requireManager, (req, res) => {
  const { name, category, asset_type_id, location, notes } = req.body;
  let tag_id = req.body.tag_id?.trim() || null;

  if (!name) return res.status(400).json({ error: 'name is required' });

  // Auto-generate tag ID if not provided
  if (!tag_id) {
    tag_id = generateTagId();
  } else {
    // Custom tag_id provided — check for conflicts
    const conflict = db.prepare("SELECT id, status FROM assets WHERE tag_id = ?").get(tag_id);
    if (conflict) {
      if (conflict.status === 'retired') {
        db.prepare("UPDATE assets SET tag_id = NULL WHERE id = ?").run(conflict.id);
      } else {
        return res.status(409).json({ error: 'UNIQUE constraint failed: tag already in use by an active asset' });
      }
    }
  }

  const result = db.prepare(
    'INSERT INTO assets (name, tag_id, category, asset_type_id, location, notes) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(name, tag_id, category || null, asset_type_id || null, location || null, notes || null);

  const asset = db.prepare(`${ASSET_SELECT} WHERE a.id = ?`).get(result.lastInsertRowid);
  res.status(201).json(asset);
});

// Update asset
router.patch('/:id', requireManager, (req, res) => {
  const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });

  // Only safe fields accepted here. Status transitions happen via
  // POST /scan/:tagId/action (check-out/in) and POST /manager/assets/:id/retire.
  const { name, tag_id, category, asset_type_id, location, notes } = req.body;

  if (tag_id !== undefined && tag_id !== asset.tag_id) {
    const conflict = db.prepare('SELECT id FROM assets WHERE tag_id = ? AND id != ?').get(tag_id, req.params.id);
    if (conflict) return res.status(409).json({ error: 'Tag ID already in use' });
  }

  db.prepare(`
    UPDATE assets
    SET name = ?, tag_id = ?, category = ?, asset_type_id = ?, location = ?, notes = ?
    WHERE id = ?
  `).run(
    name          ?? asset.name,
    tag_id        ?? asset.tag_id,
    category      ?? asset.category,
    asset_type_id ?? asset.asset_type_id,
    location      ?? asset.location,
    notes         ?? asset.notes,
    req.params.id
  );

  res.json(db.prepare(`${ASSET_SELECT} WHERE a.id = ?`).get(req.params.id));
});

// Photo upload
router.post('/:id/photo', requireManager, upload.single('photo'), (req, res) => {
  const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  // Delete old photo file if it exists
  if (asset.photo_url) {
    const oldPath = path.join(__dirname, '../../public', asset.photo_url);
    fs.unlink(oldPath, () => {}); // ignore errors (file may already be gone)
  }

  const photoUrl = `/uploads/assets/${req.file.filename}`;
  db.prepare('UPDATE assets SET photo_url = ? WHERE id = ?').run(photoUrl, req.params.id);
  res.json({ photo_url: photoUrl });
});

// DELETE intentionally removed — use retirement via /manager/assets/:id/retire instead

module.exports = router;
