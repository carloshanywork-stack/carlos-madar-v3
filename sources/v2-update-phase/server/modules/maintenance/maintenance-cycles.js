import { enqueueBusinessEvent } from '../operations-outbox.js';
import { createHash } from 'node:crypto';
import { HttpError, positiveId, allowOnlyKeys } from '../http.js';
import { insertMaintenanceOrderRecords, nextMaintenanceOrderCode } from './order-records.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const fail = (status, message) => { throw new HttpError(status, message); };
const uuid = (v, label) => typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : fail(400, label + ' must be a UUID v4.');
const text = (v, label, max = 200) => typeof v === 'string' && v.trim() && v.trim().length <= max
  ? v.trim() : fail(400, label + ' is required.');
const month = v => typeof v === 'string' && MONTH.test(v) && !v.startsWith('0000-') ? v : fail(400, 'Invalid cycle month.');
const date = v => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return fail(400, 'Invalid planned date.');
  const d = new Date(v + 'T00:00:00.000Z');
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === v ? v : fail(400, 'Invalid planned date.');
};
const note = v => v == null ? '' : typeof v === 'string' && v.length <= 2000 ? v.trim() : fail(400, 'Invalid note.');
const norm = v => String(v ?? '').normalize('NFKC').trim().toLocaleLowerCase('ar');
const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
function ids(v, label, { empty = false } = {}) {
  if (!Array.isArray(v) || (!empty && !v.length) || v.some(n => !Number.isSafeInteger(n) || n < 1) || new Set(v).size !== v.length)
    return fail(400, 'Invalid ' + label + '.');
  return [...v].sort((a,b) => a-b);
}
function admin(db, actor) {
  if (!actor || actor.role !== 'admin' || !Number.isSafeInteger(Number(actor.id)) ||
      !db.prepare("SELECT 1 FROM users WHERE id=? AND role='admin' AND active=1 AND deleted_at IS NULL").get(Number(actor.id)))
    fail(403, 'Administrator access is required.');
  return Number(actor.id);
}
function cib(db, clientId) {
  const id = positiveId(clientId, 'clientId');
  const row = db.prepare("SELECT id,code,name FROM clients WHERE id=? AND code='CIB' COLLATE NOCASE AND deleted_at IS NULL").get(id);
  return row ?? fail(409, 'An active CIB client is required.');
}
function enabledWrite(enabled) {
  if (enabled !== true) fail(503, 'CIB maintenance cycles are disabled pending source review.');
}
function audit(db, actor, action, type, id, value) {
  db.prepare('INSERT INTO audit_log(actor_id,action,entity_type,entity_id,new_values_json) VALUES(?,?,?,?,?)')
    .run(actor, action, type, id, JSON.stringify(value));
}
function replay(db, requestId, actor, kind, payload) {
  const id = uuid(requestId, 'requestId'), fingerprint = hash(payload);
  const prior = db.prepare('SELECT * FROM maintenance_cycle_commands WHERE request_id=?').get(id);
  if (prior && (prior.actor_id !== actor || prior.kind !== kind || prior.fingerprint !== fingerprint))
    fail(409, 'Request identity was already used with different input.');
  return { id, fingerprint, result: prior?.result_id ?? null };
}
function remember(db, command, actor, kind, result) {
  db.prepare('INSERT INTO maintenance_cycle_commands(request_id,actor_id,kind,fingerprint,result_id) VALUES(?,?,?,?,?)')
    .run(command.id, actor, kind, command.fingerprint, String(result));
}

// Directory entries are immutable identities. Corrections require a new reviewed
// entry and a new eligibility review. No V2 timestamps are used as eligibility.
export function registerCycleDirectory(db, actor, type, input, enabled = false) {
  const by = admin(db, actor); enabledWrite(enabled);
  allowOnlyKeys(input, type==='sites' ? ['id','clientId','label','sourceRef','areaId','branchId','legacyCibSiteId'] :
    type==='areas' ? ['id','clientId','label','sourceRef','legacyArea'] : ['id','clientId','label','sourceRef']);
  const id = uuid(input.id, 'id'), clientId = cib(db, input.clientId).id;
  const label = text(input.label, 'label'), source = text(input.sourceRef, 'sourceRef', 500);
  return db.transaction(() => {
    let table, columns, values;
    if (type === 'branches') {
      table = 'maintenance_directory_branches'; columns = ['id','client_id','label','source_ref','verified_by'];
      values = [id,clientId,label,source,by];
    } else if (type === 'areas') {
      const legacyArea=text(input.legacyArea,'legacyArea',160);
      if (db.prepare('SELECT legacy_area FROM maintenance_directory_areas WHERE client_id=? AND id<>?').all(clientId,id)
        .some(r=>norm(r.legacy_area)===norm(legacyArea))) fail(409,'This V2 area is already mapped.');
      table = 'maintenance_directory_areas'; columns = ['id','client_id','label','legacy_area','source_ref','verified_by'];
      values = [id,clientId,label,legacyArea,source,by];
    } else if (type === 'sites') {
      const areaId = uuid(input.areaId,'areaId'), branchId = input.branchId == null ? null : uuid(input.branchId,'branchId');
      if (!db.prepare('SELECT 1 FROM maintenance_directory_areas WHERE id=? AND client_id=?').get(areaId,clientId) ||
          (branchId && !db.prepare('SELECT 1 FROM maintenance_directory_branches WHERE id=? AND client_id=?').get(branchId,clientId)))
        fail(400,'Site references must belong to the selected client.');
      const legacyId = input.legacyCibSiteId == null ? null : positiveId(input.legacyCibSiteId,'legacyCibSiteId');
      if (legacyId && !db.prepare('SELECT 1 FROM cib_public_sites WHERE id=?').get(legacyId)) fail(400,'Legacy site not found.');
      table = 'maintenance_directory_sites'; columns = ['id','client_id','area_id','branch_id','label','source_ref','verified_by','legacy_cib_site_id'];
      values = [id,clientId,areaId,branchId,label,source,by,legacyId];
    } else return fail(400,'Invalid directory type.');
    const previous = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    if (previous) {
      if (columns.some((c,i) => previous[c] !== values[i])) fail(409,'Directory identity already exists with different data.');
      return { id, duplicate: true };
    }
    db.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')})`).run(...values);
    audit(db,by,'maintenance_directory_created','client',clientId,{ id,type,sourceRef:source });
    return { id, duplicate: false };
  }).immediate();
}

export function reviewMachineEligibility(db, actor, input, enabled = false) {
  const by = admin(db,actor); enabledWrite(enabled);
  allowOnlyKeys(input,['reviewId','clientId','machineId','kind','effectiveMonth','siteId','sourceType','sourceRef']);
  const reviewId = uuid(input.reviewId,'reviewId'), clientId = cib(db,input.clientId).id;
  const machineId = positiveId(input.machineId,'machineId'), kind = input.kind;
  if (!['month','unbounded','unknown'].includes(kind)) fail(400,'Invalid eligibility kind.');
  if (kind !== 'month' && input.effectiveMonth !== null) fail(400,'Explicit null effectiveMonth is required.');
  const effective = kind === 'month' ? month(input.effectiveMonth) : null;
  const siteId = input.siteId == null ? null : uuid(input.siteId,'siteId');
  if (kind !== 'unknown' && !siteId) fail(400,'A verified site is required.');
  const sourceType = input.sourceType;
  if (!['owner_review','verified_import'].includes(sourceType)) fail(400,'Invalid evidence source type.');
  const source = text(input.sourceRef,'sourceRef',500);
  return db.transaction(() => {
    const prior = db.prepare('SELECT * FROM maintenance_machine_eligibility_reviews WHERE review_id=?').get(reviewId);
    const values = [clientId,machineId,siteId,kind,effective,sourceType,source,by];
    if (prior) {
      const fields = ['client_id','machine_id','site_id','kind','effective_month','source_type','source_ref','reviewed_by'];
      if (fields.some((f,i)=>prior[f]!==values[i])) fail(409,'Review identity was reused.');
      return { reviewId, duplicate:true };
    }
    const deployment=db.prepare(`SELECT cm.site_area,m.area FROM client_machines cm JOIN machines m ON m.id=cm.machine_id
      WHERE cm.client_id=? AND cm.machine_id=? AND cm.active=1 AND m.active=1 AND m.deleted_at IS NULL`).get(clientId,machineId);
    if (!deployment) fail(409,'Machine is not an active client deployment.');
    if (kind!=='unknown' && (!norm(deployment.site_area) || norm(deployment.site_area)!==norm(deployment.area)))
      fail(409,'Client deployment area conflicts with the machine area.');
    if (siteId) {
      const site = db.prepare(`SELECT s.legacy_cib_site_id,a.legacy_area,m.area FROM maintenance_directory_sites s
        JOIN maintenance_directory_areas a ON a.id=s.area_id AND a.client_id=s.client_id
        JOIN machines m ON m.id=? WHERE s.id=? AND s.client_id=?`).get(machineId,siteId,clientId);
      if (!site || norm(site.legacy_area)!==norm(site.area)) fail(409,'Site area does not match the V2 machine area.');
      if (site.legacy_cib_site_id && !db.prepare('SELECT 1 FROM cib_site_machine_links WHERE site_id=? AND machine_id=?')
        .get(site.legacy_cib_site_id,machineId)) fail(409,'Legacy site is not linked to this machine.');
    }
    if (kind !== 'unknown' && db.prepare(`SELECT 1 FROM maintenance_machine_eligibility_reviews r
      WHERE r.machine_id=? AND r.client_id<>? AND r.kind<>'unknown'
        AND NOT EXISTS (SELECT 1 FROM maintenance_machine_eligibility_reviews newer
          WHERE newer.client_id=r.client_id AND newer.machine_id=r.machine_id AND newer.sequence>r.sequence)`).get(machineId,clientId))
      fail(409,'Machine has a conflicting verified client.');
    db.prepare(`INSERT INTO maintenance_machine_eligibility_reviews
      (review_id,client_id,machine_id,site_id,kind,effective_month,source_type,source_ref,reviewed_by)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(reviewId,...values);
    audit(db,by,'maintenance_eligibility_reviewed','machine',machineId,{reviewId,clientId,siteId,kind,effectiveMonth:effective,sourceType,sourceRef:source});
    return {reviewId,duplicate:false};
  }).immediate();
}

function verifiedMachines(db, clientId) {
  return db.prepare(`SELECT m.id,m.code,m.name_ar,m.area,r.kind,r.effective_month,r.site_id,
      s.area_id,s.branch_id,a.legacy_area,cm.site_area
    FROM maintenance_machine_eligibility_reviews r
    JOIN machines m ON m.id=r.machine_id AND m.active=1 AND m.deleted_at IS NULL
    JOIN client_machines cm ON cm.machine_id=m.id AND cm.client_id=r.client_id AND cm.active=1
    JOIN maintenance_directory_sites s ON s.id=r.site_id AND s.client_id=r.client_id
    JOIN maintenance_directory_areas a ON a.id=s.area_id AND a.client_id=s.client_id
    WHERE r.client_id=? AND r.kind IN ('month','unbounded')
      AND (s.legacy_cib_site_id IS NULL OR EXISTS (SELECT 1 FROM cib_site_machine_links l
        WHERE l.site_id=s.legacy_cib_site_id AND l.machine_id=m.id))
      AND NOT EXISTS (SELECT 1 FROM maintenance_machine_eligibility_reviews n
        WHERE n.client_id=r.client_id AND n.machine_id=r.machine_id AND n.sequence>r.sequence)
    ORDER BY m.code,m.id`).all(clientId).filter(r => norm(r.area)===norm(r.legacy_area) && norm(r.site_area)===norm(r.legacy_area));
}
export function cycleEligibleMachines(db, clientId, cycleMonth, areaId, branchId = null, siteId = null) {
  const client = cib(db,clientId), m = month(cycleMonth);
  const area = db.prepare('SELECT * FROM maintenance_directory_areas WHERE id=? AND client_id=?').get(uuid(areaId,'areaId'),client.id);
  if (!area) fail(400,'Area does not belong to the client.');
  if (branchId && !db.prepare('SELECT 1 FROM maintenance_directory_branches WHERE id=? AND client_id=?').get(uuid(branchId,'branchId'),client.id))
    fail(400,'Branch does not belong to the client.');
  if (siteId) {
    const site = db.prepare('SELECT * FROM maintenance_directory_sites WHERE id=? AND client_id=?').get(uuid(siteId,'siteId'),client.id);
    if (!site || site.area_id!==area.id || (branchId && site.branch_id!==branchId)) fail(400,'Site scope does not match.');
  }
  return verifiedMachines(db,client.id).filter(r => r.area_id===area.id && (!branchId || r.branch_id===branchId)
    && (!siteId || r.site_id===siteId) && (r.kind==='unbounded' || r.effective_month<=m));
}

export function listCycleReviewQueue(db, actor) {
  admin(db,actor);
  const verified = new Map();
  for (const c of db.prepare("SELECT id FROM clients WHERE code='CIB' COLLATE NOCASE AND deleted_at IS NULL").all())
    verified.set(c.id,new Set(verifiedMachines(db,c.id).map(m=>m.id)));
  return db.prepare(`SELECT cm.client_id AS clientId,m.id AS machineId,m.code AS machineCode,
      r.kind,r.site_id AS siteId,r.effective_month AS effectiveMonth,
      (SELECT count(*) FROM client_machines other WHERE other.machine_id=m.id AND other.active=1) AS activeClientLinks
    FROM client_machines cm JOIN clients c ON c.id=cm.client_id AND c.deleted_at IS NULL AND c.code='CIB' COLLATE NOCASE
    JOIN machines m ON m.id=cm.machine_id AND m.active=1 AND m.deleted_at IS NULL
    LEFT JOIN maintenance_machine_eligibility_reviews r ON r.sequence=(
      SELECT sequence FROM maintenance_machine_eligibility_reviews
      WHERE client_id=cm.client_id AND machine_id=m.id ORDER BY sequence DESC LIMIT 1)
    WHERE cm.active=1 ORDER BY m.code,m.id`).all().map(r=>({...r,
      reason: !r.kind ? 'no_verified_source' : r.kind==='unknown' ? 'unknown_month' :
        !verified.get(r.clientId)?.has(r.machineId) ? 'invalid_mapping' : null
    })).filter(r=>r.reason);
}

export function cycleReferences(db, actor, enabled = false) {
  admin(db,actor);
  const clients = db.prepare("SELECT id AS clientId,name AS clientName FROM clients WHERE code='CIB' COLLATE NOCASE AND deleted_at IS NULL").all()
    .map(c=>({...c,clientId:String(c.clientId)}));
  const branches = db.prepare('SELECT id AS branchId,client_id AS clientId,label AS branchName FROM maintenance_directory_branches ORDER BY label,id').all()
    .map(r=>({...r,clientId:String(r.clientId)}));
  const areas = db.prepare('SELECT id AS areaId,client_id AS clientId,label AS areaName FROM maintenance_directory_areas ORDER BY label,id').all()
    .map(r=>({...r,clientId:String(r.clientId)}));
  const sites = db.prepare('SELECT id AS siteId,client_id AS clientId,area_id AS areaId,branch_id AS branchId,label AS siteName FROM maintenance_directory_sites ORDER BY label,id').all()
    .map(r=>({...r,clientId:String(r.clientId)}));
  const representatives = db.prepare(`SELECT e.id AS employeeId,e.name AS employeeName,u.id AS userId FROM employees e
    JOIN users u ON u.id=e.user_id WHERE e.active=1 AND e.deleted_at IS NULL AND u.active=1 AND u.deleted_at IS NULL AND u.role='rep'
    ORDER BY e.name,e.id`).all().map(r=>({...r,employeeId:String(r.employeeId)}));
  const technicians = db.prepare("SELECT id,name FROM employees WHERE department='Maintenance' AND active=1 AND deleted_at IS NULL ORDER BY name,id").all();
  const machines = clients.flatMap(c=>verifiedMachines(db,Number(c.clientId)).map(r=>({
    machineId:String(r.id),machineCode:r.code,clientId:c.clientId,areaId:r.area_id,branchId:r.branch_id,siteId:r.site_id,
    eligibility:r.kind,effectiveMonth:r.effective_month
  })));
  return {enabled,clients,branches,areas,sites,representatives,technicians,machines,reviewCount:listCycleReviewQueue(db,actor).length};
}

export function createMaintenanceCycle(db, actor, input, enabled = false) {
  const by = admin(db,actor); enabledWrite(enabled);
  allowOnlyKeys(input,['requestId','clientId','month']);
  const clientId = cib(db,input.clientId).id, cycleMonth = month(input.month);
  return db.transaction(()=>{
    const command = replay(db,input.requestId,by,'cycle',{clientId,month:cycleMonth});
    if (command.result) return {cycleId:command.result,duplicate:true};
    if (db.prepare('SELECT 1 FROM maintenance_cycles WHERE client_id=? AND month=?').get(clientId,cycleMonth))
      fail(409,'A cycle already exists for this client and month.');
    const id=uuid(input.requestId,'requestId');
    db.prepare('INSERT INTO maintenance_cycles(id,client_id,month,created_by) VALUES(?,?,?,?)').run(id,clientId,cycleMonth,by);
    remember(db,command,by,'cycle',id);
    audit(db,by,'maintenance_cycle_created','client',clientId,{cycleId:id,month:cycleMonth});
    return {cycleId:id,duplicate:false};
  }).immediate();
}

function representative(db, employeeId, areaName) {
  const row=db.prepare(`SELECT u.id,u.assigned_regions_json FROM employees e JOIN users u ON u.id=e.user_id
    WHERE e.id=? AND e.active=1 AND e.deleted_at IS NULL AND u.active=1 AND u.deleted_at IS NULL AND u.role='rep'`)
    .get(positiveId(employeeId,'repEmployeeId'));
  if (!row) fail(400,'Active representative account is required.');
  let regions; try { regions=JSON.parse(row.assigned_regions_json ?? '[]'); } catch { fail(403,'Invalid representative regions.'); }
  if (!Array.isArray(regions) || (regions.length && !regions.some(r=>['*','all','الكل',norm(areaName)].includes(norm(r)))))
    fail(403,'Representative is outside the selected region.');
  return Number(row.id);
}
function technicians(db, raw) {
  const list=ids(raw ?? [],'employeeIds',{empty:true});
  const query=db.prepare("SELECT 1 FROM employees WHERE id=? AND department='Maintenance' AND active=1 AND deleted_at IS NULL");
  if (list.some(id=>!query.get(id))) fail(400,'Invalid maintenance technician.');
  return list;
}

export function publishMaintenanceArea(db, actor, cycleIdInput, input, enabled = false) {
  const by=admin(db,actor); enabledWrite(enabled);
  allowOnlyKeys(input,['requestId','areaId','branchId','siteId','repEmployeeId','machineIds','employeeIds','note','plannedDate']);
  const cycleId=uuid(cycleIdInput,'cycleId'), areaId=uuid(input.areaId,'areaId');
  const branchId=input.branchId == null ? null : uuid(input.branchId,'branchId');
  const siteId=input.siteId == null ? null : uuid(input.siteId,'siteId');
  const repEmployeeId=positiveId(input.repEmployeeId,'repEmployeeId');
  const machineIds=input.machineIds===undefined ? null : ids(input.machineIds,'machineIds');
  const employeeIds=technicians(db,input.employeeIds), notes=note(input.note), plannedDate=date(input.plannedDate);
  const payload={cycleId,areaId,branchId,siteId,repEmployeeId,machineIds,employeeIds,notes,plannedDate};
  return db.transaction(()=>{
    const command=replay(db,input.requestId,by,'publish',payload);
    if (command.result) return {orderId:Number(command.result),duplicate:true};
    const cycle=db.prepare("SELECT * FROM maintenance_cycles WHERE id=? AND status IN ('open','in_progress')").get(cycleId);
    if (!cycle) fail(409,'Cycle is not open.');
    const area=db.prepare('SELECT * FROM maintenance_directory_areas WHERE id=? AND client_id=?').get(areaId,cycle.client_id);
    if (!area) fail(400,'Invalid cycle area.');
    const repId=representative(db,repEmployeeId,area.legacy_area);
    if (db.prepare('SELECT 1 FROM maintenance_cycle_publications WHERE cycle_id=? AND area_id=?').get(cycleId,areaId))
      fail(409,'This cycle area has already been published.');
    const eligible=cycleEligibleMachines(db,cycle.client_id,cycle.month,areaId,branchId,siteId);
    const selected=machineIds ?? eligible.map(m=>m.id), allowed=new Set(eligible.map(m=>m.id));
    if (!selected.length || selected.some(id=>!allowed.has(id))) fail(409,'Selected machine is not eligible for this cycle.');
    // Recheck technicians inside the same write transaction.
    technicians(db,employeeIds);
    const orderCode=nextMaintenanceOrderCode(db);
    const orderId=insertMaintenanceOrderRecords(db,{orderCode,clientId:cycle.client_id,area:area.legacy_area,
      notes,actorId:by,employeeIds,repUserIds:[repId],machineIds:selected});
    db.prepare('INSERT INTO maintenance_order_scopes(order_id,service_month) VALUES(?,?)').run(orderId,cycle.month);
    db.prepare(`INSERT INTO maintenance_cycle_publications(cycle_id,area_id,order_id,branch_id,site_id,planned_date)
      VALUES(?,?,?,?,?,?)`).run(cycleId,areaId,orderId,branchId,siteId,plannedDate);
    db.prepare("UPDATE maintenance_cycles SET status='in_progress',version=version+1 WHERE id=?").run(cycleId);
    remember(db,command,by,'publish',orderId);
    audit(db,by,'create','maintenance_order',orderId,{orderCode,clientId:cycle.client_id,cycleId,areaId,branchId,siteId,
      serviceMonth:cycle.month,plannedDate,employeeIds,repUserIds:[repId],machineIds:selected,notes});
    enqueueBusinessEvent('maintenance.order.assigned',{orderId,orderCode,areas:[area.legacy_area],
      recipientUserIds:[repId],assignedUserIds:[repId],previousUserIds:[]},db);
    return {orderId,duplicate:false};
  }).immediate();
}

function orderDetail(db, cycleId, orderId) {
  const row=db.prepare(`SELECT p.*,o.notes,o.status AS order_status,o.deleted_at,o.order_code,c.month,c.client_id,
    a.legacy_area,a.label AS area_name FROM maintenance_cycle_publications p
    JOIN maintenance_orders o ON o.id=p.order_id JOIN maintenance_cycles c ON c.id=p.cycle_id
    JOIN maintenance_directory_areas a ON a.id=p.area_id WHERE p.cycle_id=? AND p.order_id=?`).get(cycleId,orderId);
  if (!row || row.deleted_at) return fail(404,'Maintenance order not found.');
  const repRows=db.prepare(`SELECT u.id AS user_id,u.full_name,e.id AS employee_id FROM maintenance_order_reps r
    JOIN users u ON u.id=r.user_id LEFT JOIN employees e ON e.user_id=u.id
    WHERE r.order_id=? ORDER BY u.id`).all(orderId);
  const employeeIds=db.prepare('SELECT employee_id FROM maintenance_order_technicians WHERE order_id=? ORDER BY employee_id')
    .all(orderId).map(r=>r.employee_id);
  const machineIds=db.prepare('SELECT machine_id FROM maintenance_cards WHERE order_id=? AND deleted_at IS NULL ORDER BY machine_id')
    .all(orderId).map(r=>r.machine_id);
  const result={orderId:Number(orderId),orderCode:row.order_code,areaId:row.area_id,areaName:row.area_name,
    branchId:row.branch_id,siteId:row.site_id,plannedDate:row.planned_date,notes:row.notes ?? '',
    version:row.version,status:row.order_status,repEmployeeId:repRows[0]?.employee_id ?? null,
    repName:repRows.map(r=>r.full_name).join('، '),employeeIds,machineIds};
  return {...result,snapshot:hash({...result,repUserIds:repRows.map(r=>r.user_id)})};
}

export function getMaintenanceCycleOrder(db, actor, cycleId, orderId) {
  admin(db,actor);
  return orderDetail(db,uuid(cycleId,'cycleId'),positiveId(orderId,'orderId'));
}

export function listMaintenanceCycles(db, actor) {
  admin(db,actor);
  return {cycles:db.prepare(`SELECT c.*,cl.name AS client_name FROM maintenance_cycles c
    JOIN clients cl ON cl.id=c.client_id ORDER BY c.month DESC,c.id`).all().map(c=>{
      const publishedAreas=db.prepare('SELECT p.order_id FROM maintenance_cycle_publications p JOIN maintenance_orders o ON o.id=p.order_id WHERE p.cycle_id=? AND o.deleted_at IS NULL ORDER BY p.area_id')
        .all(c.id).map(p=>orderDetail(db,c.id,p.order_id));
      return {cycleId:c.id,clientId:String(c.client_id),clientName:c.client_name,month:c.month,status:c.status,
        version:c.version,orderCount:publishedAreas.length,cardCount:publishedAreas.reduce((n,p)=>n+p.machineIds.length,0),publishedAreas};
    })};
}

export function editMaintenanceCycleOrder(db, actor, cycleIdInput, orderIdInput, input, enabled = false) {
  const by=admin(db,actor); enabledWrite(enabled);
  allowOnlyKeys(input,['requestId','repEmployeeId','employeeIds','note','plannedDate','expectedVersion','expectedSnapshot']);
  const cycleId=uuid(cycleIdInput,'cycleId'), orderId=positiveId(orderIdInput,'orderId');
  const repEmployeeId=positiveId(input.repEmployeeId,'repEmployeeId'), employeeIds=technicians(db,input.employeeIds);
  const notes=note(input.note), plannedDate=date(input.plannedDate);
  const payload={cycleId,orderId,repEmployeeId,employeeIds,notes,plannedDate,expectedVersion:input.expectedVersion,
    expectedSnapshot:input.expectedSnapshot};
  return db.transaction(()=>{
    const command=replay(db,input.requestId,by,'edit',payload);
    if (command.result) return {orderId:Number(command.result),duplicate:true};
    const current=orderDetail(db,cycleId,orderId);
    if (current.status!=='in_progress' || current.version!==input.expectedVersion || current.snapshot!==input.expectedSnapshot)
      fail(409,'The order changed. Reload it before editing.');
    const area=db.prepare('SELECT legacy_area FROM maintenance_directory_areas WHERE id=?').get(current.areaId);
    const repId=representative(db,repEmployeeId,area.legacy_area);
    db.prepare('UPDATE maintenance_orders SET notes=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(notes,orderId);
    const previousUserIds=db.prepare('SELECT user_id FROM maintenance_order_reps WHERE order_id=? ORDER BY user_id')
      .all(orderId).map(r=>r.user_id);
    db.prepare('DELETE FROM maintenance_order_reps WHERE order_id=?').run(orderId);
    db.prepare('INSERT INTO maintenance_order_reps(order_id,user_id,assigned_by) VALUES(?,?,?)').run(orderId,repId,by);
    db.prepare('DELETE FROM maintenance_order_technicians WHERE order_id=?').run(orderId);
    const add=db.prepare('INSERT INTO maintenance_order_technicians(order_id,employee_id) VALUES(?,?)');
    for (const id of employeeIds) add.run(orderId,id);
    db.prepare('UPDATE maintenance_cycle_publications SET planned_date=?,version=version+1 WHERE order_id=?').run(plannedDate,orderId);
    db.prepare('UPDATE maintenance_cycles SET version=version+1 WHERE id=?').run(cycleId);
    remember(db,command,by,'edit',orderId);
    audit(db,by,'maintenance_cycle_order_edited','maintenance_order',orderId,{previous:current,repUserId:repId,employeeIds,notes,plannedDate});
    if (!previousUserIds.includes(repId)) {
      const orderCode=db.prepare('SELECT order_code FROM maintenance_orders WHERE id=?').get(orderId).order_code;
      enqueueBusinessEvent('maintenance.order.assigned',{orderId,orderCode,areas:[area.legacy_area],
        recipientUserIds:[repId],assignedUserIds:[repId],previousUserIds},db);
    }
    return {orderId,duplicate:false};
  }).immediate();
}

export function getMaintenanceCycleProgress(db,actor,cycleId,orderId) {
  const order=getMaintenanceCycleOrder(db,actor,cycleId,orderId);
  const cards=db.prepare(`SELECT c.id,c.status,m.code,m.name_ar FROM maintenance_cards c
    JOIN machines m ON m.id=c.machine_id WHERE c.order_id=? AND c.deleted_at IS NULL ORDER BY m.code,c.id`).all(order.orderId);
  const visits=db.prepare(`SELECT v.id,v.card_id,v.visit_uuid,v.captured_at,r.status,r.review_note
    FROM rep_visits v JOIN rep_visit_reviews r ON r.visit_id=v.id
    WHERE v.order_id=? AND v.status='completed' ORDER BY v.id DESC`).all(order.orderId);
  const photoQuery=db.prepare(`SELECT p.id,p.phase,p.ordinal,
    (SELECT d.decision FROM rep_visit_photo_decisions d WHERE d.photo_id=p.id ORDER BY d.id DESC LIMIT 1) AS decision
    FROM rep_visit_photos p WHERE p.visit_id=? ORDER BY p.phase,p.ordinal`);
  const byCard=new Map();
  for(const v of visits) {
    const list=byCard.get(v.card_id) ?? [];
    list.push({id:v.id,visitUuid:v.visit_uuid,capturedAt:v.captured_at,status:v.status,note:v.review_note,
      photos:photoQuery.all(v.id).map(p=>({id:p.id,phase:p.phase,ordinal:p.ordinal+1,decision:p.decision}))});
    byCard.set(v.card_id,list);
  }
  return {orderId:order.orderId,orderCode:order.orderCode,areaName:order.areaName,repName:order.repName,
    plannedDate:order.plannedDate,cards:cards.map(c=>({id:c.id,code:c.code,name:c.name_ar,status:c.status,visits:byCard.get(c.id) ?? []}))};
}
