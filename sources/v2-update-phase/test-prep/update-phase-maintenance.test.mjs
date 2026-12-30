import { png } from './synthetic-photo.mjs';
import { fixture } from './maintenance-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { createMemoryDatabase } from '../server/integrations/v3/maintenance/memory-database.mjs';
import { createMemoryMaintenanceApi } from '../server/integrations/v3/maintenance/memory-api.mjs';
import { registerCycleDirectory, reviewMachineEligibility, cycleEligibleMachines } from '../server/modules/maintenance/maintenance-cycles.js';
import { createPhaseOriginalReader } from '../server/integrations/v3/files/approved-original-reader.mjs';
import { createPhaseDraftStore } from '../server/integrations/v3/files/local-draft-store.mjs';
import { openPhaseFileReader } from '../server/integrations/v3/files/v2-file-reader.mjs';
import { resolvePhaseStorage, readPhaseDatabaseBytes } from '../server/config/update-phase-paths.js';
import { eligibleMachinesForCycle, cycleCommandIdentity, buildCyclePublication } from '../web-v3/assets/maintenance-cycle-scope.mjs';
import { openCycleProgress } from '../web-v3/assets/maintenance-cycle-progress.mjs';

const uid=()=>randomUUID(), status=n=>e=>e.status===n;
const admin={id:1,role:'admin'};

async function order(f) {
  const {cycleId}=await f.create(), {orderId}=await f.publish(cycleId);
  const card=f.rep.workflow.route(2)[0].card_id;
  return {cycleId,orderId,card};
}
const photos=()=>({before:[png(10)],after:[png(20)]});

test('external storage and databases cannot be opened',()=>{
  for(const fn of [resolvePhaseStorage,readPhaseDatabaseBytes,createPhaseDraftStore,openPhaseFileReader])assert.throws(fn);
  const reader=createPhaseOriginalReader();
  assert.equal(reader.availability('legacy/photo.jpg'),'unavailable_in_update_phase');
  assert.throws(()=>reader.availability('../original'));
  return assert.rejects(reader.read('legacy/photo.jpg'));
});
test('eligible machines use explicit evidence, client, area, branch and inclusive month',async()=>{
  const f=fixture();
  try {
    const refs=await f.api.request(f.base+'/cycle-references');
    assert.deepEqual(cycleEligibleMachines(f.db,10,'2026-12',f.area,f.branch,f.site).map(x=>x.id),[1,2]);
    assert.deepEqual(cycleEligibleMachines(f.db,10,'2026-11',f.area).map(x=>x.id),[2]);
    assert.deepEqual(cycleEligibleMachines(f.db,10,'2027-01',f.area).map(x=>x.id),[1,2,3]);
    assert.deepEqual(eligibleMachinesForCycle(refs,{clientId:'10',month:'2026-12'},f.area,f.branch,f.site).map(x=>x.machineId),['1','2']);
    assert.equal(refs.reviewCount,2);
    assert.throws(()=>cycleEligibleMachines(f.db,10,'2026-12',f.area,f.branch,f.westSite),status(400));
    assert.throws(()=>cycleEligibleMachines(f.db,11,'2026-12',f.area),status(409));
  } finally {f.db.close();}
});
test('disabled gate and unauthorized actors cannot create or read admin cycles',async()=>{
  const f=fixture();
  try {
    const {createMaintenanceCycle}=await import('../server/modules/maintenance/maintenance-cycles.js');
    assert.throws(()=>createMaintenanceCycle(f.db,admin,{requestId:uid(),clientId:10,month:'2026-12'}),status(503));
    await assert.rejects(f.rep.request(f.base+'/cycles'),status(403));
    await assert.rejects(f.post(f.rep,f.base+'/cycles',{requestId:uid(),clientId:10,month:'2026-12'}),status(403));
    await assert.rejects(f.api.request('https://external.invalid/api'),status(400));
  } finally {f.db.close();}
});
test('partial selection, saved fields, replay and command conflict',async()=>{
  const f=fixture();
  try {
    const cmd={requestId:uid(),clientId:10,month:'2026-12'};
    const first=await f.post(f.api,f.base+'/cycles',cmd);
    assert.equal((await f.post(f.api,f.base+'/cycles',cmd)).cycleId,first.cycleId);
    const input={requestId:uid(),areaId:f.area,branchId:f.branch,siteId:f.site,repEmployeeId:20,
      employeeIds:[23],machineIds:[1],plannedDate:'2026-12-15',note:'Saved'};
    const path=f.base+'/cycles/'+first.cycleId+'/areas';
    const result=await f.post(f.api,path,input);
    assert.equal((await f.post(f.api,path,input)).orderId,result.orderId);
    await assert.rejects(f.post(f.api,path,{...input,note:'Changed'}),status(409));
    const detail=await f.api.request(f.base+'/cycles/'+first.cycleId+'/orders/'+result.orderId);
    assert.deepEqual(detail.machineIds,[1]);assert.equal(detail.notes,'Saved');
    assert.equal(detail.plannedDate,'2026-12-15');assert.equal(detail.repEmployeeId,20);
    assert.equal(f.count('maintenance_orders'),1);assert.equal(f.count('maintenance_cards'),1);
    assert.equal(f.rep.workflow.route(2).length,1);assert.equal(f.other.workflow.route(3).length,0);
  } finally {f.db.close();}
});
test('empty, foreign, future, unknown, duplicate and wrong region selections fail atomically',async()=>{
  for(const [selection,code] of [[[],400],[[3],409],[[4],409],[[5],409],[[9],409],[[1,1],400]]) {
    const f=fixture();
    try {
      const {cycleId}=await f.create();
      await assert.rejects(f.publish(cycleId,{machineIds:selection}),status(code));
      assert.equal(f.count('maintenance_orders'),0);
    } finally {f.db.close();}
  }
  const f=fixture();
  try {
    const {cycleId}=await f.create();
    await assert.rejects(f.publish(cycleId,{repEmployeeId:22}),status(403));
    await assert.rejects(f.publish(cycleId,{plannedDate:'2026-02-30'}),status(400));
    assert.equal(f.count('maintenance_orders'),0);
  } finally {f.db.close();}
});
test('omitted selection retains legacy all-eligible contract; UI always sends an explicit list',async()=>{
  const f=fixture();
  try {
    const {cycleId}=await f.create();
    const {orderId}=await f.publish(cycleId,{machineIds:undefined});
    const detail=await f.api.request(f.base+'/cycles/'+cycleId+'/orders/'+orderId);
    assert.deepEqual(detail.machineIds,[1,2]);
  } finally {f.db.close();}
});
test('unknown review withdraws eligibility without rewriting prior orders',async()=>{
  const f=fixture();
  try {
    const {cycleId,orderId}=await order(f);
    f.review(1,'unknown',null,null);
    assert.deepEqual(cycleEligibleMachines(f.db,10,'2026-12',f.area).map(x=>x.id),[2]);
    assert.deepEqual((await f.api.request(f.base+'/cycles/'+cycleId+'/orders/'+orderId)).machineIds,[1]);
  } finally {f.db.close();}
});
test('uncertain UI command retains identity and rejects changed input',()=>{
  const ops={},payload={machineIds:[1]};
  const first=cycleCommandIdentity(ops,'publish',payload,uid);
  assert.equal(cycleCommandIdentity(ops,'publish',payload,uid).requestId,first.requestId);
  assert.throws(()=>cycleCommandIdentity(ops,'publish',{machineIds:[2]},uid));
});
test('interrupted upload rolls back blobs and references; retry and lost response are idempotent',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f), input=f.visit(card), bundle=photos();
    assert.throws(()=>f.rep.workflow.submit(2,input,bundle,{failBeforeCommit:true}),/SIMULATED_INTERRUPTION/);
    for(const table of ['rep_visits','rep_visit_photos','phase_photo_blobs'])assert.equal(f.count(table),0);
    const result=f.rep.workflow.submit(2,input,bundle);
    const retry=f.rep.workflow.submit(2,input,bundle);
    assert.equal(retry.visitId,result.visitId);assert.equal(retry.duplicate,true);
    assert.equal(f.count('rep_visits'),1);assert.equal(f.count('rep_visit_photos'),2);
    assert.equal(f.count('phase_photo_blobs'),2);
    assert.throws(()=>f.rep.workflow.submit(2,input,{...bundle,after:[png(30)]}),status(409));
    assert.throws(()=>f.rep.workflow.submit(2,{...input,visitUuid:uid()},bundle),status(409));
    assert.throws(()=>f.other.workflow.submit(3,input,bundle),status(403));
  } finally {f.db.close();}
});
test('invalid, truncated and missing images fail without writing; legacy photo contract remains distinct',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f), input=f.visit(card), bundle=photos();
    for(const invalid of [Buffer.alloc(0),png().subarray(0,40),Buffer.from('not an image')]) {
      assert.throws(()=>f.rep.workflow.submit(2,input,{...bundle,before:[invalid]}),status(400));
    }
    assert.throws(()=>f.rep.workflow.submit(2,input,{...bundle,after:[]}),status(400));
    const legacy={...input,photoPolicyVersion:undefined,beforeCapturedAt:undefined,afterCapturedAt:undefined};
    const result=f.rep.workflow.submit(2,legacy,{before:[png(1),png(2),png(3)],after:[]});
    assert.ok(result.visitId);assert.equal(f.count('rep_visit_photos'),3);
  } finally {f.db.close();}
});
test('reassignment revokes old route and rejects late upload; stale edits conflict',async()=>{
  const f=fixture();
  try {
    const {cycleId,orderId,card}=await order(f), input=f.visit(card);
    const path=f.base+'/cycles/'+cycleId+'/orders/'+orderId;
    const detail=await f.api.request(path);
    const edit={requestId:uid(),repEmployeeId:21,employeeIds:[],plannedDate:'2026-12-16',note:'Reassigned',
      expectedVersion:detail.version,expectedSnapshot:detail.snapshot};
    await f.post(f.api,path,edit,'PATCH');
    assert.equal((await f.post(f.api,path,edit,'PATCH')).duplicate,true);
    await assert.rejects(f.post(f.api,path,{...edit,requestId:uid()},'PATCH'),status(409));
    assert.equal(f.rep.workflow.route(2).length,0);assert.equal(f.other.workflow.route(3)[0].card_id,card);
    assert.throws(()=>f.rep.workflow.submit(2,input,photos()),status(403));
    const result=f.other.workflow.submit(3,input,photos());assert.ok(result.visitId);
    assert.equal(f.count('rep_visits'),1);
  } finally {f.db.close();}
});
test('independent photo decisions, permission checks, approval and subsequent reads',async()=>{
  const f=fixture();
  try {
    const {cycleId,orderId,card}=await order(f);
    const {visitId}=f.rep.workflow.submit(2,f.visit(card),photos());
    const progress=f.base+'/cycles/'+cycleId+'/orders/'+orderId+'/progress';
    const read=()=>f.api.request(progress);
    let visit=(await read()).cards[0].visits[0];
    assert.equal(visit.status,'pending');assert.equal(visit.photos.length,2);
    const [a,b]=visit.photos;
    const decision=(photo,action,note)=>f.post(f.api,'/api/supervisor/visits/'+visitId+'/photos/'+photo.id+'/review',{action,note});
    const review=action=>f.post(f.api,'/api/supervisor/visits/'+visitId+'/review',{action});
    await assert.rejects(f.post(f.rep,'/api/supervisor/visits/'+visitId+'/photos/'+a.id+'/review',{action:'approve'}),status(403));
    await assert.rejects(review('approve'),status(409));
    await decision(a,'approve');assert.equal((await decision(a,'approve')).duplicate,true);
    await decision(b,'reshoot','Synthetic blur');
    await assert.rejects(review('approve'),status(409));
    visit=(await read()).cards[0].visits[0];
    assert.deepEqual(visit.photos.map(p=>p.decision),['approve','reshoot']);
    await decision(b,'approve');await review('approve');
    const final=await read();assert.equal(final.cards[0].status,'completed');
    assert.equal(final.cards[0].visits[0].status,'approved');
    await assert.rejects(review('approve'),status(409));
    const cardPhotos=await f.api.request('/api/v3/update-phase/files/card/'+card+'/photos');
    assert.equal(cardPhotos.photos.length,2);assert.ok(cardPhotos.photos.every(p=>p.availability==='available'));
    const photoPath='/api/v3/update-phase/files/visit_photo/'+a.id;
    assert.equal((await f.api.request(photoPath)).availability,'available');
    const response=await f.api.authorizedFetch(photoPath+'/content');
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),photos().after[0]);
  } finally {f.db.close();}
});
test('missing historical files remain referenced and missing blobs prevent approval',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f);
    f.db.prepare('UPDATE maintenance_cards SET before_photos_json=? WHERE id=?').run(JSON.stringify(['legacy/missing.jpg']),card);
    const refs=await f.api.request('/api/v3/update-phase/files/card/'+card+'/photos');
    assert.equal(refs.photos[0].availability,'unavailable_in_update_phase');
    const {visitId}=f.rep.workflow.submit(2,f.visit(card),photos());
    const ids=f.db.prepare('SELECT id FROM rep_visit_photos WHERE visit_id=?').all(visitId);
    for(const {id} of ids)f.api.workflow.decide(1,visitId,id,{action:'approve'});
    f.db.prepare('DELETE FROM phase_photo_blobs WHERE stored_path=(SELECT stored_path FROM rep_visit_photos WHERE id=?)').run(ids[0].id);
    assert.throws(()=>f.api.workflow.review(1,visitId,{action:'approve'}),status(409));
    assert.deepEqual(JSON.parse(f.db.prepare('SELECT before_photos_json j FROM maintenance_cards WHERE id=?').get(card).j),['legacy/missing.jpg']);
    assert.equal(f.count('rep_visit_photos'),2);
  } finally {f.db.close();}
});
test('a reshoot preserves old visit and photos and accepts a new visit identity',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f), input=f.visit(card);
    const {visitId}=f.rep.workflow.submit(2,input,photos());
    assert.throws(()=>f.api.workflow.review(1,visitId,{action:'reshoot'}),status(400));
    f.api.workflow.review(1,visitId,{action:'reshoot',note:'Synthetic reason'});
    f.rep.workflow.submit(2,{...input,visitUuid:uid()},photos());
    assert.equal(f.count('rep_visits'),2);assert.equal(f.count('rep_visit_photos'),4);
    assert.equal(f.count('phase_photo_blobs'),4);
  } finally {f.db.close();}
});
test('a conflicting stored blob fails replay without overwriting the original',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f), input=f.visit(card);
    f.rep.workflow.submit(2,input,photos());
    const key='memory:'+input.visitUuid+':before:0', original=png(10);
    const corrupt=png(99);
    f.db.prepare('UPDATE phase_photo_blobs SET bytes=? WHERE stored_path=?').run(corrupt,key);
    assert.throws(()=>f.rep.workflow.submit(2,input,photos()),status(409));
    const photo=f.db.prepare('SELECT id,visit_id FROM rep_visit_photos WHERE stored_path=?').get(key);
    assert.throws(()=>f.api.workflow.decide(1,photo.visit_id,photo.id,{action:'approve'}),status(409));
    const row=f.db.prepare('SELECT bytes,sha256 FROM phase_photo_blobs WHERE stored_path=?').get(key);
    assert.deepEqual(Buffer.from(row.bytes),corrupt);
    assert.equal(row.sha256,createHash('sha256').update(original).digest('hex'));
  } finally {f.db.close();}
});

test('synthetic mobile contract reads assignment and review status across reconstructed clients',async()=>{
  const f=fixture();
  try {
    const {cycleId,orderId,card}=await order(f);
    const route=await f.rep.request('/api/rep/today-route');
    assert.equal(route.summary.totalMachines,1);
    assert.equal(route.regions[0].machines[0].cardId,card);
    assert.equal((await f.other.request('/api/rep/today-route')).summary.totalMachines,0);
    const input=f.visit(card), body={visit:JSON.stringify(input),
      files:[{fieldname:'beforePhoto',buffer:png(10)},{fieldname:'afterPhoto',buffer:png(20)}]};
    const first=await f.rep.request('/api/rep/sync-visit',{method:'POST',body});
    assert.equal(first.status,'pending_review');
    // Reconstruct the transport, retaining the same in-memory server state.
    const restarted=createMemoryMaintenanceApi(f.db,2);
    const retry=await restarted.request('/api/rep/sync-visit',{method:'POST',body});
    assert.equal(retry.idempotent,true);
    const statusPath='/api/rep/visits/'+input.visitUuid+'/review-status';
    assert.equal((await restarted.request(statusPath)).status,'pending_review');
    await assert.rejects(f.other.request(statusPath),status(404));
    const visit=(await f.api.request(f.base+'/cycles/'+cycleId+'/orders/'+orderId+'/progress')).cards[0].visits[0];
    for(const photo of visit.photos)f.api.workflow.decide(1,visit.id,photo.id,{action:'approve'});
    f.api.workflow.review(1,visit.id,{action:'approve'});
    assert.equal((await restarted.request(statusPath)).status,'approved');
    assert.equal((await restarted.request('/api/rep/today-route')).summary.completed,1);
    assert.equal(f.count('rep_visits'),1);
  } finally {f.db.close();}
});
test('countable reasons and inspection details retain catalog snapshots and quantities',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f);
    f.db.exec(`INSERT INTO maintenance_reasons(id,name,category,action_meaning,is_countable,unit) VALUES
      (50,'Synthetic count','electrical','executed_work',1,'piece'),(51,'Synthetic observation','general','observation',0,NULL);
      INSERT INTO maintenance_action_types(id,code,name) VALUES(60,'check','Checked');`);
    const input={...f.visit(card),reasonIds:[50,51],maintenanceLines:[{reasonId:50,quantity:3}],
      inspectionItems:[{reasonId:51,actionTypeId:60,part:'part',note:'synthetic'}]};
    assert.throws(()=>f.rep.workflow.submit(2,{...input,maintenanceLines:[]},photos()),status(426));
    assert.throws(()=>f.rep.workflow.submit(2,{...input,maintenanceLines:[{reasonId:50,quantity:0}]},photos()),status(400));
    const {visitId}=f.rep.workflow.submit(2,input,photos());
    const ids=f.db.prepare('SELECT id FROM rep_visit_photos WHERE visit_id=?').all(visitId);
    for(const {id} of ids)f.api.workflow.decide(1,visitId,id,{action:'approve'});
    f.api.workflow.review(1,visitId,{action:'approve'});
    const line=f.db.prepare('SELECT * FROM maintenance_card_lines WHERE card_id=?').get(card);
    assert.equal(line.quantity,3);assert.equal(line.unit_snapshot,'piece');
    assert.equal(f.db.prepare('SELECT action_snapshot FROM maintenance_card_inspection_details WHERE card_id=?').get(card).action_snapshot,'Checked');
  } finally {f.db.close();}
});

test('V3 progress dialog uses the isolated transport for independent review',async()=>{
  const f=fixture(), previous=globalThis.document;
  class Node {
    constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.listeners={};this.value='';}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    addEventListener(name,fn){this.listeners[name]=fn;}
    showModal(){this.open=true;}
    close(){this.listeners.close?.();}
    remove(){}
    all(){return [this,...this.children.flatMap(n=>n.all())];}
    querySelectorAll(selector){return selector==='[data-review-action]'?this.all().filter(n=>n.dataset && 'reviewAction' in n.dataset):[];}
  }
  globalThis.document={createElement:tag=>new Node(tag),body:new Node('body')};
  let dialog;
  try {
    const {cycleId,orderId,card}=await order(f);
    f.rep.workflow.submit(2,f.visit(card),photos());
    dialog=await openCycleProgress(cycleId,orderId,f.api.request,f.api.authorizedFetch,f.api.request);
    assert.equal(dialog.open,true);
    let buttons=dialog.all().filter(n=>n.tag==='button'&&n.textContent==='اعتماد الصورة');
    assert.equal(buttons.length,2);
    await buttons[0].onclick();
    buttons=dialog.all().filter(n=>n.tag==='button'&&n.textContent==='اعتماد الصورة');
    await buttons[1].onclick();
    const approve=dialog.all().find(n=>n.tag==='button'&&n.textContent==='اعتماد الزيارة');
    await approve.onclick();
    assert.ok(dialog.all().some(n=>n.textContent?.includes('معتمد')));
    assert.equal(f.count('rep_visit_photo_decisions'),2);
  } finally {
    dialog?.close();
    await new Promise(resolve=>setImmediate(resolve));
    globalThis.document=previous; f.db.close();
  }
});


test('V3 publication form always sends explicit selected machine IDs',()=>{
  const fields={areaId:'area',branchId:'branch',siteId:'site',repEmployeeId:'20',employeeIds:['23'],
    machineIds:['2'],plannedDate:'2026-12-15',note:'Synthetic'};
  assert.deepEqual(buildCyclePublication(fields),{...fields,repEmployeeId:20,employeeIds:[23],machineIds:[2]});
  for(const selection of [undefined,[],['0'],['1','1'],['NaN']])
    assert.throws(()=>buildCyclePublication({...fields,machineIds:selection}));
});

test('cycle visit rejects a changed client or missing month scope',async()=>{
  for (const change of [
    'UPDATE maintenance_orders SET client_id=11 WHERE id=?',
    "UPDATE maintenance_order_scopes SET service_month='2027-01' WHERE order_id=?",
    'DELETE FROM maintenance_order_scopes WHERE order_id=?'
  ]) {
    const f=fixture();
    try {
      const {orderId,card}=await order(f);
      f.db.prepare(change).run(orderId);
      assert.throws(()=>f.rep.workflow.submit(2,f.visit(card),photos()),status(409));
      assert.equal(f.count('rep_visits'),0);
    } finally {f.db.close();}
  }
});
test('cycle visit cannot expand original selection to another eligible machine',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f);
    f.db.prepare('UPDATE maintenance_cards SET machine_id=2 WHERE id=?').run(card);
    assert.throws(()=>f.rep.workflow.submit(2,{...f.visit(card),machineCode:'M2'},photos()),status(409));
    assert.equal(f.count('rep_visits'),0);
  } finally {f.db.close();}
});
test('publication branch/site changes and withdrawn eligibility fail closed',async()=>{
  for (const change of ['branch','eligibility','deployment']) {
    const f=fixture();
    try {
      const {orderId,card}=await order(f);
      if(change==='branch') f.db.prepare('UPDATE maintenance_cycle_publications SET branch_id=NULL WHERE order_id=?').run(orderId);
      if(change==='eligibility') f.review(1,'unknown',null,null);
      if(change==='deployment') f.db.exec('UPDATE client_machines SET active=0 WHERE client_id=10 AND machine_id=1');
      assert.throws(()=>f.rep.workflow.submit(2,f.visit(card),photos()),status(409));
      assert.equal(f.count('rep_visits'),0);
    } finally {f.db.close();}
  }
});
test('retry and approval detect a changed eligibility review without overwriting history',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f), input=f.visit(card);
    const {visitId}=f.rep.workflow.submit(2,input,photos());
    const ids=f.db.prepare('SELECT id FROM rep_visit_photos WHERE visit_id=?').all(visitId);
    for(const {id} of ids) f.api.workflow.decide(1,visitId,id,{action:'approve'});
    f.review(1,'month','2026-12');
    assert.throws(()=>f.rep.workflow.submit(2,input,photos()),status(409));
    assert.throws(()=>f.api.workflow.review(1,visitId,{action:'approve'}),status(409));
    assert.equal(f.count('rep_visits'),1);assert.equal(f.count('phase_photo_blobs'),2);
  } finally {f.db.close();}
});
test('policy 2 requires explicit per-photo timestamps while legacy fallback is labelled',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f), input=f.visit(card);
    for(const patch of [{beforeCapturedAt:undefined},{beforeCapturedAt:[]},{afterCapturedAt:null},{afterCapturedAt:[]}])
      assert.throws(()=>f.rep.workflow.submit(2,{...input,...patch},photos()),status(400));
    const legacy={...input,photoPolicyVersion:undefined,beforeCapturedAt:undefined,afterCapturedAt:undefined};
    const {visitId}=f.rep.workflow.submit(2,legacy,{before:[png(1),png(2),png(3)],after:[]});
    assert.deepEqual(f.rep.workflow.timeEvidence(visitId),{beforeSource:'legacy_visit_time',afterSource:'none',warnings:[]});
    const times=f.db.prepare('SELECT captured_at FROM rep_visit_photos WHERE visit_id=?').all(visitId);
    assert.ok(times.every(t=>t.captured_at==='2026-12-15T10:00:00.000Z'));
  } finally {f.db.close();}
});
test('inverted photo times are preserved, shown for review and require an approval note',async()=>{
  const f=fixture();
  try {
    const {cycleId,orderId,card}=await order(f);
    const input={...f.visit(card),beforeCapturedAt:['2026-12-15T11:00:00Z'],afterCapturedAt:['2026-12-15T10:00:00Z']};
    const {visitId}=f.rep.workflow.submit(2,input,photos());
    const progress=await f.api.request(f.base+'/cycles/'+cycleId+'/orders/'+orderId+'/progress');
    assert.deepEqual(progress.cards[0].visits[0].timeEvidence.warnings,['PHOTO_TIME_ORDER']);
    const rows=f.db.prepare('SELECT id,phase,captured_at FROM rep_visit_photos WHERE visit_id=? ORDER BY phase').all(visitId);
    assert.equal(rows.find(r=>r.phase==='before').captured_at,'2026-12-15T11:00:00.000Z');
    assert.equal(rows.find(r=>r.phase==='after').captured_at,'2026-12-15T10:00:00.000Z');
    for(const p of rows) f.api.workflow.decide(1,visitId,p.id,{action:'approve'});
    assert.throws(()=>f.api.workflow.review(1,visitId,{action:'approve'}),status(409));
    assert.equal(f.api.workflow.review(1,visitId,{action:'approve',note:'Synthetic clock review'}).status,'approved');
  } finally {f.db.close();}
});
test('changed timestamps or links fail manifest verification on retry and review',async()=>{
  for(const change of ['time','path']) {
    const f=fixture();
    try {
      const {card}=await order(f), input=f.visit(card);
      const {visitId}=f.rep.workflow.submit(2,input,photos());
      const photo=f.db.prepare("SELECT * FROM rep_visit_photos WHERE visit_id=? AND phase='before'").get(visitId);
      if(change==='time') f.db.prepare('UPDATE rep_visit_photos SET captured_at=? WHERE id=?').run('2026-01-01T00:00:00Z',photo.id);
      else {
        const bytes=png(33), sha=createHash('sha256').update(bytes).digest('hex');
        f.db.prepare('INSERT INTO phase_photo_blobs VALUES(?,?,?)').run('memory:other',bytes,sha);
        f.db.prepare('UPDATE rep_visit_photos SET stored_path=? WHERE id=?').run('memory:other',photo.id);
      }
      assert.throws(()=>f.rep.workflow.submit(2,input,photos()),status(409));
      assert.throws(()=>f.api.workflow.decide(1,visitId,photo.id,{action:'approve'}),status(409));
      assert.equal(f.count('rep_visits'),1);
    } finally {f.db.close();}
  }
});
test('legacy shared timestamps are labelled without inventing independent capture times',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f);
    const input={...f.visit(card),photoPolicyVersion:undefined,beforeCapturedAt:['2026-12-15T09:00:00Z'],afterCapturedAt:undefined};
    const {visitId}=f.rep.workflow.submit(2,input,{before:[png(1),png(2),png(3)],after:[png(4)]});
    assert.deepEqual(f.rep.workflow.timeEvidence(visitId),{beforeSource:'legacy_shared_time',afterSource:'legacy_visit_time',warnings:[]});
  } finally {f.db.close();}
});

test('a missing cycle publication is not silently treated as a legacy order',async()=>{
  const f=fixture();
  try {
    const {orderId,card}=await order(f);
    f.db.prepare('DELETE FROM maintenance_cycle_publications WHERE order_id=?').run(orderId);
    assert.equal(f.rep.workflow.route(2).length,0);
    assert.throws(()=>f.rep.workflow.submit(2,f.visit(card),photos()),status(409));
  } finally {f.db.close();}
});
test('foreign work leases and manual review block submissions without losing local content',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f), input=f.visit(card), bundle=photos();
    f.db.prepare('INSERT INTO rep_machine_work_leases(card_id,rep_user_id,expires_at_ms) VALUES(?,?,?)').run(card,3,Date.now()+60000);
    assert.throws(()=>f.rep.workflow.submit(2,input,bundle),status(409));
    f.db.prepare('UPDATE rep_machine_work_leases SET expires_at_ms=0 WHERE card_id=?').run(card);
    f.db.prepare("INSERT INTO maintenance_card_photo_reviews VALUES(?,'pending')").run(card);
    assert.throws(()=>f.rep.workflow.submit(2,input,bundle),status(409));
    f.db.prepare("UPDATE maintenance_card_photo_reviews SET status='reshoot' WHERE card_id=?").run(card);
    assert.ok(f.rep.workflow.submit(2,input,bundle).visitId);
    assert.equal(f.count('rep_visits'),1);assert.equal(f.count('rep_machine_work_leases'),0);
  } finally {f.db.close();}
});
test('a changed photo timestamp conflicts with the same visit identity',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f), input=f.visit(card);
    f.rep.workflow.submit(2,input,photos());
    assert.throws(()=>f.rep.workflow.submit(2,{...input,afterCapturedAt:['2026-12-15T10:01:00Z']},photos()),status(409));
    assert.equal(f.count('rep_visits'),1);assert.equal(f.count('phase_visit_photo_manifest'),2);
  } finally {f.db.close();}
});
test('legacy order keeps V2 card checks without inventing a cycle or branch',async()=>{
  const f=fixture();
  try {
    const {insertMaintenanceOrderRecords}=await import('../server/modules/maintenance/order-records.js');
    const id=f.db.transaction(()=>insertMaintenanceOrderRecords(f.db,{orderCode:'LEGACY-1',clientId:11,
      area:'East',actorId:1,repUserIds:[2],machineIds:[5]})).immediate();
    const card=f.db.prepare('SELECT id FROM maintenance_cards WHERE order_id=?').get(id).id;
    const input={...f.visit(card),machineCode:'M5'};
    const {visitId}=f.rep.workflow.submit(2,input,photos());
    assert.equal(f.db.prepare('SELECT scope_json FROM phase_visit_contracts WHERE visit_id=?').get(visitId).scope_json,null);
    assert.throws(()=>f.rep.workflow.submit(2,{...input,visitUuid:uid(),machineCode:'M1'},photos()),status(409));
  } finally {f.db.close();}
});

test('mobile cannot override server-owned client or branch identifiers',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f);
    for(const extra of [{clientId:11},{branchId:uid()},{machineId:5},{orderId:999}])
      assert.throws(()=>f.rep.workflow.submit(2,{...f.visit(card),...extra},photos()),status(400));
    assert.equal(f.count('rep_visits'),0);
  } finally {f.db.close();}
});
test('reordering photos with the same visit identity is a conflict',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f);
    const input={...f.visit(card),beforeCapturedAt:['2026-12-15T08:00:00Z','2026-12-15T09:00:00Z']};
    const bundle={before:[png(1),png(2)],after:[png(3)]};
    const {visitId}=f.rep.workflow.submit(2,input,bundle);
    assert.throws(()=>f.rep.workflow.submit(2,input,{...bundle,before:[png(2),png(1)]}),status(409));
    const rows=f.db.prepare("SELECT ordinal,captured_at FROM rep_visit_photos WHERE visit_id=? AND phase='before' ORDER BY ordinal").all(visitId);
    assert.deepEqual(rows.map(r=>r.captured_at),['2026-12-15T08:00:00.000Z','2026-12-15T09:00:00.000Z']);
  } finally {f.db.close();}
});

test('work claims enforce assignment, GPS, ownership and release',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f), visitUuid=uid();
    const location={latitude:30,longitude:31,accuracy:5,updatedAt:new Date().toISOString()};
    const path='/api/rep/machines/'+card+'/start-work';
    const input={visitUuid,location};
    assert.throws(()=>f.rep.workflow.startWork(2,card,{...input,location:{...location,isMock:true}}),status(400));
    assert.throws(()=>f.rep.workflow.startWork(2,card,{...input,location:{...location,latitude:31}}),status(403));
    await assert.rejects(f.post(f.other,path,input),status(403));
    assert.equal((await f.post(f.rep,path,input)).idempotent,false);
    assert.equal((await f.post(f.rep,path,input)).idempotent,true);
    assert.equal((await f.rep.request('/api/rep/today-route')).regions[0].machines[0].workStatus,'in_progress');
    await assert.rejects(f.post(f.rep,path,{...input,visitUuid:uid()}),status(409));
    assert.equal(f.rep.workflow.stopWork(3,card,{visitUuid}).released,false);
    assert.equal(f.rep.workflow.stopWork(2,card,{visitUuid}).released,true);
    assert.equal(f.rep.workflow.stopWork(2,card,{visitUuid}).released,false);
  } finally {f.db.close();}
});

test('historical CIB without verified month or source remains in the review queue',async()=>{
  const f=fixture();
  try {
    const queue=await f.api.request(f.base+'/directory/review');
    assert.ok(queue.rows.some(r=>r.machineId===4 && r.reason==='unknown_month'));
    assert.ok(queue.rows.some(r=>r.machineId===9 && r.reason==='no_verified_source'));
    const eligible=cycleEligibleMachines(f.db,10,'2026-12',f.area,f.branch,f.site).map(m=>m.id);
    assert.ok(!eligible.includes(4) && !eligible.includes(9));
    await assert.rejects(f.rep.request(f.base+'/directory/review'),status(403));
  } finally {f.db.close();}
});

test('manual photo review and identity corrections disable the mobile visit action',async()=>{
  const f=fixture();
  try {
    const {card}=await order(f);
    f.db.prepare("INSERT INTO maintenance_card_photo_reviews VALUES(?,'pending')").run(card);
    let machine=(await f.rep.request('/api/rep/today-route')).regions[0].machines[0];
    assert.equal(machine.canVisit,false);assert.equal(machine.workStatus,'pending_review');
    f.db.prepare("UPDATE maintenance_card_photo_reviews SET status='reshoot' WHERE card_id=?").run(card);
    machine=(await f.rep.request('/api/rep/today-route')).regions[0].machines[0];
    assert.equal(machine.canVisit,true);
    f.db.prepare("INSERT INTO machine_correction_requests(id,machine_id,status,request_type) VALUES(1,1,'pending','machine_identity')").run();
    machine=(await f.rep.request('/api/rep/today-route')).regions[0].machines[0];
    assert.equal(machine.canVisit,false);assert.equal(machine.correctionPending,true);
    assert.throws(()=>f.rep.workflow.submit(2,f.visit(card),photos()),status(409));
  } finally {f.db.close();}
});
