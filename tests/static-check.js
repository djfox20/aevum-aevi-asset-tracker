const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

const requiredFiles = [
  'index.js',
  'src/app.js',
  'src/db/database.js',
  'src/routes/assets.js',
  'src/routes/manager.js',
  'src/routes/report.js',
  'src/routes/scans.js',
  'src/routes/workers.js',
  'public/dashboard.html',
  'public/scan.html',
  'public/activity.html',
  'public/report.html',
  'README.md',
  '.env.example',
];

for (const file of requiredFiles) {
  assert.ok(fs.existsSync(path.join(root, file)), `Missing required file: ${file}`);
}

const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.equal(packageJson.name, 'aevum-aevi-asset-tracker');
assert.equal(packageJson.license, 'MIT');
assert.ok(packageJson.scripts.start);
assert.ok(packageJson.dependencies.express);
assert.ok(packageJson.dependencies['better-sqlite3']);

console.log('Static project check passed.');
