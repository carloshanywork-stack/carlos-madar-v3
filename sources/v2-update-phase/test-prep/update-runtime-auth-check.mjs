import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { migrateUpdateAuth, issueOwnerActivation } from '../server/update-runtime/auth.mjs';
import { createUpdateApp } from '../server/update-runtime/app.mjs';
import { migrateMaintenanceCreation } from '../server/database/maintenance-creation-migration.js';
import { migrateMaintenanceCycles } from '../server/database/maintenance-cycle-migration.js';

const require = createRequire(new URL('../../update-phase-offline/package.json',import.meta.url));
const Database = require('better-sqlite3');
const db = new Database(':memory:');
db.pragma('foreign_keys=ON');
db.exec(readFileSync(new URL('../server/database/schema.sql',import.meta.url),'utf8'));
db.transaction(() => { migrateMaintenanceCreation(db); migrateMaintenanceCycles(db); migrateUpdateAuth(db); })();
const origin = 'https://update-test.invalid';
const app = createUpdateApp(db,{origin});
const server = app.listen(0,'127.0.0.1');
await once(server,'listening');
const base = 'http://127.0.0.1:' + server.address().port;
const call = (path, body, cookie, source=origin) => fetch(base+path,{
  method:body === undefined ? 'GET' : 'POST',
  headers:{origin:source,...(body === undefined ? {} : {'content-type':'application/json'}),...(cookie ? {cookie} : {})},
  ...(body === undefined ? {} : {body:JSON.stringify(body)})
});
try {
  assert.equal((await call('/api/v3/admin/maintenance/cycles')).status,401);
  assert.equal((await call('/api/v3/setup/status')).status,200);
  const expiredToken = issueOwnerActivation(db,Date.now()-20*60_000);
  const body = {login:'synthetic_owner',password:'synthetic test password 123',
    passwordConfirmation:'synthetic test password 123',activationToken:expiredToken};
  assert.equal((await call('/api/v3/setup/admin',body)).status,403);
  body.activationToken = issueOwnerActivation(db);
  assert.equal((await call('/api/v3/setup/admin',body,undefined,'https://other.invalid')).status,403);
  const results = await Promise.all([call('/api/v3/setup/admin',body),call('/api/v3/setup/admin',body)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,403]);
  assert.equal(db.prepare('SELECT count(*) n FROM update_credentials').get().n,1);
  assert.equal((await call('/api/v3/setup/admin',body)).status,403);
  assert.equal((await call('/api/v3/auth/sessions',{login:body.login,password:'wrong'})).status,401);
  const login = await call('/api/v3/auth/sessions',body);
  assert.equal(login.status,200);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie,/HttpOnly/); assert.match(setCookie,/Secure/); assert.match(setCookie,/SameSite=Strict/);
  const cookie = setCookie.split(';')[0];
  assert.equal((await call('/api/v3/auth/me',undefined,cookie)).status,200);
  assert.equal((await call('/api/v3/admin/maintenance/cycles',undefined,cookie)).status,200);
  db.prepare("INSERT INTO clients(code,name) VALUES('CIB','Synthetic client')").run();
  const clientId = Number(db.prepare("SELECT id FROM clients WHERE code='CIB'").get().id);
  const cycle = { requestId:randomUUID(), clientId, month:'2026-12' };
  const created = await call('/api/v3/admin/maintenance/cycles',cycle,cookie);
  assert.equal(created.status,200);
  const first = await created.json();
  const replay = await call('/api/v3/admin/maintenance/cycles',cycle,cookie);
  assert.equal((await replay.json()).cycleId,first.cycleId);
  assert.equal(db.prepare('SELECT count(*) n FROM maintenance_cycles').get().n,1);
  assert.equal((await call('/api/v3/admin/maintenance/cycles',{...cycle,month:'2027-01'},cookie)).status,409);
  const owner = db.prepare('SELECT user_id,password_hash FROM update_credentials').get();
  const repId = Number(db.prepare("INSERT INTO users(username,password_hash,full_name,role) VALUES('synthetic_rep','!update-only','Synthetic','rep')").run().lastInsertRowid);
  db.prepare('INSERT INTO update_credentials VALUES(?,?)').run(repId,owner.password_hash);
  const repToken = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO update_sessions VALUES(?,?,?)').run(createHash('sha256').update(repToken).digest('hex'),repId,Date.now()+60_000);
  const repResponse = await fetch(base+'/api/v3/admin/maintenance/cycles',{headers:{authorization:'Bearer '+repToken}});
  assert.equal(repResponse.status,403);
  db.prepare('UPDATE update_sessions SET expires=0 WHERE user_id=?').run(repId);
  assert.equal((await fetch(base+'/api/v3/auth/me',{headers:{authorization:'Bearer '+repToken}})).status,401);
  assert.equal((await call('/api/v3/auth/logout',{},cookie,'https://other.invalid')).status,403);
  assert.equal((await call('/api/v3/auth/logout',{},cookie)).status,200);
  assert.equal((await call('/api/v3/auth/me',undefined,cookie)).status,401);
  assert.throws(()=>issueOwnerActivation(db),e=>e.status===409);
  console.log('PASS auth: origin, concurrent activation, replay, invalid password, secure cookie, logout and revocation');
  console.log('PASS maintenance HTTP: create, idempotent replay, conflicting request and SQLite persistence');
} finally {
  await new Promise(resolve=>server.close(resolve)); db.close();
}
