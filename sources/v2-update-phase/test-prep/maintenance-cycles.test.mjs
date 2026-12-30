import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { migrateMaintenanceCreation } from '../server/database/maintenance-creation-migration.js';
import { migrateMaintenanceCycles } from '../server/database/maintenance-cycle-migration.js';
import { migrateVisitPhotoDecisions, decideVisitPhoto, assertNoRejectedVisitPhotos } from '../server/modules/supervisor/visit-photo-decisions.js';
import { registerCycleDirectory, reviewMachineEligibility, cycleEligibleMachines, listCycleReviewQueue,
  cycleReferences, createMaintenanceCycle, publishMaintenanceArea, getMaintenanceCycleOrder,
  editMaintenanceCycleOrder, listMaintenanceCycles } from '../server/modules/maintenance/maintenance-cycles.js';
import { listAssignedRouteCards, assertOrderAssigned } from '../server/modules/rep/assignment-access.js';
import { findRepVisitCard } from '../server/modules/rep/visit-card-access.js';
import { eligibleMachinesForCycle, cycleCommandIdentity } from '../web-v3/assets/maintenance-cycle-scope.mjs';
const require=createRequire(process.env.MADAR_TEST_PACKAGE_JSON || new URL('../package.json',import.meta.url));
const Database=require('better-sqlite3');
const admin={id:1,role:'admin'}, uid=()=>randomUUID();
function fixture() {
  const db=new Database(':memory:'); db.pragma('foreign_keys=ON');
  db.exec(readFileSync(new URL('../server/database/schema.sql',import.meta.url),'utf8'));
  db.exec(`
    CREATE TABLE maintenance_order_reps(order_id INTEGER NOT NULL REFERENCES maintenance_orders(id),user_id INTEGER NOT NULL REFERENCES users(id),
      assigned_by INTEGER REFERENCES users(id),assigned_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(order_id,user_id));
    ALTER TABLE maintenance_orders ADD COLUMN area TEXT;
    ALTER TABLE maintenance_cards ADD COLUMN reason_id INTEGER;
    CREATE TABLE machine_correction_requests(id INTEGER PRIMARY KEY,machine_id INTEGER,status TEXT,request_type TEXT);
    CREATE TABLE operations_event_outbox(publication_key TEXT PRIMARY KEY,event_type TEXT,payload_json TEXT,occurred_at TEXT);
    INSERT INTO users(id,username,password_hash,full_name,role,assigned_regions_json) VALUES
      (1,'admin','synthetic','Admin','admin','[]'),(2,'rep1','synthetic','Rep 1','rep','["East"]'),
      (3,'rep2','synthetic','Rep 2','rep','["East"]'),(4,'west','synthetic','West','rep','["West"]');
    INSERT INTO employees(id,name,department,user_id) VALUES (20,'Rep 1','Maintenance',2),(21,'Rep 2','Maintenance',3),
      (22,'West','Maintenance',4),(23,'Technician','Maintenance',NULL);
    INSERT INTO clients(id,code,name) VALUES (10,'CIB','CIB'),(11,'OTHER','Other');
    INSERT INTO machines(id,code,name_ar,area,latitude,longitude,is_location_locked,active,deleted_at) VALUES
      (1,'M1','One','East',30,31,1,1,NULL),(2,'M2','Two','East',30,31,1,1,NULL),
      (3,'M3','Future','East',30,31,1,1,NULL),(4,'M4','Unknown','East',30,31,1,1,NULL),
      (5,'M5','Other','East',30,31,1,1,NULL),(6,'M6','Inactive','East',30,31,1,0,NULL),
      (7,'M7','Deleted','East',30,31,1,1,'2020-01-01'),(8,'M8','West','West',30,31,1,1,NULL),
      (9,'M9','Unreviewed','East',30,31,1,1,NULL);
    INSERT INTO client_machines(client_id,machine_id,site_area,active) VALUES
      (10,1,'East',1),(10,2,'East',1),(10,3,'East',1),(10,4,'East',1),(11,5,'East',1),
      (10,6,'East',1),(10,7,'East',1),(10,8,'West',1),(10,9,'East',1);
  `);
  db.transaction(()=>{migrateMaintenanceCreation(db);migrateMaintenanceCycles(db);}).immediate();
  const branch=uid(),area=uid(),site=uid(),west=uid(),westSite=uid();
  const reg=(type,id,extra={})=>registerCycleDirectory(db,admin,type,{id,clientId:10,label:type,sourceRef:'synthetic evidence',...extra},true);
  reg('branches',branch); reg('areas',area,{legacyArea:'East'}); reg('areas',west,{legacyArea:'West'});
  reg('sites',site,{areaId:area,branchId:branch}); reg('sites',westSite,{areaId:west});
  const review=(machineId,kind,effectiveMonth,siteId=site)=>reviewMachineEligibility(db,admin,
    {reviewId:uid(),clientId:10,machineId,kind,effectiveMonth,siteId,sourceType:'owner_review',sourceRef:'synthetic evidence'},true);
  review(1,'month','2026-12'); review(2,'unbounded',null); review(3,'month','2027-01');
  review(4,'unknown',null,null); review(8,'month','2026-11',westSite);
  const makeCycle=()=>createMaintenanceCycle(db,admin,{requestId:uid(),clientId:10,month:'2026-12'},true).cycleId;
  const publish=(cycleId,overrides={})=>publishMaintenanceArea(db,admin,cycleId,{requestId:uid(),areaId:area,branchId:branch,
    siteId:site,repEmployeeId:20,employeeIds:[23],machineIds:[1],plannedDate:'2026-12-15',note:'Synthetic',...overrides},true);
  return {db,branch,area,site,west,westSite,review,makeCycle,publish};
}
const status=n=>err=>err.status===n;
test('source evidence distinguishes explicit unbounded, month boundary, unknown and missing',()=>{
  const f=fixture(), {db,area,branch,site}=f;
  assert.deepEqual(cycleEligibleMachines(db,10,'2026-12',area,branch,site).map(x=>x.id),[1,2]);
  assert.deepEqual(cycleEligibleMachines(db,10,'2027-01',area).map(x=>x.id),[1,2,3]);
  assert.deepEqual(cycleEligibleMachines(db,10,'2026-11',area).map(x=>x.id),[2]);
  assert.deepEqual(listCycleReviewQueue(db,admin).map(x=>[x.machineId,x.reason]),[[4,'unknown_month'],[9,'no_verified_source']]);
  assert.throws(()=>f.review(5,'unbounded',null),status(409));
  assert.throws(()=>f.review(6,'unbounded',null),status(409));
  assert.throws(()=>f.review(7,'unbounded',null),status(409));
  assert.throws(()=>f.review(8,'unbounded',null),status(409));
  assert.throws(()=>cycleEligibleMachines(db,10,'2026-12',area,branch,f.westSite),status(400));
  db.close();
});
test('gate and server authorization fail closed; migrations repeat without changing rows',()=>{
  const f=fixture(),{db}=f;
  assert.throws(()=>createMaintenanceCycle(db,admin,{requestId:uid(),clientId:10,month:'2026-12'}),status(503));
  assert.throws(()=>cycleReferences(db,{id:2,role:'rep'},true),status(403));
  assert.throws(()=>cycleReferences(db,{id:2,role:'admin'},true),status(403));
  const count=db.prepare('SELECT count(*) AS n FROM maintenance_machine_eligibility_reviews').get().n;
  db.transaction(()=>{migrateMaintenanceCreation(db);migrateMaintenanceCycles(db);}).immediate();
  assert.equal(db.prepare('SELECT count(*) AS n FROM maintenance_machine_eligibility_reviews').get().n,count);
  db.close();
});
test('partial selection, persisted dates/notes, replay and conflict',()=>{
  const f=fixture(), {db,area,branch,site}=f;
  const req={requestId:uid(),clientId:10,month:'2026-12'};
  const cycle=createMaintenanceCycle(db,admin,req,true).cycleId;
  assert.equal(createMaintenanceCycle(db,admin,req,true).duplicate,true);
  const input={requestId:uid(),areaId:area,branchId:branch,siteId:site,repEmployeeId:20,employeeIds:[23],
    machineIds:[1],plannedDate:'2026-12-15',note:'Synthetic'};
  const result=publishMaintenanceArea(db,admin,cycle,input,true);
  assert.equal(publishMaintenanceArea(db,admin,cycle,input,true).orderId,result.orderId);
  assert.throws(()=>publishMaintenanceArea(db,admin,cycle,{...input,note:'changed'},true),status(409));
  assert.throws(()=>f.publish(cycle),status(409));
  const detail=getMaintenanceCycleOrder(db,admin,cycle,result.orderId);
  assert.deepEqual(detail.machineIds,[1]); assert.deepEqual(detail.employeeIds,[23]);
  assert.equal(detail.plannedDate,'2026-12-15'); assert.equal(detail.notes,'Synthetic'); assert.equal(detail.repEmployeeId,20);
  assert.equal(listMaintenanceCycles(db,admin).cycles[0].cardCount,1);
  assert.equal(db.prepare('SELECT service_month FROM maintenance_order_scopes WHERE order_id=?').get(result.orderId).service_month,'2026-12');
  db.close();
});
test('empty selection rejects, omitted selection uses eligible only, foreign and future reject',()=>{
  for (const [selection,expected] of [[[],400],[[3],409],[[5],409],[[4],409],[[9],409],[[1,1],400]]) {
    const f=fixture(), cycle=f.makeCycle();
    assert.throws(()=>f.publish(cycle,{machineIds:selection}),status(expected));
    assert.equal(f.db.prepare('SELECT count(*) n FROM maintenance_orders').get().n,0); f.db.close();
  }
  const f=fixture(), cycle=f.makeCycle();
  const input={requestId:uid(),areaId:f.area,repEmployeeId:20,employeeIds:[],plannedDate:null};
  const result=publishMaintenanceArea(f.db,admin,cycle,input,true);
  assert.deepEqual(getMaintenanceCycleOrder(f.db,admin,cycle,result.orderId).machineIds,[1,2]); f.db.close();
});
test('reassignment revokes actual route and late upload access, preserves cards and history',()=>{
  const f=fixture(), {db}=f, cycle=f.makeCycle(), {orderId}=f.publish(cycle);
  const card=listAssignedRouteCards(db,2)[0]; assert.equal(card.machine_id,1);
  assert.deepEqual(listAssignedRouteCards(db,3),[]);
  const rep=id=>({id,assignedRegions:['East']});
  const oldVisit={cardId:card.card_id,regionName:'East',machineCode:'M1',reasonIds:[],maintenanceLines:[],inspectionItems:[]};
  assert.equal(findRepVisitCard(rep(2),oldVisit,db).card_id,card.card_id);
  // Old clients may send the displayed area name. The server accepts it when present.
  db.prepare("UPDATE machines SET area_name='East display' WHERE id=1").run();
  assert.equal(findRepVisitCard(rep(2),{...oldVisit,regionName:'East display'},db).card_id,card.card_id);
  const current=getMaintenanceCycleOrder(db,admin,cycle,orderId);
  const edit={requestId:uid(),repEmployeeId:21,employeeIds:[],plannedDate:'2026-12-16',note:'Reassigned',
    expectedVersion:current.version,expectedSnapshot:current.snapshot};
  editMaintenanceCycleOrder(db,admin,cycle,orderId,edit,true);
  assert.equal(editMaintenanceCycleOrder(db,admin,cycle,orderId,edit,true).duplicate,true);
  assert.throws(()=>editMaintenanceCycleOrder(db,admin,cycle,orderId,{...edit,requestId:uid()},true),status(409));
  assert.deepEqual(listAssignedRouteCards(db,2),[]); assert.equal(listAssignedRouteCards(db,3)[0].card_id,card.card_id);
  assert.throws(()=>assertOrderAssigned(db,orderId,2),status(403));
  assert.throws(()=>findRepVisitCard(rep(2),oldVisit,db),status(403));
  assert.equal(findRepVisitCard(rep(3),oldVisit,db).card_id,card.card_id);
  assert.throws(()=>findRepVisitCard({id:3,assignedRegions:['West']},oldVisit,db),status(403));
  assert.equal(db.prepare('SELECT count(*) n FROM maintenance_cards').get().n,1);
  const events=db.prepare('SELECT payload_json FROM operations_event_outbox ORDER BY rowid').all().map(r=>JSON.parse(r.payload_json));
  assert.deepEqual(events.map(e=>e.recipientUserIds),[[2],[3]]); db.close();
});
test('wrong representative, mismatched region and invalid dates do not create orders',()=>{
  const f=fixture(), cycle=f.makeCycle();
  assert.throws(()=>f.publish(cycle,{repEmployeeId:22}),status(403));
  assert.throws(()=>f.publish(cycle,{plannedDate:'2026-02-30'}),status(400));
  assert.throws(()=>f.publish(cycle,{employeeIds:[999]}),status(400));
  assert.equal(f.db.prepare('SELECT count(*) n FROM maintenance_orders').get().n,0); f.db.close();
});
test('a later unknown review withdraws eligibility without altering historical orders',()=>{
  const f=fixture(), cycle=f.makeCycle(), {orderId}=f.publish(cycle);
  f.review(1,'unknown',null,null);
  assert.deepEqual(cycleEligibleMachines(f.db,10,'2026-12',f.area).map(x=>x.id),[2]);
  assert.deepEqual(getMaintenanceCycleOrder(f.db,admin,cycle,orderId).machineIds,[1]); f.db.close();
});
test('UI rejects missing effective month and retains identity after uncertain requests',()=>{
  const refs={machines:[
    {machineId:'1',clientId:'10',areaId:'a',branchId:'b',siteId:'s',eligibility:'unbounded',effectiveMonth:null},
    {machineId:'2',clientId:'10',areaId:'a',branchId:'b',siteId:'s',eligibility:'month',effectiveMonth:'2026-12'},
    {machineId:'3',clientId:'10',areaId:'a',eligibility:'month',effectiveMonth:'2027-01'},
    {machineId:'4',clientId:'10',areaId:'a',effectiveMonth:null},
    {machineId:'5',clientId:'11',areaId:'a',eligibility:'unbounded',effectiveMonth:null}
  ]};
  assert.deepEqual(eligibleMachinesForCycle(refs,{clientId:'10',month:'2026-12'},'a','b','s').map(x=>x.machineId),['1','2']);
  const ops={}, payload={machineIds:[1]}, first=cycleCommandIdentity(ops,'p',payload,uid);
  assert.equal(cycleCommandIdentity(ops,'p',payload,uid).requestId,first.requestId);
  assert.throws(()=>cycleCommandIdentity(ops,'p',{machineIds:[2]},uid));
});
test('photo decisions are independent and a reshoot blocks visit approval',()=>{
  const db=new Database(':memory:'); db.pragma('foreign_keys=ON');
  db.exec(`CREATE TABLE schema_migrations(version TEXT PRIMARY KEY); CREATE TABLE users(id INTEGER PRIMARY KEY); INSERT INTO users VALUES(1);
    CREATE TABLE rep_visits(id INTEGER PRIMARY KEY,status TEXT);
    CREATE TABLE rep_visit_reviews(visit_id INTEGER PRIMARY KEY,status TEXT);
    CREATE TABLE rep_visit_photos(id INTEGER PRIMARY KEY,visit_id INTEGER);
    INSERT INTO rep_visits VALUES(100,'completed'); INSERT INTO rep_visit_reviews VALUES(100,'pending');
    INSERT INTO rep_visit_photos VALUES(101,100),(102,100);`);
  migrateVisitPhotoDecisions(db);
  decideVisitPhoto(db,100,101,{action:'approve'},1);
  decideVisitPhoto(db,100,102,{action:'reshoot',note:'Synthetic reason'},1);
  assert.throws(()=>assertNoRejectedVisitPhotos(db,100),status(409));
  assert.equal(decideVisitPhoto(db,100,101,{action:'approve'},1).duplicate,true);
  decideVisitPhoto(db,100,102,{action:'approve'},1); assert.doesNotThrow(()=>assertNoRejectedVisitPhotos(db,100));
  db.close();
});

test('legacy and current mobile payloads normalize without inventing photo times or quantities',async()=>{
  const {normalizeVisitInput}=await import('../server/modules/rep/visit-input.js');
  const legacy={visitUuid:uid(),cardId:1,machineCode:'M1',regionName:'East',reasonIds:[],
    capturedAt:'2026-12-15T10:00:00Z',location:{latitude:30,longitude:31,accuracy:10,updatedAt:'2026-12-15T10:00:00Z'}};
  const old=normalizeVisitInput(legacy);
  assert.deepEqual(old.beforeCapturedAt,['2026-12-15T10:00:00.000Z']);
  assert.deepEqual(old.afterCapturedAt,[]); assert.equal(old.inspectionItems,undefined);
  const modern=normalizeVisitInput({...legacy,maintenanceLines:[{reasonId:8,quantity:2,unit:'piece'}],
    inspectionItems:[{reasonId:8,actionTypeId:4,note:'Synthetic'}],
    beforeCapturedAt:['2026-12-15T09:59:00Z'],afterCapturedAt:['2026-12-15T10:01:00Z'],photoPolicyVersion:2});
  assert.deepEqual(modern.maintenanceLines,[{reasonId:8,quantity:2}]);
  assert.deepEqual(modern.reasonIds,[8]); assert.equal(modern.inspectionItems[0].actionTypeId,4);
  assert.throws(()=>normalizeVisitInput({...legacy,maintenanceLines:[{reasonId:8,quantity:0}]}),status(400));
  assert.throws(()=>normalizeVisitInput({...legacy,location:{...legacy.location,latitude:91}}),status(400));
  assert.throws(()=>normalizeVisitInput({...legacy,beforeCapturedAt:[]}),status(400));
});

test('conflicting deployment areas, duplicate mapping and unrecognized fields fail closed',async()=>{
  const f=fixture();
  assert.throws(()=>registerCycleDirectory(f.db,admin,'areas',{id:uid(),clientId:10,label:'Duplicate',
    legacyArea:' east ',sourceRef:'synthetic'},true),status(409));
  f.db.prepare("UPDATE client_machines SET site_area='West' WHERE client_id=10 AND machine_id=1").run();
  assert.deepEqual(cycleEligibleMachines(f.db,10,'2026-12',f.area).map(r=>r.id),[2]);
  assert.throws(()=>f.review(1,'month','2026-12'),status(409));
  const cycle=f.makeCycle();
  assert.throws(()=>publishMaintenanceArea(f.db,admin,cycle,{requestId:uid(),areaId:f.area,repEmployeeId:20,
    machinesIds:[1]},true),status(400));
  const {requireVisitOwner}=await import('../server/modules/rep/assignment-access.js');
  const prior={rep_user_id:2,payload_sha256:'a'.repeat(64)};
  assert.doesNotThrow(()=>requireVisitOwner(prior,2,'a'.repeat(64)));
  assert.throws(()=>requireVisitOwner(prior,3,'a'.repeat(64)),status(409));
  assert.throws(()=>requireVisitOwner(prior,2,'b'.repeat(64)),status(409)); f.db.close();
});
