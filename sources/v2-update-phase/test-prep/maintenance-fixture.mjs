import { randomUUID } from 'node:crypto';
import { createMemoryDatabase } from '../server/integrations/v3/maintenance/memory-database.mjs';
import { createMemoryMaintenanceApi } from '../server/integrations/v3/maintenance/memory-api.mjs';
import { registerCycleDirectory, reviewMachineEligibility } from '../server/modules/maintenance/maintenance-cycles.js';

const uid=()=>randomUUID();
const admin={id:1,role:'admin'};
export function fixture() {
  const db=createMemoryDatabase();
  db.exec(`
    INSERT INTO users(id,username,password_hash,full_name,role,assigned_regions_json) VALUES
      (1,'admin','synthetic','Admin','admin','[]'),(2,'rep1','synthetic','Rep 1','rep','["East"]'),
      (3,'rep2','synthetic','Rep 2','rep','["East"]'),(4,'west','synthetic','West','rep','["West"]');
    INSERT INTO employees(id,name,department,user_id) VALUES
      (20,'Rep 1','Maintenance',2),(21,'Rep 2','Maintenance',3),(22,'West','Maintenance',4),(23,'Tech','Maintenance',NULL);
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
  const branch=uid(),area=uid(),site=uid(),west=uid(),westSite=uid();
  const reg=(type,id,extra={})=>registerCycleDirectory(db,admin,type,{id,clientId:10,label:type,sourceRef:'synthetic evidence',...extra},true);
  reg('branches',branch,{label:'East branch'});reg('areas',area,{label:'East',legacyArea:'East'});reg('areas',west,{label:'West',legacyArea:'West'});
  reg('sites',site,{label:'East site',areaId:area,branchId:branch});reg('sites',westSite,{label:'West site',areaId:west});
  const review=(machineId,kind,effectiveMonth,siteId=site)=>reviewMachineEligibility(db,admin,
    {reviewId:uid(),clientId:10,machineId,kind,effectiveMonth,siteId,sourceType:'owner_review',sourceRef:'synthetic evidence'},true);
  review(1,'month','2026-12');review(2,'unbounded',null);review(3,'month','2027-01');
  review(4,'unknown',null,null);review(8,'month','2026-11',westSite);
  const api=createMemoryMaintenanceApi(db,1), rep=createMemoryMaintenanceApi(db,2), other=createMemoryMaintenanceApi(db,3);
  const post=(api,path,body,method='POST')=>api.request(path,{method,body:JSON.stringify(body)});
  const base='/api/v3/admin/maintenance';
  const create=()=>post(api,base+'/cycles',{requestId:uid(),clientId:10,month:'2026-12'});
  const publish=(cycleId,over={})=>post(api,base+'/cycles/'+cycleId+'/areas',
    {requestId:uid(),areaId:area,branchId:branch,siteId:site,repEmployeeId:20,employeeIds:[23],
      machineIds:[1],plannedDate:'2026-12-15',note:'Synthetic',...over});
  const visit=cardId=>({visitUuid:uid(),cardId,machineCode:'M1',regionName:'East',machineCondition:'working',
    reasonIds:[],notes:'Synthetic visit',capturedAt:'2026-12-15T10:00:00Z',photoPolicyVersion:2,
    beforeCapturedAt:['2026-12-15T09:00:00Z'],afterCapturedAt:['2026-12-15T10:00:00Z'],
    location:{latitude:30,longitude:31,accuracy:5,updatedAt:'2026-12-15T10:00:00Z'}});
  return {db,api,rep,other,branch,area,site,west,westSite,review,post,base,create,publish,visit,
    count:table=>db.prepare('SELECT count(*) n FROM '+table).get().n};
}
