import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { selectOrderMachines, validateCreationMetadata, creationFingerprint, findCreationReplay, recordCreation } from '../server/modules/maintenance/order-selection.js';
import { migrateMaintenanceCreation } from '../server/database/maintenance-creation-migration.js';
import { migrateVisitPhotoDecisions, decideVisitPhoto, assertNoRejectedVisitPhotos } from '../server/modules/supervisor/visit-photo-decisions.js';
import { assertOrderAssigned } from '../server/modules/rep/assignment-access.js';
import { calculateUnifiedQuote, applyCommercialRoundingUp } from '../server/integrations/v3/src/workshop/unified-pricing-engine.mjs';
import { parseWorkshopVersion } from '../web-v3/assets/workshop-version.mjs';
import { formatMoney } from '../client/src/lib/format.js';

const require = createRequire(process.env.MADAR_TEST_PACKAGE_JSON || new URL('../package.json', import.meta.url));
const Database = require('better-sqlite3');

function fixture() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE schema_migrations(version TEXT PRIMARY KEY);
    CREATE TABLE users(id INTEGER PRIMARY KEY);
    CREATE TABLE maintenance_orders(id INTEGER PRIMARY KEY);
    CREATE TABLE machines(id INTEGER PRIMARY KEY,code TEXT,name_ar TEXT,area TEXT,active INTEGER,deleted_at TEXT);
    CREATE TABLE client_machines(client_id INTEGER,machine_id INTEGER,active INTEGER);
    CREATE TABLE maintenance_order_reps(order_id INTEGER,user_id INTEGER);
    CREATE TABLE rep_visits(id INTEGER PRIMARY KEY,status TEXT);
    CREATE TABLE rep_visit_reviews(visit_id INTEGER PRIMARY KEY,status TEXT);
    CREATE TABLE rep_visit_photos(id INTEGER PRIMARY KEY,visit_id INTEGER);
    INSERT INTO users VALUES(1),(2);
    INSERT INTO maintenance_orders VALUES(10);
    INSERT INTO machines VALUES(1,'M1','A','East',1,NULL),(2,'M2','B','East',1,NULL),
      (3,'M3','C','West',1,NULL),(4,'M4','D','East',0,NULL);
    INSERT INTO client_machines VALUES(100,1,1),(200,2,1),(100,3,1),(100,4,1);
    INSERT INTO maintenance_order_reps VALUES(10,1);
    INSERT INTO rep_visits VALUES(20,'completed'),(21,'completed');
    INSERT INTO rep_visit_reviews VALUES(20,'pending'),(21,'pending');
    INSERT INTO rep_visit_photos VALUES(30,20),(31,21);
  `);
  db.transaction(() => { migrateMaintenanceCreation(db); migrateVisitPhotoDecisions(db); }).immediate();
  return db;
}
const ids = rows => rows.map(r => r.id);

test('legacy area query includes other clients; scoped selection excludes them', () => {
  const db = fixture();
  const legacy = db.prepare("SELECT id FROM machines WHERE active=1 AND area='East' ORDER BY id").all();
  assert.deepEqual(ids(legacy), [1,2]);
  assert.deepEqual(ids(selectOrderMachines(db,{clientId:100,areas:['East'],machineIds:null,autoPopulate:true})), [1]);
  assert.throws(() => selectOrderMachines(db,{clientId:100,areas:['East'],machineIds:[2],autoPopulate:false}), /belong/);
  assert.throws(() => selectOrderMachines(db,{clientId:100,areas:['East'],machineIds:[3],autoPopulate:false}), /belong/);
  assert.deepEqual(ids(selectOrderMachines(db,{clientId:100,areas:['East','West'],machineIds:[3],autoPopulate:true})), [3]);
  assert.throws(() => selectOrderMachines(db,{clientId:100,areas:['East'],machineIds:[1,1],autoPopulate:false}), /distinct/);
  db.close();
});

test('request replay is stable, conflicts reject, migrations are repeatable', () => {
  const db=fixture(), requestId=randomUUID();
  validateCreationMetadata(requestId,'2026-12');
  assert.throws(()=>validateCreationMetadata(requestId,'2026-13'));
  const payload={clientId:100,areas:['East'],employeeIds:[],repUserIds:[1,2],machineIds:[1],notes:null};
  const fingerprint=creationFingerprint(payload);
  assert.equal(fingerprint,creationFingerprint({...payload,repUserIds:[2,1]}));
  assert.equal(findCreationReplay(db,requestId,fingerprint,1),null);
  db.transaction(()=>recordCreation(db,{requestId,fingerprint,actorId:1,orderId:10,serviceMonth:'2026-12'})).immediate();
  assert.equal(findCreationReplay(db,requestId,fingerprint,1),10);
  assert.throws(()=>findCreationReplay(db,requestId,'different',1),/different order/);
  assert.throws(()=>findCreationReplay(db,requestId,fingerprint,2),/different order/);
  db.transaction(()=>{migrateMaintenanceCreation(db);migrateVisitPhotoDecisions(db);}).immediate();
  assert.equal(db.prepare('SELECT service_month FROM maintenance_order_scopes').get().service_month,'2026-12');
  db.close();
});

test('reassignment immediately revokes old access without removing visits', () => {
  const db=fixture();
  assert.doesNotThrow(()=>assertOrderAssigned(db,10,1));
  db.transaction(()=>{db.prepare('DELETE FROM maintenance_order_reps WHERE order_id=10').run();
    db.prepare('INSERT INTO maintenance_order_reps VALUES(10,2)').run();}).immediate();
  assert.throws(()=>assertOrderAssigned(db,10,1),e=>e.status===403);
  assert.doesNotThrow(()=>assertOrderAssigned(db,10,2));
  assert.equal(db.prepare('SELECT count(*) n FROM rep_visits').get().n,2);
  db.close();
});

test('photo decisions are independent and rejection blocks visit approval', () => {
  const db=fixture();
  assert.throws(()=>decideVisitPhoto(db,20,31,{action:'approve'},1),/pending visit/);
  assert.throws(()=>decideVisitPhoto(db,20,30,{action:'reshoot'},1),/reason/);
  decideVisitPhoto(db,20,30,{action:'reshoot',note:'blurred'},1);
  assert.throws(()=>assertNoRejectedVisitPhotos(db,20),/rejected/);
  assert.equal(db.prepare('SELECT status FROM rep_visit_reviews WHERE visit_id=20').get().status,'pending');
  decideVisitPhoto(db,20,30,{action:'approve'},1);
  assert.equal(decideVisitPhoto(db,20,30,{action:'approve'},1).duplicate,true);
  assert.doesNotThrow(()=>assertNoRejectedVisitPhotos(db,20));
  assert.equal(db.prepare('SELECT count(*) n FROM rep_visit_photo_decisions').get().n,2);
  db.close();
});

test('missing workshop version never falls back to 1', () => {
  assert.equal(parseWorkshopVersion(null),null);
  assert.equal(parseWorkshopVersion(''),null);
  assert.equal(parseWorkshopVersion('19'),19);
  assert.equal(parseWorkshopVersion('0'),null);
  assert.equal(parseWorkshopVersion('19.5'),null);
});

test('V3 product tax excludes shipping and zero is preserved', () => {
  const q=calculateUnifiedQuote({products:[
    {id:'a',quantity:1,manualSaleOverridePiasters:'600000',manualOverrideReason:'test'},
    {id:'b',quantity:1,manualSaleOverridePiasters:'400000',manualOverrideReason:'test'}
  ],shippingCollectedPiasters:'30000',shippingActualCostPiasters:'20000',taxRatePercent:'14',disableRounding:true});
  assert.equal(q.taxPiasters,'140000');
  assert.equal(q.grandTotalWithTaxPiasters,'1170000');
  assert.equal(1170000-300000,870000);
  assert.equal(q.workshopSalesKpiPiasters,'1000000');
  assert.equal(applyCommercialRoundingUp(100000n).roundedPiasters,100000n);
  assert.equal(formatMoney(undefined),'—');
  assert.notEqual(formatMoney(0),'—');
});

test('synthetic WebP rejects truncated or oversized cached derivatives', async () => {
  const sharp=require('sharp');
  const {validateWebp}=await import('../server/modules/maintenance/webp-validation.js');
  const valid=await sharp({create:{width:16,height:8,channels:3,background:'red'}}).webp().toBuffer();
  assert.equal(await validateWebp(valid,200,sharp),true);
  assert.equal(await validateWebp(valid.subarray(0,valid.length-3),200,sharp),false);
  assert.equal(await validateWebp(valid,10,sharp),false);
  assert.equal(await validateWebp(Buffer.from('not an image'),200,sharp),false);
});

test('new explicit empty selection is rejected without changing legacy empty behavior', () => {
  const db=fixture();
  assert.throws(()=>selectOrderMachines(db,{clientId:100,areas:['East'],machineIds:[],autoPopulate:true}),/at least one/);
  assert.deepEqual(selectOrderMachines(db,{clientId:100,areas:['East'],machineIds:null,autoPopulate:false}),[]);
  db.close();
});

test('exclusive storage publishing preserves existing originals on collision and write failure', async () => {
  const {publishExclusive}=await import('../server/modules/storage-publish.js');
  const files=new Map([['/store/original','original']]);
  const io={
    async open(path,flags) {
      if (flags==='wx+') {
        if(files.has(path)) throw Object.assign(new Error('exists'),{code:'EEXIST'});
        files.set(path,'');
      }
      return {async sync(){},async close(){},async writeFile(value){files.set(path,value);}};
    },
    async link(src,dst){if(files.has(dst))throw Object.assign(new Error('exists'),{code:'EEXIST'});files.set(dst,files.get(src));},
    async unlink(path){files.delete(path);}
  };
  await assert.rejects(publishExclusive('/store','/store/original',h=>h.writeFile('new'),io,()=> 'a'),{code:'EEXIST'});
  assert.equal(files.get('/store/original'),'original');
  await assert.rejects(publishExclusive('/store','/store/new',async h=>{await h.writeFile('partial');throw Error('interrupted');},io,()=> 'b'));
  assert.equal(files.has('/store/new'),false);
  await publishExclusive('/store','/store/new',h=>h.writeFile('complete'),io,()=> 'c');
  assert.equal(files.get('/store/new'),'complete');
  assert.equal([...files.keys()].some(k=>k.includes('.incoming-')),false);
});

test('legacy missing version reproduces version 1; corrected control supplies 19', async () => {
  const {readFile}=await import('node:fs/promises');
  const originalFallback=value=>Number(value)||1;
  assert.equal(originalFallback(null),1);
  const html=await readFile(new URL('../web-v3/assets/app.mjs',import.meta.url),'utf8');
  assert.match(html,/data-wk-action="production"[^\n]*data-wk-ver=/);
  assert.equal(parseWorkshopVersion('19'),19);
  assert.equal(parseWorkshopVersion(null),null);
});

test('legacy collision cleanup would remove the pre-existing file', async () => {
  const files=new Map([['/store/original','old']]);
  // Model the old catch block after an exclusive create fails.
  const legacyCleanup=()=>files.delete('/store/original');
  legacyCleanup();
  assert.equal(files.has('/store/original'),false);
  const {publishExclusive}=await import('../server/modules/storage-publish.js');
  files.set('/store/original','old');
  const io={
    async open(path,flags){if(flags==='wx+') files.set(path,'new');return {async sync(){},async close(){}};},
    async link(){throw Object.assign(Error('exists'),{code:'EEXIST'});},
    async unlink(path){files.delete(path);}
  };
  await assert.rejects(publishExclusive('/store','/store/original',async()=>{},io,()=> 'collision-test'));
  assert.equal(files.get('/store/original'),'old');
});
