import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, chmod, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const work = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(join(work, 'update-phase-offline/package.json'));
const sharp = require('sharp');
const root = await mkdtemp(join(work, 'android-photo-test-'));
await chmod(root, 0o700);
const source = join(work, 'madar-v2/android/native-platform/app/src/main/java/com/madar/rep/app/media/PhotoFormat.java');
const run = (command, args, expected = 0) => {
  const result = spawnSync(command, args, { encoding: 'utf8', env: { ...process.env, TMPDIR: root, HOME: root } });
  assert.equal(result.status, expected, result.stderr || result.error?.message);
  return result.stdout;
};
let db;
try {
  const jpeg = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#315577' } }).jpeg().toBuffer();
  const webp = await sharp(jpeg).webp().toBuffer();
  const paths = ['a.jpg','b.webp','legacy.jpg','bad.jpg','empty.jpg'].map(name => join(root, name));
  for (const [i, bytes] of [jpeg, webp, webp, Buffer.from('invalid'), Buffer.alloc(0)].entries()) await writeFile(paths[i], bytes, { mode: 0o600 });
  const classes = join(root, 'classes');
  await mkdir(classes);
  run('javac', ['-J-Djava.io.tmpdir=' + root, '-d', classes, source, join(work, 'madar-v2/test-prep/PhotoFormatCheck.java')]);
  console.log(run('java', ['-Djava.io.tmpdir=' + root, '-cp', classes, 'PhotoFormatCheck', ...paths]).trim());
  const dbPath = join(root, 'queue.sqlite');
  const open = () => {
    const database = new DatabaseSync(dbPath);
    database.exec('PRAGMA foreign_keys=ON');
    return database;
  };
  db = open();
  db.exec(`CREATE TABLE visits(visitUuid TEXT PRIMARY KEY, ownerRepId INTEGER NOT NULL, state TEXT NOT NULL);
    CREATE TABLE photos(id TEXT PRIMARY KEY, visitUuid TEXT NOT NULL REFERENCES visits(visitUuid) ON DELETE CASCADE,
      phase TEXT NOT NULL, position INTEGER NOT NULL, path TEXT NOT NULL, uploaded INTEGER DEFAULT 0,
      UNIQUE(visitUuid,phase,position));
    INSERT INTO visits VALUES('visit-a',2,'queued'),('visit-b',3,'queued');
    INSERT INTO photos VALUES('photo-a','visit-a','before',0,'a.jpg',0),('photo-b','visit-b','before',0,'b.webp',0);`);
  db.prepare(`INSERT INTO visits VALUES(?,?,?) ON CONFLICT(visitUuid) DO UPDATE SET
    ownerRepId=excluded.ownerRepId,state=excluded.state`).run('visit-a', 2, 'syncing');
  assert.equal(db.prepare('SELECT count(*) n FROM photos').get().n, 2);
  const ignored = db.prepare('INSERT OR IGNORE INTO photos VALUES(?,?,?,?,?,?)')
    .run('other-id','visit-a','before',0,'other.jpg',0);
  assert.equal(ignored.changes, 0);
  assert.equal(db.prepare("SELECT path FROM photos WHERE id='photo-a'").get().path, 'a.jpg');
  console.log('PASS SQLite model: parent update retains children; slot collision preserves existing photo');
  db.close(); db = undefined;
  run(process.execPath, ['-e', `const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.argv[1]);
    d.exec("UPDATE visits SET state='syncing' WHERE visitUuid='visit-a'");process.exit(23)`, dbPath], 23);
  db = open();
  assert.equal(db.prepare("SELECT state FROM visits WHERE visitUuid='visit-a'").get().state, 'syncing');
  assert.deepEqual(await readFile(paths[0]), jpeg);
  db.prepare("UPDATE visits SET state='retry_wait' WHERE visitUuid=? AND ownerRepId=?").run('visit-a', 2);
  const due = db.prepare("SELECT visitUuid FROM visits WHERE ownerRepId=? AND state='retry_wait'").all(2);
  assert.equal(due.length, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM visits WHERE ownerRepId=3 AND state='retry_wait'").get().n, 0);
  assert.equal(db.prepare("SELECT uploaded FROM photos WHERE id='photo-a'").get().uploaded, 0);
  db.exec("BEGIN; UPDATE visits SET state='approved' WHERE visitUuid='visit-a'; UPDATE photos SET uploaded=1 WHERE visitUuid='visit-a'; COMMIT;");
  assert.equal(db.prepare("SELECT uploaded FROM photos WHERE id='photo-b'").get().uploaded, 0);
  console.log('PASS SQLite model: restart, owner-scoped retry and acknowledgement retain originals');
} finally {
  db?.close();
  await rm(root, { recursive: true, force: true });
}
