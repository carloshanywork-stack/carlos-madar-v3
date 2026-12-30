import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSyntheticOriginalReader } from '../server/integrations/v3/files/approved-original-reader.mjs';
import { createSyntheticDraftStore } from '../server/integrations/v3/files/local-draft-store.mjs';
import { createPhaseFileReader } from '../server/integrations/v3/files/v2-file-reader.mjs';
import { createPhaseFileOperations } from '../server/integrations/v3/files/file-publication.mjs';
import { mountPhaseFileRoutes } from '../server/integrations/v3/files/phase-file-routes.mjs';
import { assertUpdatePhaseTestRuntime } from '../server/config/update-phase-paths.js';
import { loadPhasePhoto } from '../web-v3/assets/phase-file-availability.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const scratchParent = fileURLToPath(new URL('./', import.meta.url));
async function fixture() {
  const root = await mkdtemp(join(scratchParent, '.scratch-'));
  const originals = join(root, 'originals'), draftRoot = join(root, 'local');
  await mkdir(originals); await mkdir(draftRoot);
  const bytes = Buffer.from('synthetic original');
  await mkdir(join(originals, 'photos'));
  await writeFile(join(originals, 'photos', 'one.jpg'), bytes);
  const source = createSyntheticOriginalReader(originals, { 'photos/one.jpg': hash(bytes) });
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,role TEXT,active INTEGER,deleted_at TEXT);
    CREATE TABLE maintenance_orders(id INTEGER PRIMARY KEY,deleted_at TEXT);
    CREATE TABLE maintenance_cards(id INTEGER PRIMARY KEY,order_id INTEGER,deleted_at TEXT,
      before_photos_json TEXT,after_photos_json TEXT);
    CREATE TABLE maintenance_order_reps(order_id INTEGER,user_id INTEGER);
    CREATE TABLE rep_visits(id INTEGER PRIMARY KEY,card_id INTEGER,order_id INTEGER,rep_user_id INTEGER,status TEXT);
    CREATE TABLE rep_visit_photos(id INTEGER PRIMARY KEY,visit_id INTEGER,phase TEXT,stored_path TEXT);
    INSERT INTO users VALUES(1,'admin',1,NULL),(2,'rep',1,NULL),(3,'rep',1,NULL);
    INSERT INTO maintenance_orders VALUES(10,NULL);
    INSERT INTO maintenance_cards VALUES(11,10,NULL,'[]','[]');
    INSERT INTO maintenance_order_reps VALUES(10,2);
    INSERT INTO rep_visits VALUES(12,11,10,2,'completed');
    INSERT INTO rep_visit_photos VALUES(13,12,'before','photos/one.jpg'),(14,12,'after','maintenance/excluded.jpg');`);
  const reader = createPhaseFileReader(db, source);
  const drafts = createSyntheticDraftStore(draftRoot);
  const operations = createPhaseFileOperations({ reader, drafts });
  return { root, originals, draftRoot, bytes, source, db, reader, drafts, operations,
    ref: { kind: 'visit_photo', id: 13 },
    async close() { db.close(); await rm(root, { recursive: true, force: true }); } };
}
async function using(fn) { const f = await fixture(); try { await fn(f); } finally { await f.close(); } }

test('authorized reads use only the manifest and preserve source bytes', () => using(async f => {
  const first = await f.reader.read(2, f.ref), second = await f.reader.read(1, f.ref);
  assert.equal(first.fileId, second.fileId);
  assert.equal(first.sha256, hash(f.bytes));
  assert.deepEqual(first.bytes, f.bytes);
  assert.equal(f.reader.describe(1, { kind: 'visit_photo', id: 14 }).availability, 'unavailable_in_update_phase');
  await assert.rejects(f.reader.read(1, { kind: 'visit_photo', id: 14 }), { code: 'FILE_UNAVAILABLE_IN_UPDATE_PHASE' });
  await assert.rejects(f.reader.read(3, f.ref), { code: 'FORBIDDEN' });
  f.db.exec('DELETE FROM maintenance_order_reps WHERE user_id=2');
  await assert.rejects(f.reader.read(2, f.ref), { code: 'FORBIDDEN' });
  assert.deepEqual(await readFile(join(f.originals, 'photos/one.jpg')), f.bytes);
}));

test('traversal, symlinks, unlisted and damaged originals fail closed', () => using(async f => {
  for (const key of ['../outside', '/etc/passwd', 'photos/../one.jpg', 'photos\\one.jpg'])
    await assert.rejects(f.source.read(key), { code: 'UNSAFE_FILE_PATH' });
  await assert.rejects(f.source.read('other.jpg'), { code: 'FILE_UNAVAILABLE_IN_UPDATE_PHASE' });
  await writeFile(join(f.originals, 'outside'), 'outside');
  await symlink(join(f.originals, 'outside'), join(f.originals, 'photos', 'link.jpg'));
  const links = createSyntheticOriginalReader(f.originals, { 'photos/link.jpg': hash('outside') });
  await assert.rejects(links.read('photos/link.jpg'), { code: 'UNSAFE_FILE_PATH' });
  await writeFile(join(f.originals, 'photos/one.jpg'), 'damaged');
  await assert.rejects(f.source.read('photos/one.jpg'), { code: 'FILE_INTEGRITY_FAILED' });
}));

test('local upload, read, discard and retry never change the original', () => using(async f => {
  const id = randomUUID(), draft = Buffer.from('synthetic draft');
  const entry = await f.operations.prepare(2, id, f.ref, draft);
  assert.equal(entry.draftSha256, hash(draft));
  assert.deepEqual(await f.operations.readDraft(2, id), draft);
  await assert.rejects(f.operations.readDraft(3, id), { code: 'FORBIDDEN' });
  await assert.rejects(f.operations.publish(2, id), { code: 'PUBLICATION_DISABLED' });
  assert.deepEqual(await f.operations.discard(2, id), { state: 'discarded' });
  assert.deepEqual(await f.operations.recover(2, id), { state: 'discarded' });
  await assert.rejects(f.operations.readDraft(2, id), { code: 'OPERATION_FINISHED' });
  assert.deepEqual(await readdir(join(f.draftRoot, 'drafts', id)), []);
  assert.deepEqual(await readFile(join(f.originals, 'photos/one.jpg')), f.bytes);
}));

test('duplicate operations cannot replace a draft or delete an original', () => using(async f => {
  const id = randomUUID(), draft = Buffer.from('first');
  await f.operations.prepare(1, id, f.ref, draft);
  await f.operations.prepare(1, id, f.ref, draft);
  await assert.rejects(f.operations.prepare(1, id, f.ref, Buffer.from('second')), /DRAFT_CONFLICT/);
  assert.deepEqual(await f.operations.readDraft(1, id), draft);
  await assert.rejects(f.drafts.removeBlob('../escape', hash(draft)), /INVALID_OPERATION/);
  await assert.rejects(f.drafts.removeBlob(id, '../escape'), /INVALID_DIGEST/);
  assert.deepEqual(await readFile(join(f.originals, 'photos/one.jpg')), f.bytes);
}));

test('a tampered draft cannot be read or removed automatically', () => using(async f => {
  const id = randomUUID(), draft = Buffer.from('draft');
  await f.operations.prepare(1, id, f.ref, draft);
  await writeFile(join(f.draftRoot, 'drafts', id, hash(draft)), 'tampered');
  await assert.rejects(f.operations.readDraft(1, id), /DRAFT_INTEGRITY_FAILED/);
  await assert.rejects(f.operations.discard(1, id), /DRAFT_INTEGRITY_FAILED/);
  assert.deepEqual(await readFile(join(f.originals, 'photos/one.jpg')), f.bytes);
}));

test('draft storage refuses symlink directories and never follows them', () => using(async f => {
  await symlink(f.originals, join(f.draftRoot, 'drafts'));
  await assert.rejects(f.operations.prepare(1, randomUUID(), f.ref, Buffer.from('x')), /UNSAFE_FILE_PATH/);
  assert.deepEqual(await readFile(join(f.originals, 'photos/one.jpg')), f.bytes);
}));

test('unavailable UI photos never request V2 or a raw path', async () => {
  const calls = [];
  await assert.rejects(loadPhasePhoto(14, async path => {
    calls.push(path); return { availability: 'unavailable_in_update_phase' };
  }, async path => { calls.push(path); }), /FILE_UNAVAILABLE_IN_UPDATE_PHASE/);
  assert.deepEqual(calls, ['/api/v3/update-phase/files/visit_photo/14']);
  const response = { ok: true };
  assert.equal(await loadPhasePhoto(13, async () => ({ availability: 'available' }),
    async path => { assert.equal(path, '/api/v3/update-phase/files/visit_photo/13/content'); return response; }), response);
});

test('card photo references expose status without physical paths and restrict access', () => using(async f => {
  f.db.prepare('UPDATE maintenance_cards SET before_photos_json=? WHERE id=11')
    .run(JSON.stringify(['photos/one.jpg', 'maintenance/excluded.jpg']));
  const photos = f.reader.listCardPhotos(1, 11);
  assert.equal(photos.length, 2);
  assert.equal(photos[0].availability, 'available');
  assert.equal(photos[1].availability, 'unavailable_in_update_phase');
  assert.equal(JSON.stringify(photos).includes('photos/one.jpg'), false);
  assert.deepEqual((await f.reader.read(1, photos[0].reference)).bytes, f.bytes);
  assert.throws(() => f.reader.listCardPhotos(2, 11), { code: 'FORBIDDEN' });
}));

test('route handlers deny unauthenticated reads without starting a service', () => using(async f => {
  const handlers = new Map();
  const router = { use() {}, get(path, handler) { handlers.set('GET ' + path, handler); },
    post(path, handler) { handlers.set('POST ' + path, handler); },
    delete(path, handler) { handlers.set('DELETE ' + path, handler); } };
  mountPhaseFileRoutes(router, () => {}, f.reader, f.operations);
  const response = { statusCode: 200, set() { return this; }, status(n) { this.statusCode=n; return this; },
    json(body) { this.body=body; return this; } };
  await handlers.get('GET /update-phase/files/visit_photo/:id')(
    { params: { id: '13' } }, response, error => { throw error; });
  assert.equal(response.statusCode, 401);
  assert.equal(response.body.error, 'UNAUTHENTICATED');
  assert.throws(() => assertUpdatePhaseTestRuntime(), /Update Phase runtime is disabled/);
}));
