import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, writeFile, readFile, rm, symlink, chmod, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { fixture } from './maintenance-fixture.mjs';
import { findRepVisitCard } from '../server/modules/rep/visit-card-access.js';
import { requireVisitOwner } from '../server/modules/rep/assignment-access.js';
import { normalizeVisitInput } from '../server/modules/rep/visit-input.js';
import { migrateRepVisitUploadJournal } from '../server/database/rep-visit-upload-migration.js';

const work = fileURLToPath(new URL('../../', import.meta.url));
const project = join(work, 'madar-v2');
const require = createRequire(join(work, 'update-phase-offline', 'package.json'));
const sharp = require('sharp');
const root = await mkdtemp(join(work, 'visit-image-test-'));
await chmod(root, 0o700);
const status = n => error => error.status === n;
const log = name => console.log('PASS', name);
let db;
try {
  const modules = join(root, 'server', 'modules');
  await mkdir(join(modules, 'rep'), { recursive: true, mode: 0o700 });
  await writeFile(join(root, 'package.json'), '{"type":"module"}', { mode: 0o600 });
  await symlink(join(work, 'update-phase-offline', 'node_modules'), join(root, 'node_modules'), 'dir');
  for (const file of ['http.js', 'upload.js', 'rep/visit-upload-journal.js']) {
    await copyFile(join(project, 'server', 'modules', file), join(modules, file));
  }
  await copyFile(new URL('./visit-image-test-storage.mjs', import.meta.url), join(modules, 'storage.js'));
  const source = await readFile(join(project, 'server/modules/rep/service.js'), 'utf8');
  const start = source.indexOf('async function prepareVisitImage(');
  const end = source.indexOf('function visitResult(', start);
  assert.ok(start >= 0 && end > start);
  const isolated = "import {createHash} from 'node:crypto';\nimport {createReadStream} from 'node:fs';\nimport {readFile} from 'node:fs/promises';\nimport {HttpError} from '../http.js';\nimport {compressFieldImage} from '../upload.js';\n" + source.slice(start, end) + '\nexport {prepareVisitImage, visitPhotoFiles};\n';
  await writeFile(join(modules, 'rep/visit-photo-input.mjs'), isolated, { mode: 0o600 });
  const load = path => import(pathToFileURL(join(modules, path)).href);
  const input = await load('rep/visit-photo-input.mjs');
  const upload = await load('upload.js');
  const journal = await load('rep/visit-upload-journal.js');
  const storage = await load('storage.js');
  const storageRoot = join(root, 'synthetic-files');
  await mkdir(storageRoot, { mode: 0o700 });
  storage.configureTestStorage(storageRoot);
  assert.equal((await stat(root)).mode & 0o777, 0o700);

  const pixels = Buffer.alloc(64 * 64 * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 73 + (i >> 4) * 19) & 255;
  const image = () => sharp(pixels, { raw: { width: 64, height: 64, channels: 3 } });
  const jpeg = await image().jpeg({ quality: 82 }).toBuffer();
  const webp = await image().webp({ lossless: true }).toBuffer();
  for (const [format, bytes, extension] of [['JPEG', jpeg, 'jpg'], ['WebP', webp, 'webp']]) {
    const result = await input.prepareVisitImage({ buffer: bytes }, 'before');
    assert.equal(result.extension, extension);
    assert.deepEqual(result.buffer, bytes);
    log(format + ' accepted; original bytes preserved');
    await assert.rejects(input.prepareVisitImage({ buffer: bytes.subarray(0, Math.floor(bytes.length / 2)) }, 'before'), status(400));
    log(format + ' truncated half rejected');
  }
  for (const bytes of [Buffer.from('synthetic corrupt image'), await image().png().toBuffer(), Buffer.alloc(0)]) {
    await assert.rejects(input.prepareVisitImage({ buffer: bytes }, 'before'), status(400));
  }
  log('corrupt, unsupported PNG and empty rejected');
  // Decoder tolerance at the end of a file is recorded separately from hard failures.
  for (const [format, bytes] of [['JPEG', jpeg], ['WebP', webp]]) {
    try {
      await input.prepareVisitImage({ buffer: bytes.subarray(0, bytes.length - 2) }, 'before');
      console.log('OBSERVED', format, 'accepted after removing final 2 bytes');
    } catch (error) {
      assert.equal(error.status, 400);
      console.log('OBSERVED', format, 'rejected after removing final 2 bytes');
    }
  }
  assert.deepEqual(input.visitPhotoFiles({ beforePhoto: [{buffer:jpeg}] }, 'before'), [{buffer:jpeg}]);
  assert.equal(input.visitPhotoFiles({ afterPhotos: [{buffer:webp}] }, 'after').length, 1);
  log('singular and plural photo fields');

  const incoming = join(root, 'incoming');
  await mkdir(incoming, { mode: 0o700 });
  const middleware = upload.diskUploadMany({
    maxBytes: 3 * 1024 * 1024, files: 50, extensions: ['.jpg', '.jpeg', '.webp'],
    destination: () => incoming,
  }).any();
  async function multipart(parts) {
    const boundary = 'synthetic-boundary-08';
    const chunks = [];
    for (const part of parts) {
      chunks.push(Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="' + part.field +
        '"; filename="' + part.name + '"\r\nContent-Type: ' + part.mime + '\r\n\r\n'),
      part.bytes, Buffer.from('\r\n'));
    }
    chunks.push(Buffer.from('--' + boundary + '--\r\n'));
    const body = Buffer.concat(chunks);
    const req = Readable.from([body]);
    req.method = 'POST';
    req.headers = { 'content-type': 'multipart/form-data; boundary=' + boundary, 'content-length': String(body.length) };
    await new Promise((resolve, reject) => middleware(req, {}, error => error ? reject(error) : resolve()));
    return req.files;
  }
  const received = await multipart([
    { field: 'beforePhoto', name: 'synthetic.jpg', mime: 'image/jpeg', bytes: jpeg },
    { field: 'afterPhoto', name: 'synthetic.webp', mime: 'image/webp', bytes: webp },
  ]);
  assert.deepEqual(received.map(file => file.fieldname), ['beforePhoto', 'afterPhoto']);
  assert.deepEqual(await readFile(received[0].path), jpeg);
  assert.deepEqual(await readFile(received[1].path), webp);
  const mislabeled = await multipart([{ field: 'beforePhoto', name: 'legacy.jpg', mime: 'image/jpeg', bytes: webp }]);
  const detected = await input.prepareVisitImage(mislabeled[0], 'before');
  assert.equal(detected.extension, 'webp');
  assert.deepEqual(detected.buffer, webp);
  log('WebP labeled JPEG is archived with detected WebP extension and unchanged bytes');
  await assert.rejects(multipart([{ field: 'beforePhoto', name: 'bad.png', mime: 'image/png', bytes: jpeg }]), status(400));
  await assert.rejects(multipart([{ field: 'beforePhoto', name: 'large.jpg', mime: 'image/jpeg',
    bytes: Buffer.alloc(3 * 1024 * 1024 + 1) }]), error => error.code === 'LIMIT_FILE_SIZE');
  log('real multipart middleware accepts JPEG/WebP and rejects disallowed extension and oversize');

  const f = fixture();
  const dbPath = join(root, 'synthetic.sqlite');
  try {
    const cycle = await f.create();
    const cycleId = cycle.cycleId ?? cycle.data?.cycleId;
    assert.ok(cycleId, JSON.stringify(cycle));
    const published = await f.publish(cycleId);
    assert.ok(published, 'publish');
    const card = f.db.prepare('SELECT id,order_id FROM maintenance_cards LIMIT 1').get();
    assert.ok(card);
    const visit = normalizeVisitInput(f.visit(card.id));
    const rep = { id: 2, role: 'rep', assignedRegions: ['East'] };
    assert.equal(findRepVisitCard(rep, visit, f.db).card_id, card.id);
    assert.throws(() => findRepVisitCard({ ...rep, id: 3 }, visit, f.db), status(403));
    assert.throws(() => findRepVisitCard({ ...rep, assignedRegions: ['West'] }, visit, f.db), status(403));
    log('assigned representative accepted; other representative and region denied');
    const before = [{ buffer: jpeg, size: jpeg.length }];
    const after = [{ buffer: webp, size: webp.length }];
    const fingerprint = await input.visitPayloadHash(rep.id, visit, before, after);
    assert.equal(await input.visitPayloadHash(rep.id, visit, before, after), fingerprint);
    assert.notEqual(await input.visitPayloadHash(3, visit, before, after), fingerprint);
    assert.notEqual(await input.visitPayloadHash(rep.id, visit, after, before), fingerprint);
    const ownedVisit = { rep_user_id: rep.id, payload_sha256: fingerprint };
    requireVisitOwner(ownedVisit, rep.id, fingerprint);
    assert.throws(() => requireVisitOwner(ownedVisit, 3, fingerprint), status(409));
    assert.throws(() => requireVisitOwner(ownedVisit, rep.id, 'different'), status(409));
    log('payload hash binds representative, phase and original bytes');
    f.db.prepare('VACUUM INTO ?').run(dbPath);
    await chmod(dbPath, 0o600);
    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA foreign_keys=ON');
    migrateRepVisitUploadJournal(db);
    const insert = (uuid, hash) => Number(db.prepare(`INSERT INTO rep_visits(visit_uuid,rep_user_id,order_id,card_id,machine_id,
      order_code,machine_code,region_name,payload_sha256,status,captured_at,staging_path,final_path)
      VALUES(?,2,?,?,1,'MN-1001','M1','East',?,'receiving',?,'synthetic','synthetic')`)
      .run(uuid, card.order_id, card.id, hash, visit.capturedAt).lastInsertRowid);
    const visitId = insert(visit.visitUuid, fingerprint);
    const attempt = journal.beginVisitUpload(db, visitId);
    const planned = journal.planVisitFile(db, attempt, 'before', 0, 'synthetic/retry.jpg', jpeg);
    await storage.writeStorageFile(planned.stagedPath, jpeg);
    db.prepare("UPDATE rep_visit_upload_files SET state='staged' WHERE attempt_id=?").run(attempt.id);
    await storage.publishStorageFileRetained(planned.stagedPath, planned.storedPath);
    db.close(); db = undefined;
    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA foreign_keys=ON');
    assert.equal(await journal.reconcileVisitUpload(db, journal.latestVisitUpload(db, visitId)), 'rolled_back');
    await assert.rejects(storage.verifyStorageFile(planned.storedPath), e => e.code === 'ENOENT');
    log('restart after link before journal update rolls back owned publication');

    const retry = journal.beginVisitUpload(db, visitId);
    const files = [];
    for (const [phase, bytes, path] of [['before', jpeg, 'synthetic/retry.jpg'], ['after', webp, 'synthetic/retry.webp']]) {
      const prepared = await input.prepareVisitImage({ buffer: bytes }, phase);
      files.push({ phase, ...(await journal.stageAndPublishVisitFile(db, retry, phase, 0, path, prepared.buffer)) });
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const file of files) db.prepare('INSERT INTO rep_visit_photos(visit_id,phase,ordinal,stored_path,captured_at) VALUES(?,?,0,?,?)')
        .run(visitId, file.phase, file.storedPath, visit.capturedAt);
      db.prepare("UPDATE rep_visits SET status='completed' WHERE id=?").run(visitId);
      journal.commitVisitUpload(db, retry.id);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    db.close(); db = undefined;
    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA foreign_keys=ON');
    await journal.verifyCompletedVisitFiles(db, visitId);
    assert.equal(await journal.reconcileVisitUpload(db, journal.latestVisitUpload(db, visitId)), 'committed');
    await journal.verifyCompletedVisitFiles(db, visitId);
    for (const photo of db.prepare('SELECT * FROM rep_visit_photos WHERE visit_id=?').all(visitId)) {
      await journal.verifyVisitPhotoFile(db, visitId, photo.id);
      assert.deepEqual(await readFile(await storage.verifyStorageFile(photo.stored_path)), photo.phase === 'before' ? jpeg : webp);
    }
    assert.equal(db.prepare('SELECT count(*) n FROM rep_visits').get().n, 1);
    log('retry commits one visit and both byte-identical originals survive SQLite reopen');

    const collisionId = insert('00000000-0000-4000-8000-000000000001', fingerprint);
    const collision = journal.beginVisitUpload(db, collisionId);
    const existing = Buffer.from('preexisting synthetic file');
    await storage.writeStorageFile('synthetic/collision.jpg', existing);
    await assert.rejects(journal.stageAndPublishVisitFile(db, collision, 'before', 0, 'synthetic/collision.jpg', jpeg), status(409));
    assert.equal(await journal.reconcileVisitUpload(db, journal.latestVisitUpload(db, collisionId)), 'review');
    assert.deepEqual(await readFile(await storage.verifyStorageFile('synthetic/collision.jpg')), existing);
    log('destination collision preserves existing file and requires review');

    const invalidId = insert('00000000-0000-4000-8000-000000000002', fingerprint);
    const invalidAttempt = journal.beginVisitUpload(db, invalidId);
    await journal.stageAndPublishVisitFile(db, invalidAttempt, 'before', 0, 'synthetic/rollback.jpg', jpeg);
    await assert.rejects(input.prepareVisitImage({ buffer: Buffer.from('broken') }, 'after'), status(400));
    assert.equal(await journal.reconcileVisitUpload(db, journal.latestVisitUpload(db, invalidId)), 'rolled_back');
    await assert.rejects(storage.verifyStorageFile('synthetic/rollback.jpg'), error => error.code === 'ENOENT');
    assert.equal(db.prepare('SELECT count(*) n FROM rep_visit_photos WHERE visit_id=?').get(invalidId).n, 0);
    log('invalid second photo rolls back owned first publication without linking photos');

    const photo = db.prepare('SELECT * FROM rep_visit_photos WHERE visit_id=? LIMIT 1').get(visitId);
    const damaged = Buffer.from(photo.phase === 'before' ? jpeg : webp);
    damaged[damaged.length - 1] ^= 1;
    await writeFile(await storage.verifyStorageFile(photo.stored_path), damaged);
    await assert.rejects(journal.verifyCompletedVisitFiles(db, visitId), status(409));
    await assert.rejects(journal.verifyVisitPhotoFile(db, visitId, photo.id), status(409));
    log('same-size damaged committed photo detected on replay and individual read');
  } finally { f.db.close(); }
  console.log('PASS all isolated checks; storage adapter and commit orchestration are test-only');
} finally {
  db?.close();
  await rm(root, { recursive: true, force: true });
}
