#!/usr/bin/env node
// Nightly backup: SQLite VACUUM INTO -> gzip -> BACKUP_DIR, keep the newest 7.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { DatabaseSync } = require('node:sqlite');
const paths = require('../lib/paths');

const KEEP = 7;
const WARN_BYTES = 3 * 1024 ** 3;

function runBackup({ dbPath = paths.DB_PATH, backupDir = paths.BACKUP_DIR, now = new Date() } = {}) {
  if (!fs.existsSync(dbPath)) throw new Error(`database not found at ${dbPath} (is the external drive mounted?)`);
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const tmp = path.join(backupDir, `rts-${stamp}.db.tmp`);
  const out = path.join(backupDir, `rts-${stamp}.db.gz`);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try { db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`); } finally { db.close(); }
  fs.writeFileSync(out, zlib.gzipSync(fs.readFileSync(tmp)));
  fs.rmSync(tmp);

  const all = fs.readdirSync(backupDir).filter(f => /^rts-.*\.db\.gz$/.test(f)).sort();
  for (const old of all.slice(0, -KEEP)) fs.rmSync(path.join(backupDir, old));
  const kept = all.slice(-KEEP);
  const totalBytes = kept.reduce((n, f) => n + fs.statSync(path.join(backupDir, f)).size, 0);
  return { file: out, kept: kept.length, totalBytes, warn: totalBytes > WARN_BYTES };
}

if (require.main === module) {
  const ts = () => new Date().toISOString();
  try {
    const r = runBackup();
    console.log(`${ts()} backup ok: ${r.file} (${r.kept} kept, ${(r.totalBytes / 1048576).toFixed(2)} MB total)`);
    if (r.warn) console.log(`${ts()} WARNING: backups exceed 3 GB on the internal drive`);
  } catch (e) {
    console.log(`${ts()} BACKUP FAILED: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { runBackup };
