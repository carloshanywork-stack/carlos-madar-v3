import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
process.env.NODE_ENV='test';
process.env.MADAR_V2_DATABASE_PATH=':memory:';
process.env.MADAR_V2_JWT_SECRET='synthetic-test-only-key-never-used-in-production';
delete process.env.STORAGE_MOUNT_PATH;
const require=createRequire(process.env.MADAR_TEST_PACKAGE_JSON || new URL('../package.json',import.meta.url));
const Database=require('better-sqlite3');
test('actual V2 create retains explicit selection and replays without duplicate orders',async()=>{
  const {createMaintenanceOrder}=await import('../server/modules/maintenance/service.js');
  const {initializeDatabase}=await import('../server/database/init.js');
  const db=new Database(':memory:'); db.pragma('foreign_keys=ON');
  initializeDatabase({database:db,initialAdminPassword:null});
  db.exec(`INSERT INTO users(id,username,password_hash,full_name,role) VALUES
      (1,'admin','synthetic','Admin','admin'),(2,'rep','synthetic','Rep','rep');
    INSERT INTO employees(id,name,department) VALUES(3,'Technician','Maintenance');
    INSERT INTO clients(id,code,name) VALUES(10,'CIB','CIB'),(11,'OTHER','Other');
    INSERT INTO machines(id,code,name_ar,area) VALUES(1,'M1','One','East'),(2,'M2','Two','East'),(3,'M3','Three','East');
    INSERT INTO client_machines(client_id,machine_id,site_area) VALUES(10,1,'East'),(10,2,'East'),(11,3,'East');`);
  const payload={clientId:10,area:'East',employeeIds:[3],repUserIds:[2],machineIds:[1],notes:'Synthetic',
    requestId:randomUUID(),serviceMonth:'2026-12'};
  const first=createMaintenanceOrder(payload,1,db);
  const second=createMaintenanceOrder(payload,1,db);
  assert.equal(second.creationReplayed,true);
  assert.equal(db.prepare('SELECT count(*) n FROM maintenance_orders').get().n,1);
  assert.deepEqual(db.prepare('SELECT machine_id FROM maintenance_cards').all().map(x=>x.machine_id),[1]);
  assert.throws(()=>createMaintenanceOrder({...payload,requestId:randomUUID(),machineIds:[3]},1,db));
  assert.throws(()=>createMaintenanceOrder({...payload,requestId:randomUUID(),machineIds:[]},1,db));
  assert.equal(db.prepare('SELECT count(*) n FROM maintenance_orders').get().n,1);
  assert.equal(first.id,second.id); db.close();
});

test('fully initialized V2 reads a new cycle order and keeps its original records on repeat initialization',async()=>{
  const {initializeDatabase}=await import('../server/database/init.js');
  const {getMaintenanceOrder}=await import('../server/modules/maintenance/service.js');
  const {registerCycleDirectory,reviewMachineEligibility,createMaintenanceCycle,publishMaintenanceArea}=await import('../server/modules/maintenance/maintenance-cycles.js');
  const db=new Database(':memory:'); db.pragma('foreign_keys=ON');
  initializeDatabase({database:db,initialAdminPassword:null});
  db.exec(`INSERT INTO users(id,username,password_hash,full_name,role,assigned_regions_json) VALUES
    (1,'admin','synthetic','Admin','admin','[]'),(2,'rep','synthetic','Rep','rep','["East"]');
    INSERT INTO employees(id,name,department,user_id) VALUES(3,'Rep','Maintenance',2);
    INSERT INTO clients(id,code,name) VALUES(10,'CIB','CIB');
    INSERT INTO machines(id,code,name_ar,area) VALUES(1,'M1','One','East');
    INSERT INTO client_machines(client_id,machine_id,site_area) VALUES(10,1,'East');`);
  const actor={id:1,role:'admin'}, areaId=randomUUID(),siteId=randomUUID();
  registerCycleDirectory(db,actor,'areas',{id:areaId,clientId:10,label:'East',legacyArea:'East',sourceRef:'synthetic'},true);
  registerCycleDirectory(db,actor,'sites',{id:siteId,clientId:10,areaId,label:'Site',sourceRef:'synthetic'},true);
  reviewMachineEligibility(db,actor,{reviewId:randomUUID(),clientId:10,machineId:1,siteId,kind:'unbounded',
    effectiveMonth:null,sourceType:'owner_review',sourceRef:'synthetic'},true);
  const {cycleId}=createMaintenanceCycle(db,actor,{requestId:randomUUID(),clientId:10,month:'2026-12'},true);
  const {orderId}=publishMaintenanceArea(db,actor,cycleId,{requestId:randomUUID(),areaId,siteId,repEmployeeId:3,
    employeeIds:[],machineIds:[1],plannedDate:'2026-12-15',note:'Synthetic'},true);
  const order=getMaintenanceOrder(orderId,db);
  assert.equal(order.service_month,'2026-12'); assert.equal(order.cards.length,1);
  assert.equal(order.representatives[0].id,2);
  initializeDatabase({database:db,initialAdminPassword:null});
  assert.equal(getMaintenanceOrder(orderId,db).cards[0].machine_id,1);
  assert.equal(db.pragma('integrity_check',{simple:true}),'ok');
  assert.deepEqual(db.pragma('foreign_key_check'),[]); db.close();
});
