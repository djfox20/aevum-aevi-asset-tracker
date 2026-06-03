// ── Aevum Aevi — Asset Tracking Server ──────────────────────────────────────
//
//  Startup sequence:
//    1. Open SQLite database (creates schema + seeds if first run)
//    2. Mount Express app with all routes
//    3. Listen on PORT (default 3000)
//
//  Public page routes (no PIN required):
//    GET  /                        → redirect to /dashboard
//    GET  /dashboard               → asset overview table
//    GET  /activity                → full scan event history timeline
//    GET  /report                  → asset utilisation and people stats
//    GET  /scan/:tagId             → NFC scan page for a single asset
//    POST /scan/:tagId/action      → check-out / check-in an asset
//
//  Manager routes (PIN required except /login and /unlock):
//    GET  /manager/login           → PIN entry screen
//    POST /manager/unlock          → verify PIN, set 8-hour session
//    POST /manager/lock            → clear session
//    GET  /manager/change-pin      → change PIN page
//    POST /manager/change-pin      → update hashed PIN
//    GET  /manager/assets/add      → add new asset page
//    GET  /manager/assets/:id      → asset detail + scan history
//    POST /manager/assets/:id/retire → retire an asset (requires PIN session)
//    GET  /manager/types           → manage asset types page
//    GET  /manager/retired         → view all retired/decommissioned assets
//
//  API routes:
//    GET    /api/assets            → list all active (non-retired) assets
//    POST   /api/assets            → create an asset
//    GET    /api/assets/retired    → list all retired assets
//    GET    /api/assets/tag/:tagId → get asset by NFC tag ID
//    GET    /api/assets/:id        → get asset by ID
//    PATCH  /api/assets/:id        → update asset fields
//    (DELETE intentionally removed — use retire instead)
//    GET    /api/assets/types      → list all asset types (with asset count)
//    POST   /api/assets/types      → create an asset type
//    PATCH  /api/assets/types/:id  → update an asset type
//    GET    /api/session           → returns { managerUnlocked: bool }
//    GET    /api/report            → aggregated utilisation and people stats
//    GET    /api/scans             → all scan events (joined with asset name)
//    POST   /api/scans             → log a scan event
//    GET    /api/scans/asset/:id   → scan history for an asset
// ────────────────────────────────────────────────────────────────────────────

const app  = require('./src/app');   // also requires src/db/database → init runs here
const db   = require('./src/db/database');
const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.log('');
  console.log('  Aevum Aevi');
  console.log(`  Running  →  http://localhost:${PORT}`);
  console.log(`  Dashboard →  http://localhost:${PORT}/dashboard`);
  console.log('');
});

// ── Graceful shutdown ────────────────────────────────────────────────────────

function shutdown(signal) {
  console.log(`\n  ${signal} received — shutting down...`);
  server.close(() => {
    db.close();
    console.log('  Database closed. Goodbye.\n');
    process.exit(0);
  });
  // Force exit after 5s if connections hang
  setTimeout(() => process.exit(1), 5000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
