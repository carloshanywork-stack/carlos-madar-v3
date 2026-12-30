import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
// Importing the application service opens its default connection. Force it to memory.
process.env.NODE_ENV='test';
process.env.MADAR_V2_JWT_SECRET='synthetic-test-only-key-never-used-in-production';
process.env.MADAR_V2_DATABASE_PATH=':memory:';
delete process.env.STORAGE_MOUNT_PATH;
const require=createRequire(process.env.MADAR_TEST_PACKAGE_JSON || new URL('../package.json',import.meta.url));
const Database=require('better-sqlite3');
test('real radar reads pending and approved visits separately for the assigned representative',async()=>{
  const {getSupervisorRadar}=await import('../server/modules/supervisor/service.js');
  const db=new Database(':memory:'); db.pragma('foreign_keys=ON');
  db.exec(readFileSync(new URL('../server/database/schema.sql',import.meta.url),'utf8'));
  db.exec(`CREATE TABLE IF NOT EXISTS rep_tracking_breadcrumbs(id INTEGER PRIMARY KEY,user_id INTEGER,latitude REAL,
    longitude REAL,accuracy REAL,speed REAL,duty_session_id INTEGER,recorded_at TEXT);
    CREATE TABLE IF NOT EXISTS employee_daily_attendance(id INTEGER PRIMARY KEY,employee_id INTEGER,clock_in_time TEXT,clock_out_time TEXT);
    INSERT INTO users(id,username,password_hash,full_name,role) VALUES
      (2,'rep1','synthetic','Rep 1','rep'),(3,'rep2','synthetic','Rep 2','rep');`);
  const add=db.prepare(`INSERT INTO rep_visits(visit_uuid,rep_user_id,order_code,machine_code,region_name,payload_sha256,
    status,captured_at,staging_path,final_path) VALUES(?,?,'MN-TEST','M1','East',?,'completed',CURRENT_TIMESTAMP,'synthetic','synthetic')`);
  const a=Number(add.run(randomUUID(),2,'a'.repeat(64)).lastInsertRowid);
  const b=Number(add.run(randomUUID(),3,'b'.repeat(64)).lastInsertRowid);
  db.prepare("INSERT INTO rep_visit_reviews(visit_id,status) VALUES(?,'pending'),(?,'approved')").run(a,b);
  let rows=getSupervisorRadar(db).representatives;
  assert.equal(rows.find(r=>r.id===2).pendingReview,1);
  assert.equal(rows.find(r=>r.id===2).completedToday,0);
  assert.equal(rows.find(r=>r.id===3).completedToday,1);
  db.prepare("UPDATE rep_visit_reviews SET status='approved' WHERE visit_id=?").run(a);
  rows=getSupervisorRadar(db).representatives;
  assert.equal(rows.find(r=>r.id===2).pendingReview,0);
  assert.equal(rows.find(r=>r.id===2).completedToday,1); db.close();
});
