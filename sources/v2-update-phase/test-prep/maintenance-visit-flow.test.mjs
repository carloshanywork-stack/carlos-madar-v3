import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const temporary=mkdtempSync(join(process.env.MADAR_TEST_WORK_ROOT || tmpdir(),'visit-flow-'));
process.env.NODE_ENV='test';
process.env.MADAR_V2_DATABASE_PATH=':memory:';
process.env.MADAR_V2_JWT_SECRET='synthetic-test-only-key-never-used-in-production';
process.env.MADAR_V2_STORAGE_ROOT=join(temporary,'storage');
process.env.MADAR_V2_DATA_DIR=join(temporary,'data');
delete process.env.STORAGE_MOUNT_PATH;
delete process.env.MADAR_V2_BACKUP_ROOT;
after(()=>rmSync(temporary,{recursive:true,force:true}));
const require=createRequire(process.env.MADAR_TEST_PACKAGE_JSON || new URL('../package.json',import.meta.url));
const Database=require('better-sqlite3');
const status=n=>e=>e.status===n;
let modules;
async function load() {
  return modules ??= Promise.all([
    import('../server/database/init.js'),import('../server/modules/maintenance/maintenance-cycles.js'),
    import('../server/modules/rep/service.js'),import('../server/modules/rep/visit-upload-journal.js'),
    import('../server/modules/storage.js'),import('../server/modules/supervisor/service.js'),import('sharp'),
  ]).then(([init,cycles,rep,journal,storage,supervisor,sharp])=>({init,cycles,rep,journal,storage,supervisor,sharp:sharp.default}));
}
async function fixture() {
  const m=await load(), db=new Database(':memory:'); db.pragma('foreign_keys=ON');
  m.init.initializeDatabase({database:db,initialAdminPassword:null});
  db.exec(`INSERT INTO users(id,username,password_hash,full_name,role,assigned_regions_json) VALUES
    (1,'admin','synthetic','Admin','admin','[]'),(2,'rep1','synthetic','Rep 1','rep','["East"]'),
    (3,'rep2','synthetic','Rep 2','rep','["East"]');
    INSERT INTO employees(id,name,department,user_id) VALUES(20,'Rep 1','Maintenance',2),(21,'Rep 2','Maintenance',3);
    INSERT INTO clients(id,code,name) VALUES(10,'CIB','CIB');
    INSERT INTO machines(id,code,name_ar,area,latitude,longitude,is_location_locked) VALUES(1,'M1','One','East',30,31,1);
    INSERT INTO client_machines(client_id,machine_id,site_area) VALUES(10,1,'East');`);
  const admin={id:1,role:'admin'}, areaId=randomUUID(),siteId=randomUUID();
  m.cycles.registerCycleDirectory(db,admin,'areas',{id:areaId,clientId:10,label:'East',legacyArea:'East',sourceRef:'synthetic'},true);
  m.cycles.registerCycleDirectory(db,admin,'sites',{id:siteId,clientId:10,areaId,label:'Site',sourceRef:'synthetic'},true);
  m.cycles.reviewMachineEligibility(db,admin,{reviewId:randomUUID(),clientId:10,machineId:1,siteId,kind:'unbounded',
    effectiveMonth:null,sourceType:'owner_review',sourceRef:'synthetic'},true);
  const {cycleId}=m.cycles.createMaintenanceCycle(db,admin,{requestId:randomUUID(),clientId:10,month:'2026-12'},true);
  const {orderId}=m.cycles.publishMaintenanceArea(db,admin,cycleId,{requestId:randomUUID(),areaId,siteId,repEmployeeId:20,
    employeeIds:[],machineIds:[1],plannedDate:'2026-12-15'},true);
  const cardId=db.prepare('SELECT id FROM maintenance_cards WHERE order_id=?').get(orderId).id;
  const image=await m.sharp({create:{width:16,height:16,channels:3,background:'#456789'}}).jpeg().toBuffer();
  const rep={id:2,role:'rep',assignedRegions:['East']};
  const visit={visitUuid:randomUUID(),cardId,machineCode:'M1',regionName:'East',reasonIds:[],
    capturedAt:'2026-12-15T10:00:00.000Z',photoPolicyVersion:2,
    beforeCapturedAt:['2026-12-15T09:59:00.000Z'],afterCapturedAt:['2026-12-15T10:01:00.000Z'],
    location:{latitude:30,longitude:31,accuracy:5,updatedAt:'2026-12-15T10:00:00.000Z'}};
  const files={beforePhotos:[{buffer:image}],afterPhotos:[{buffer:image}]};
  return {...m,repService:m.rep,db,admin,rep,visit,files,image,cycleId,orderId,cardId};
}

test('cycle assignment to actual route, visit upload, lost reply replay, links, review and radar',async()=>{
  const f=await fixture(), {db,rep,visit,files}=f;
  try {
    const route=f.repService.getRepTodayRoute(rep,db);
    const location={latitude:30,longitude:31,accuracy:5,updatedAt:new Date().toISOString()};
    const claim={visitUuid:visit.visitUuid,location};
    assert.equal(f.repService.claimRepMachineWork(rep,f.cardId,claim,db).status,'in_progress');
    assert.equal(f.repService.claimRepMachineWork(rep,f.cardId,claim,db).idempotent,true);
    assert.throws(()=>f.repService.claimRepMachineWork(rep,f.cardId,{...claim,location:{...location,isMock:true}},db),status(400));
    assert.equal(route.regions.flatMap(r=>r.machines??[]).length>0,true);
    const first=await f.repService.syncRepVisit(rep,visit,files,db); // Simulate a lost response.
    assert.equal(first.success,true);
    const replay=await f.repService.syncRepVisit(rep,visit,files,db);
    assert.equal(replay.idempotent,true);
    assert.equal(db.prepare('SELECT count(*) n FROM rep_visits').get().n,1);
    assert.equal(db.prepare('SELECT count(*) n FROM rep_visit_photos').get().n,2);
    const id=db.prepare('SELECT id FROM rep_visits').get().id;
    await f.journal.verifyCompletedVisitFiles(db,id);
    const progress=f.cycles.getMaintenanceCycleProgress(db,f.admin,f.cycleId,f.orderId);
    assert.equal(progress.cards[0].visits[0].status,'pending');
    const photos=db.prepare('SELECT * FROM rep_visit_photos ORDER BY phase,ordinal').all();
    for(const photo of photos) assert.deepEqual(await readFile(await f.storage.resolveStorageFile(photo.stored_path)),f.image);
    f.supervisor.reviewVisitPhoto(id,photos[0].id,{action:'reshoot',note:'Synthetic'},1,db);
    assert.throws(()=>f.supervisor.reviewRepVisit(id,{action:'approve'},1,db),status(409));
    f.supervisor.reviewVisitPhoto(id,photos[0].id,{action:'approve'},1,db);
    assert.equal(f.supervisor.reviewRepVisit(id,{action:'approve'},1,db).status,'approved');
    assert.equal(f.cycles.getMaintenanceCycleProgress(db,f.admin,f.cycleId,f.orderId).cards[0].visits[0].status,'approved');
    const radar=f.supervisor.getSupervisorRadar(db);
    assert.ok(radar.representatives.some(r=>r.id===2));
    await assert.rejects(f.repService.syncRepVisit(rep,{...visit,notes:'changed'},files,db),status(409));
  } finally {db.close();}
});

test('missing or modified committed photo and mismatched link never acknowledge a replay',async()=>{
  const f=await fixture(), {db,rep,visit,files}=f;
  try {
    await f.repService.syncRepVisit(rep,visit,files,db);
    const id=db.prepare('SELECT id FROM rep_visits').get().id;
    const photo=db.prepare('SELECT * FROM rep_visit_photos WHERE visit_id=? LIMIT 1').get(id);
    db.prepare("UPDATE rep_visit_photos SET stored_path='wrong/path.jpg' WHERE id=?").run(photo.id);
    await assert.rejects(f.repService.syncRepVisit(rep,visit,files,db),status(409));
    db.prepare('UPDATE rep_visit_photos SET stored_path=? WHERE id=?').run(photo.stored_path,photo.id);
    const path=await f.storage.resolveStorageFile(photo.stored_path);
    await writeFile(path,Buffer.from('truncated'));
    await assert.rejects(f.repService.syncRepVisit(rep,visit,files,db),status(409));
    await assert.rejects(f.journal.verifyVisitPhotoFile(db,id,photo.id),status(409));
    await unlink(path); // Synthetic fixture only.
    await assert.rejects(f.repService.syncRepVisit(rep,visit,files,db));
    assert.equal(db.prepare('SELECT count(*) n FROM rep_visits').get().n,1);
  } finally {db.close();}
});

test('reassignment rejects an unsent old representative visit and allows the new assignment',async()=>{
  const f=await fixture(),{db,rep,visit,files}=f;
  try {
    const current=f.cycles.getMaintenanceCycleOrder(db,f.admin,f.cycleId,f.orderId);
    f.cycles.editMaintenanceCycleOrder(db,f.admin,f.cycleId,f.orderId,{requestId:randomUUID(),repEmployeeId:21,
      employeeIds:[],note:'',plannedDate:null,expectedVersion:current.version,expectedSnapshot:current.snapshot},true);
    await assert.rejects(f.repService.syncRepVisit(rep,visit,files,db),status(403));
    assert.equal(db.prepare('SELECT count(*) n FROM rep_visits').get().n,0);
    const result=await f.repService.syncRepVisit({...rep,id:3},visit,files,db);
    assert.equal(result.success,true);
  } finally {db.close();}
});

test('interrupted publication reconciles only its own inode and retry survives restart',async()=>{
  const f=await fixture(),{db,rep,visit,files}=f;
  try {
    const {normalizeVisitInput}=await import('../server/modules/rep/visit-input.js');
    const fingerprint=await f.repService.visitPayloadHash(rep.id,normalizeVisitInput(visit),files.beforePhotos,files.afterPhotos);
    const visitId=Number(db.prepare(`INSERT INTO rep_visits(visit_uuid,rep_user_id,order_id,card_id,machine_id,
      order_code,machine_code,region_name,payload_sha256,status,captured_at,staging_path,final_path)
      VALUES(?,2,?,?,1,'MN-1001','M1','East',?,'receiving',?,'synthetic','synthetic')`).run(
      visit.visitUuid,f.orderId,f.cardId,fingerprint,visit.capturedAt).lastInsertRowid);
    const attempt=f.journal.beginVisitUpload(db,visitId);
    const planned=f.journal.planVisitFile(db,attempt,'before',0,'Areas/synthetic/owned.jpg',f.image);
    await f.storage.writeStorageFile(planned.stagedPath,f.image);
    db.prepare("UPDATE rep_visit_upload_files SET state='staged' WHERE attempt_id=?").run(attempt.id);
    await f.storage.publishStorageFileRetained(planned.stagedPath,planned.storedPath);
    // Crash after link and before its journal update.
    const result=await f.repService.recoverRepVisitUploads(db);
    assert.equal(result.recoveredCount,1); assert.equal(result.reviewCount,0);
    assert.equal(f.journal.latestVisitUpload(db,visitId).state,'rolled_back');
    await assert.rejects(f.storage.resolveStorageFile(planned.storedPath));
    const replay=await f.repService.syncRepVisit(rep,visit,files,db);
    assert.equal(replay.success,true);
    assert.equal(db.prepare('SELECT count(*) n FROM rep_visits').get().n,1);
  } finally {db.close();}
});

test('destination collision preserves the existing file and blocks automatic replacement',async()=>{
  const f=await fixture(),{db,rep,visit,files}=f;
  try {
    const path='Areas/2026/DEC/East/M1_One/MN-1001/Before/'+visit.visitUuid+'_0001.jpg';
    const original=Buffer.from('pre-existing synthetic original');
    await f.storage.writeStorageFile(path,original);
    await assert.rejects(f.repService.syncRepVisit(rep,visit,files,db),status(409));
    assert.deepEqual(await readFile(await f.storage.resolveStorageFile(path)),original);
    const row=db.prepare('SELECT id,status FROM rep_visits').get();
    assert.equal(row.status,'failed'); assert.equal(f.journal.latestVisitUpload(db,row.id).state,'review');
    await assert.rejects(f.repService.syncRepVisit(rep,visit,files,db),status(409));
    assert.deepEqual(await readFile(await f.storage.resolveStorageFile(path)),original);
  } finally {db.close();}
});

test('legacy visit timestamps and photo counts remain accepted alongside policy 2',async()=>{
  const f=await fixture(),{db,rep,visit,image}=f;
  try {
    const legacy={...visit};delete legacy.photoPolicyVersion;delete legacy.beforeCapturedAt;delete legacy.afterCapturedAt;
    const files={beforePhotos:[{buffer:image},{buffer:image},{buffer:image}],afterPhotos:[{buffer:image}]};
    const result=await f.repService.syncRepVisit(rep,legacy,files,db);
    assert.equal(result.beforePhotoCount,3);assert.equal(result.afterPhotoCount,1);
    assert.equal((await f.repService.syncRepVisit(rep,legacy,files,db)).idempotent,true);
    const timestamps=db.prepare('SELECT captured_at FROM rep_visit_photos ORDER BY id').all().map(r=>r.captured_at);
    assert.deepEqual(timestamps,Array(4).fill(visit.capturedAt));
  } finally {db.close();}
});

test('WebP originals are archived byte for byte with their actual extension',async()=>{
  const f=await fixture(),{db,rep,visit}=f;
  try {
    const webp=await f.sharp(f.image).webp({lossless:true}).toBuffer();
    await f.repService.syncRepVisit(rep,visit,{beforePhotos:[{buffer:webp}],afterPhotos:[{buffer:webp}]},db);
    for(const photo of db.prepare('SELECT stored_path FROM rep_visit_photos').all()) {
      assert.ok(photo.stored_path.endsWith('.webp'));
      assert.deepEqual(await readFile(await f.storage.resolveStorageFile(photo.stored_path)),webp);
    }
  } finally {db.close();}
});

test('invalid photo rolls back published files and retains a retryable visit',async()=>{
  const f=await fixture(),{db,rep,visit,files}=f;
  try {
    await assert.rejects(f.repService.syncRepVisit(rep,visit,{...files,afterPhotos:[{buffer:Buffer.from('invalid image')}]},db),status(400));
    const row=db.prepare('SELECT id,status FROM rep_visits').get();
    assert.equal(row.status,'failed');assert.equal(f.journal.latestVisitUpload(db,row.id).state,'rolled_back');
    assert.equal(db.prepare('SELECT count(*) n FROM rep_visit_photos').get().n,0);
    const planned=db.prepare('SELECT stored_path FROM rep_visit_upload_files').get();
    await assert.rejects(f.storage.resolveStorageFile(planned.stored_path));
  } finally {db.close();}
});
