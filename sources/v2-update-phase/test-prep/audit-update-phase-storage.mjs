import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { phasePrivate, readPhaseDatabaseBytes, resolvePhaseStorage, deserializePhaseDatabase } from '../server/config/update-phase-paths.js';
import { openPhaseFileReader } from '../server/integrations/v3/files/v2-file-reader.mjs';
import { createPhaseOriginalReader } from '../server/integrations/v3/files/approved-original-reader.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(readFileSync(join(phasePrivate, 'storage-copy-01.json'), 'utf8'));
const root = resolvePhaseStorage(), reader = createPhaseOriginalReader();
const before = ['snapshot','work'].map(which => hash(readPhaseDatabaseBytes(which)));
let directories = 0, symlinks = 0, other = 0;
const found = new Set(), pending = [''];
while (pending.length) {
  const relative = pending.pop();
  for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
    const key = relative ? relative + '/' + entry.name : entry.name;
    if (entry.isSymbolicLink()) { symlinks++; continue; }
    if (entry.isDirectory()) { directories++; pending.push(key); continue; }
    if (entry.isFile()) found.add(key); else other++;
  }
}
let verified = 0, failed = 0;
for (const key of Object.keys(manifest.files)) {
  try { await reader.read(key); verified++; } catch { failed++; }
}
const missing = Object.keys(manifest.files).filter(key => !found.has(key)).length;
const unlisted = [...found].filter(key => !Object.hasOwn(manifest.files, key)).length;
const db = new DatabaseSync(':memory:');
let references = 0, available = 0, unavailable = 0, invalid = 0, tables = 0;
let metadataProbe = 'no_eligible_reference';
try {
  deserializePhaseDatabase(db, 'work');
  tables = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n;
  function check(key) {
    if (typeof key !== 'string' || !key) return;
    references++;
    try { if (reader.availability(key.replaceAll('\\', '/')) === 'available') available++; else unavailable++; }
    catch { invalid++; }
  }
  for (const row of db.prepare('SELECT before_photos_json,after_photos_json FROM maintenance_cards').iterate()) {
    for (const value of [row.before_photos_json, row.after_photos_json]) {
      try { const paths = JSON.parse(value || '[]'); if (Array.isArray(paths)) paths.forEach(check); } catch { invalid++; }
    }
  }
  for (const row of db.prepare('SELECT stored_path FROM rep_visit_photos').iterate()) check(row.stored_path);
  const admin = db.prepare("SELECT id FROM users WHERE role='admin' AND active=1 AND deleted_at IS NULL LIMIT 1").get();
  const photo = db.prepare(`SELECT p.id FROM rep_visit_photos p JOIN rep_visits v ON v.id=p.visit_id
    JOIN maintenance_cards c ON c.id=v.card_id JOIN maintenance_orders o ON o.id=v.order_id
    WHERE v.status='completed' AND c.deleted_at IS NULL AND o.deleted_at IS NULL LIMIT 1`).get();
  if (admin && photo) {
    const reader = openPhaseFileReader('work');
    try { metadataProbe = reader.describe(admin.id, { kind: 'visit_photo', id: photo.id }).availability; }
    finally { reader.close(); }
  }

} finally { db.close(); }
const after = ['snapshot','work'].map(which => hash(readPhaseDatabaseBytes(which)));
const result = { files: found.size, directories, manifestFiles: Object.keys(manifest.files).length,
  manifestDirectories: manifest.directories, verified, failed, missing, unlisted, symlinks, other,
  metadataProbe, databaseHashesUnchanged: before.every((value, i) => value === after[i]), applicationTables: tables,
  photoReferences: { total: references, available, unavailable, invalid } };
console.log(JSON.stringify(result, null, 2));
if (failed || missing || unlisted || symlinks || other || directories !== manifest.directories
    || !result.databaseHashesUnchanged) process.exitCode = 1;
