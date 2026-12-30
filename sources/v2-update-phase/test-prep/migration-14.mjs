import assert from 'node:assert/strict';
import { createSandbox } from './integrated-bootstrap-14.mjs';
const s=createSandbox(),{db}=s;
try {
  const {initializeDatabase}=await import('../server/database/init.js');
  const {migrateUpdateAuth}=await import('../server/update-runtime/auth.mjs');
  const {migrateUpdate14}=await import('../server/update-runtime/migrate-14.mjs');
  initializeDatabase({database:db,initialAdminPassword:''});
  migrateUpdateAuth(db);
  db.exec('CREATE TABLE update_runtime_schema(version INTEGER PRIMARY KEY); INSERT INTO update_runtime_schema VALUES(13)');
  const add=db.prepare("INSERT INTO users(username,password_hash,full_name,role) VALUES(?,'!synthetic',?,?)");
  for(const role of ['admin','rep','operations','finance']) {
    const id=Number(add.run('synthetic-'+role,role,role).lastInsertRowid);
    db.prepare("INSERT INTO update_credentials VALUES(?,'synthetic-placeholder')").run(id);
  }
  const before=db.prepare("SELECT id,username,role FROM users ORDER BY id").all();
  migrateUpdate14(db);migrateUpdate14(db);
  assert.deepEqual(db.prepare("SELECT id,username,role FROM users ORDER BY id").all(),before);
  assert.deepEqual(db.prepare('SELECT role FROM update_role_grants ORDER BY role').all().map(r=>r.role),['admin','rep']);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM update_credentials').get().n,4);
  assert.equal(db.pragma('integrity_check',{simple:true}),'ok');
  assert.equal(db.pragma('foreign_key_check').length,0);
  assert(db.prepare('SELECT 1 FROM update_runtime_schema WHERE version=14').get());
  console.log('PASS synthetic schema 13 to 14, repeated migration, historical users preserved, no implicit legacy grants');
} finally{s.close();}
