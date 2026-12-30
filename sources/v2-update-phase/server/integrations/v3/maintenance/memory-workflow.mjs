import { createHash } from 'node:crypto';
import { HttpError, positiveId, allowOnlyKeys, requireObject, optionalText } from '../../../modules/http.js';
import { normalizeVisitInput, alignLegacyPhotoTimes, normalizeRepLocation } from '../../../modules/rep/visit-input.js';
import { findRepVisitCard } from '../../../modules/rep/visit-card-access.js';
import { listAssignedRouteCards, requireVisitOwner } from '../../../modules/rep/assignment-access.js';
import { decideVisitPhoto, assertNoRejectedVisitPhotos } from '../../../modules/supervisor/visit-photo-decisions.js';
import { validVisitPhotoCounts } from '../../../../shared/visit-photo-policy.js';
import { assertMemoryDatabase } from './memory-database.mjs';
import { validateSyntheticPng } from './synthetic-images.mjs';
import { resolveMemoryVisitScope } from './visit-scope.mjs';
import { photoTimeEvidence } from './photo-times.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = (status,message) => { throw new HttpError(status,message); };
function user(db,id,role) {
  positiveId(id,'userId');
  const row=db.prepare('SELECT id,role,assigned_regions_json FROM users WHERE id=? AND active=1 AND deleted_at IS NULL').get(id);
  if (!row || row.role!==role) return fail(403,'Access denied.');
  let regions;
  try { regions=JSON.parse(row.assigned_regions_json); } catch { return fail(403,'Invalid regions.'); }
  if (!Array.isArray(regions)) return fail(403,'Invalid regions.');
  return {id:row.id,role:row.role,assignedRegions:regions};
}
function verifyPhotos(db,visitId) {
  const rows=db.prepare(`SELECT p.*,b.bytes,b.sha256 FROM rep_visit_photos p
    LEFT JOIN phase_photo_blobs b ON b.stored_path=p.stored_path WHERE p.visit_id=? ORDER BY p.phase,p.ordinal`).all(visitId);
  const manifest=db.prepare('SELECT * FROM phase_visit_photo_manifest WHERE visit_id=? ORDER BY phase,ordinal').all(visitId);
  if (!rows.length || rows.length!==manifest.length || rows.some((r,i)=>{
    const m=manifest[i];
    return !r.bytes || !m || r.phase!==m.phase || r.ordinal!==m.ordinal || r.stored_path!==m.stored_path
      || r.captured_at!==m.captured_at || r.bytes.length!==m.byte_size || r.sha256!==m.sha256 || digest(r.bytes)!==m.sha256;
  })) fail(409,'Visit photo links or contents require review.');
  return rows;
}
function contract(db,visitId) {
  const row=db.prepare('SELECT scope_json,time_evidence_json FROM phase_visit_contracts WHERE visit_id=?').get(visitId);
  if (!row) return fail(409,'Visit contract requires review.');
  try {return {scope:row.scope_json===null?null:JSON.parse(row.scope_json),times:JSON.parse(row.time_evidence_json)};}
  catch {return fail(409,'Visit contract requires review.');}
}
function checkScope(db,cardId,orderId,machineId,stored) {
  const current=resolveMemoryVisitScope(db,cardId,{cardId,orderId,machineId,cycleId:stored.scope?.cycleId});
  if (JSON.stringify(current)!==JSON.stringify(stored.scope)) return fail(409,'Visit scope changed. Review is required.');
}

function audit(db,actor,action,type,id,value) {
  db.prepare('INSERT INTO audit_log(actor_id,action,entity_type,entity_id,new_values_json) VALUES(?,?,?,?,?)')
    .run(actor,action,type,id,JSON.stringify(value));
}

// In-memory contract harness only. It cannot accept a production database,
// filesystem paths, or network transports. The real V2 sync uses a separate
// file reservation/commit protocol that still requires deployment integration.
export function createMemoryMaintenanceWorkflow(db) {
  assertMemoryDatabase(db);
  function route(repId) {
    const rep=user(db,repId,'rep');
    const norm=v=>String(v??'').normalize('NFKC').trim().toLocaleLowerCase('ar');
    const regions=rep.assignedRegions.map(norm);
    const universal=!regions.length || regions.some(r=>['*','all','الكل'].includes(r));
    return listAssignedRouteCards(db,repId).filter(r=>{
      if (!universal && !regions.includes(norm(r.region_name))) return false;
      try {resolveMemoryVisitScope(db,r.card_id); return true;}
      catch(error) {if(error.status===409 || error.status===400) return false; throw error;}
    });
  }
  function routeView(repId) {
    const groups=new Map();
    let totalMachines=0,completed=0,pendingReview=0;
    for (const r of route(repId)) {
      const latest=db.prepare(`SELECT v.rep_user_id,v.visit_uuid,r.status,r.review_note FROM rep_visits v
        JOIN rep_visit_reviews r ON r.visit_id=v.id WHERE v.card_id=? AND v.status='completed' ORDER BY v.id DESC LIMIT 1`).get(r.card_id);
      if (latest && latest.rep_user_id!==repId) continue;
      const lease=db.prepare('SELECT * FROM rep_machine_work_leases WHERE card_id=? AND expires_at_ms>?')
        .get(r.card_id,Date.now());
      if (lease && lease.rep_user_id!==repId) continue;
      const manual=db.prepare('SELECT status FROM maintenance_card_photo_reviews WHERE card_id=?').get(r.card_id);
      const correction=Boolean(db.prepare(`SELECT 1 FROM machine_correction_requests
        WHERE machine_id=? AND status='pending' AND request_type='machine_identity'`).get(r.machine_id));
      const reviewStatus=manual?(manual.status==='empty'?null:manual.status):latest?.status??null;
      const isCompleted=manual?manual.status==='approved':latest?latest.status==='approved':r.card_status==='completed';
      const isSubmitted=isCompleted || reviewStatus==='pending';
      const workStatus=isCompleted?'done':isSubmitted?'pending_review':lease?'in_progress':'available';
      const regionName=r.region_name;
      if (!groups.has(regionName)) groups.set(regionName,{regionName,machines:[]});
      groups.get(regionName).machines.push({machineCode:r.machine_code,machineId:r.machine_id,arabicName:r.machine_name_ar,
        workOrderId:r.order_id,workOrderCode:r.order_code,workOrderStatus:r.order_status,archivedAt:r.archived_at,
        clientName:r.client_name,address:r.client_address??'',areaName:r.area_name||regionName,visitRegionName:regionName,
        cardId:r.card_id,isCompleted,isSubmitted,workStatus,workVisitUuid:lease?.visit_uuid??null,
        workClaimExpiresAt:lease?new Date(lease.expires_at_ms).toISOString():null,reviewStatus,
        correctionPending:correction,reviewNote:reviewStatus==='reshoot'?latest?.review_note??null:null,
        canVisit:!isSubmitted&&!isCompleted&&!correction,
        latitude:r.latitude,longitude:r.longitude,isLocationLocked:r.is_location_locked===1,
        geofenceRadiusMeters:r.geofence_radius_meters??50});
      totalMachines++; if (isCompleted) completed++; else if (isSubmitted) pendingReview++;
    }
    const pending=totalMachines-completed;
    return {success:true,summary:{totalMachines,completed,pending,pendingReview,
      progress:totalMachines?Math.round(completed*100/totalMachines):0},regions:[...groups.values()]};
  }
  function startWork(repId,cardId,input) {
    const rep=user(db,repId,'rep');
    positiveId(cardId,'cardId');
    requireObject(input);allowOnlyKeys(input,['visitUuid','location','reclaim']);
    const uuid=input.visitUuid;
    if (typeof uuid!=='string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uuid))
      return fail(400,'Invalid visit UUID.');
    const location=normalizeRepLocation(input.location);
    const age=Date.now()-Date.parse(location.updatedAt);
    if (location.isMock || age>300000 || age< -60000 || location.accuracy>120)
      return fail(400,'A recent accurate GPS position is required to start work.');
    return db.transaction(()=>{
      const card=route(repId).find(r=>r.card_id===cardId);
      if (!card) return fail(403,'This machine is not on your assigned route.');
      findRepVisitCard(rep,{cardId,machineCode:card.machine_code,regionName:card.region_name,reasonIds:[],maintenanceLines:[]},db);
      const view=routeView(repId).regions.flatMap(r=>r.machines).find(r=>r.cardId===cardId);
      if (!view || !view.canVisit) return fail(409,'This machine is already in progress or completed.');
      if (card.is_location_locked!==1 || !Number.isFinite(card.latitude) || !Number.isFinite(card.longitude))
        return fail(409,'Machine location must be confirmed.');
      const rad=n=>n*Math.PI/180;
      const a=Math.sin(rad(card.latitude-location.latitude)/2)**2+
        Math.cos(rad(location.latitude))*Math.cos(rad(card.latitude))*
        Math.sin(rad(card.longitude-location.longitude)/2)**2;
      const distance=12742000*Math.atan2(Math.sqrt(a),Math.sqrt(Math.max(0,1-a)));
      if (Math.max(0,distance-location.accuracy)>Math.max(1,Number(card.geofence_radius_meters)||50))
        return fail(403,'Outside the machine geofence.');
      const now=Date.now(), previous=db.prepare('SELECT * FROM rep_machine_work_leases WHERE card_id=?').get(cardId);
      const active=previous && previous.expires_at_ms>now;
      if (active && (previous.rep_user_id!==repId || (previous.visit_uuid!==uuid && input.reclaim!==true)))
        return fail(409,'Another work claim is active.');
      const expires=now+1800000;
      db.prepare(`INSERT INTO rep_machine_work_leases(card_id,rep_user_id,expires_at_ms,visit_uuid) VALUES(?,?,?,?)
        ON CONFLICT(card_id) DO UPDATE SET rep_user_id=excluded.rep_user_id,expires_at_ms=excluded.expires_at_ms,
        visit_uuid=excluded.visit_uuid`).run(cardId,repId,expires,uuid);
      return {success:true,status:'in_progress',cardId,visitUuid:uuid,expiresAt:new Date(expires).toISOString(),
        idempotent:Boolean(active && previous.rep_user_id===repId && previous.visit_uuid===uuid)};
    }).immediate();
  }
  function stopWork(repId,cardId,input) {
    user(db,repId,'rep');positiveId(cardId,'cardId');
    requireObject(input);allowOnlyKeys(input,['visitUuid']);
    return db.transaction(()=>{
      const result=db.prepare('DELETE FROM rep_machine_work_leases WHERE card_id=? AND rep_user_id=? AND visit_uuid=?')
        .run(cardId,repId,input.visitUuid??'');
      return {success:true,released:result.changes===1};
    }).immediate();
  }
  function submit(repId,input,photos,{failBeforeCommit=false}={}) {
    const rep=user(db,repId,'rep');
    if (!photos || !Array.isArray(photos.before) || !Array.isArray(photos.after)) fail(400,'Photo bundle required.');
    const visit=alignLegacyPhotoTimes(normalizeVisitInput(input),photos.before.length,photos.after.length);
    const times=photoTimeEvidence(input,visit);
    if (!validVisitPhotoCounts(visit.photoPolicyVersion,photos.before.length,photos.after.length)
        || visit.beforeCapturedAt.length!==photos.before.length || visit.afterCapturedAt.length!==photos.after.length)
      fail(400,'Invalid photo counts or timestamps.');
    const hash=createHash('sha256').update(JSON.stringify({repId,...visit}));
    for (const phase of ['before','after']) {
      hash.update('\0'+phase+':'+photos[phase].length+'\0');
      for (const [ordinal,bytes] of photos[phase].entries()) {
        validateSyntheticPng(bytes);
        hash.update('\0'+phase+':'+ordinal+':'+bytes.length+'\0').update(bytes);
      }
    }
    const fingerprint=hash.digest('hex');
    return db.transaction(()=>{
      // Check current assignment even on retries, including after reassignment.
      const card=findRepVisitCard(rep,visit,db);
      const scope=resolveMemoryVisitScope(db,card.card_id);
      const prior=db.prepare('SELECT * FROM rep_visits WHERE visit_uuid=?').get(visit.visitUuid);
      if (prior) {
        requireVisitOwner(prior,repId,fingerprint);
        if (prior.card_id!==card.card_id || prior.order_id!==card.order_id || prior.machine_id!==card.machine_id)
          return fail(409,'Visit identity changed.');
        checkScope(db,prior.card_id,prior.order_id,prior.machine_id,contract(db,prior.id));
        if (prior.status!=='completed') return fail(409,'Visit is not complete.');
        verifyPhotos(db,prior.id);
        return {visitId:prior.id,duplicate:true};
      }
      const previous=db.prepare(`SELECT r.status FROM rep_visits v JOIN rep_visit_reviews r ON r.visit_id=v.id
        WHERE v.card_id=? AND v.status='completed' ORDER BY v.id DESC LIMIT 1`).get(visit.cardId);
      const manual=db.prepare('SELECT status FROM maintenance_card_photo_reviews WHERE card_id=?').get(visit.cardId);
      const lease=db.prepare('SELECT rep_user_id FROM rep_machine_work_leases WHERE card_id=? AND expires_at_ms>?')
        .get(visit.cardId,Date.now());
      if (['pending','approved'].includes(manual?.status) || (lease && lease.rep_user_id!==repId))
        return fail(409,'The card is under review or owned by another representative.');
      const submitted=db.prepare(`SELECT 1 FROM rep_visits v JOIN rep_visit_reviews r ON r.visit_id=v.id
        WHERE v.card_id=? AND v.status='completed' AND r.status IN ('pending','approved') LIMIT 1`).get(visit.cardId);
      if (submitted && !['reshoot','empty'].includes(manual?.status))
        return fail(409,'This card already has a submitted visit.');
      if ((previous && previous.status!=='reshoot') || card.card_status==='completed')
        return fail(409,'This card already has a submitted visit.');
      if (visit.location?.isMock) return fail(409,'Mock location requires review.');
      const result=db.prepare(`INSERT INTO rep_visits
        (visit_uuid,rep_user_id,order_id,card_id,machine_id,order_code,machine_code,region_name,payload_sha256,status,
        machine_condition,reason_ids_json,notes,captured_at,before_captured_at,after_captured_at,location_json,
        staging_path,final_path)
        VALUES(?,?,?,?,?,?,?,?,?,'receiving',?,?,?,?,?,?,?,'memory:staging','memory:final')`)
        .run(visit.visitUuid,repId,card.order_id,card.card_id,card.machine_id,card.order_code,visit.machineCode,
          visit.regionName,fingerprint,visit.machineCondition,JSON.stringify(visit.reasonIds),visit.notes,visit.capturedAt,
          visit.beforeCapturedAt[0]??null,visit.afterCapturedAt[0]??null,visit.location?JSON.stringify(visit.location):null);
      const id=Number(result.lastInsertRowid);
      db.prepare('INSERT INTO phase_visit_contracts VALUES(?,?,?)')
        .run(id,scope?JSON.stringify(scope):null,JSON.stringify(times));
      for (const line of visit.maintenanceLines) {
        const r=db.prepare('SELECT * FROM maintenance_reasons WHERE id=?').get(line.reasonId);
        if (!r?.is_countable || !r.unit) fail(409,'Invalid countable reason.');
        db.prepare(`INSERT INTO rep_visit_lines(visit_id,reason_id,reason_label_snapshot,category_snapshot,
          action_meaning_snapshot,quantity,unit_snapshot,quantity_provenance) VALUES(?,?,?,?,?,?,?,'user_entered')`)
          .run(id,r.id,r.name,r.category,r.action_meaning,line.quantity,r.unit);
      }
      for (const item of visit.inspectionItems??[]) {
        const r=db.prepare('SELECT * FROM maintenance_reasons WHERE id=?').get(item.reasonId);
        const a=item.actionTypeId?db.prepare('SELECT name FROM maintenance_action_types WHERE id=?').get(item.actionTypeId):null;
        db.prepare(`INSERT INTO rep_visit_inspection_details(visit_id,reason_id,reason_label_snapshot,category_snapshot,
          category_group_id,action_type_id,action_snapshot,part_snapshot,note) VALUES(?,?,?,?,?,?,?,?,?)`)
          .run(id,r.id,r.name,r.category,r.category_group_id,item.actionTypeId,a?.name??'غير مسجّل',item.part,item.note);
      }
      for (const phase of ['before','after']) for (const [ordinal,bytes] of photos[phase].entries()) {
        const key='memory:'+visit.visitUuid+':'+phase+':'+ordinal;
        db.prepare('INSERT INTO phase_photo_blobs VALUES(?,?,?)').run(key,bytes,digest(bytes));
        const capturedAt=visit[phase+'CapturedAt'][ordinal];
        db.prepare('INSERT INTO rep_visit_photos(visit_id,phase,ordinal,stored_path,captured_at) VALUES(?,?,?,?,?)')
          .run(id,phase,ordinal,key,capturedAt);
        db.prepare('INSERT INTO phase_visit_photo_manifest VALUES(?,?,?,?,?,?,?)')
          .run(id,phase,ordinal,key,digest(bytes),bytes.length,capturedAt);
      }
      if (failBeforeCommit) throw new Error('SIMULATED_INTERRUPTION');
      const first=phase=>db.prepare('SELECT stored_path,captured_at FROM rep_visit_photos WHERE visit_id=? AND phase=? ORDER BY ordinal LIMIT 1').get(id,phase);
      db.prepare(`UPDATE rep_visits SET status='completed',before_path=?,after_path=?,completed_at=CURRENT_TIMESTAMP
        WHERE id=? AND status='receiving'`).run(first('before')?.stored_path??null,first('after')?.stored_path??null,id);
      db.prepare("INSERT INTO rep_visit_reviews(visit_id,status,review_source) VALUES(?,'pending','supervisor')").run(id);
      db.prepare('DELETE FROM rep_machine_work_leases WHERE card_id=?').run(visit.cardId);
      if (visit.notes) db.prepare('UPDATE maintenance_cards SET notes=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(visit.notes,visit.cardId);
      audit(db,repId,'create','rep_visit',id,{cardId:visit.cardId,photoCount:photos.before.length+photos.after.length});
      verifyPhotos(db,id);
      return {visitId:id,duplicate:false};
    }).immediate();
  }
  function decide(adminId,visitId,photoId,input) {
    user(db,adminId,'admin');
    if (input?.action==='approve') {
      verifyPhotos(db,positiveId(visitId));
      const p=db.prepare(`SELECT b.bytes,b.sha256 FROM rep_visit_photos p LEFT JOIN phase_photo_blobs b
        ON b.stored_path=p.stored_path WHERE p.id=? AND p.visit_id=?`).get(positiveId(photoId),positiveId(visitId));
      if (!p || !p.bytes || digest(p.bytes)!==p.sha256) return fail(409,'Photo reference is unavailable or inconsistent.');
    }
    return decideVisitPhoto(db,visitId,photoId,input,adminId);
  }
  function review(adminId,visitId,input) {
    user(db,adminId,'admin');
    requireObject(input); allowOnlyKeys(input,['action','note']);
    const note=optionalText(input.note,'note',{maxLength:1000});
    if (!['approve','reshoot'].includes(input.action) || (input.action==='reshoot' && !note)) return fail(400,'Invalid review.');
    return db.transaction(()=>{
      const visit=db.prepare(`SELECT v.*,r.status AS review_status,c.status AS card_status,c.before_photos_json,c.after_photos_json,
        c.reason_ids_json AS card_reasons,o.status AS order_status,o.deleted_at AS order_deleted,c.deleted_at AS card_deleted
        FROM rep_visits v JOIN rep_visit_reviews r ON r.visit_id=v.id JOIN maintenance_cards c ON c.id=v.card_id
        JOIN maintenance_orders o ON o.id=v.order_id JOIN machines m ON m.id=v.machine_id
        WHERE v.id=? AND v.status='completed' AND m.deleted_at IS NULL`).get(positiveId(visitId));
      if (!visit) return fail(404,'Visit not found.');
      if (visit.review_status!=='pending') return fail(409,'Visit already reviewed.');
      if (input.action==='reshoot') {
        db.prepare("UPDATE rep_visit_reviews SET status='reshoot',review_note=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE visit_id=?")
          .run(note,adminId,visitId);
        audit(db,adminId,'request_reshoot','rep_visit',visitId,{note});
        return {status:'reshoot'};
      }
      if (visit.order_deleted || visit.card_deleted || visit.order_status==='archived' || visit.card_status==='excluded')
        return fail(409,'Card is unavailable.');
      const stored=contract(db,visitId);
      checkScope(db,visit.card_id,visit.order_id,visit.machine_id,stored);
      if (stored.times.warnings.length && !note) return fail(409,'Photo timestamp order requires a review note.');
      assertNoRejectedVisitPhotos(db,visitId);
      const photos=verifyPhotos(db,visitId);
      // Independent photo decisions are required by this phase's review UI.
      const decision=db.prepare('SELECT decision FROM rep_visit_photo_decisions WHERE photo_id=? ORDER BY id DESC LIMIT 1');
      if (photos.some(p=>decision.get(p.id)?.decision!=='approve')) return fail(409,'Review each photo first.');
      const merge=phase=>JSON.stringify([...new Set([...JSON.parse(visit[phase+'_photos_json']),...photos.filter(p=>p.phase===phase).map(p=>p.stored_path)])]);
      const reasons=[...new Set([...JSON.parse(visit.card_reasons),...JSON.parse(visit.reason_ids_json)])];
      db.prepare(`UPDATE maintenance_cards SET before_photos_json=?,after_photos_json=?,reason_ids_json=?,reason_id=?,
        status='completed',updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(merge('before'),merge('after'),JSON.stringify(reasons),reasons[0]??null,visit.card_id);
      for (const l of db.prepare('SELECT * FROM rep_visit_lines WHERE visit_id=?').all(visitId)) {
        db.prepare(`INSERT INTO maintenance_card_lines(card_id,reason_id,reason_label_snapshot,category_snapshot,
          action_meaning_snapshot,quantity,unit_snapshot,quantity_provenance,created_by,updated_by)
          VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(card_id,reason_id) DO UPDATE SET quantity=excluded.quantity,
          quantity_provenance=excluded.quantity_provenance,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`)
          .run(visit.card_id,l.reason_id,l.reason_label_snapshot,l.category_snapshot,l.action_meaning_snapshot,
            l.quantity,l.unit_snapshot,l.quantity_provenance,visit.rep_user_id,adminId);
      }
      for (const d of db.prepare('SELECT * FROM rep_visit_inspection_details WHERE visit_id=?').all(visitId)) {
        db.prepare(`INSERT INTO maintenance_card_inspection_details(card_id,reason_id,reason_label_snapshot,
          category_snapshot,category_group_id,action_type_id,action_snapshot,part_snapshot,note,created_by,updated_by)
          VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(card_id,reason_id) DO UPDATE SET action_type_id=excluded.action_type_id,
          action_snapshot=excluded.action_snapshot,part_snapshot=excluded.part_snapshot,note=excluded.note,updated_by=excluded.updated_by`)
          .run(visit.card_id,d.reason_id,d.reason_label_snapshot,d.category_snapshot,d.category_group_id,d.action_type_id,
            d.action_snapshot,d.part_snapshot,d.note,visit.rep_user_id,adminId);
      }
      db.prepare("UPDATE rep_visit_reviews SET status='approved',review_note=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE visit_id=?")
        .run(note,adminId,visitId);
      audit(db,adminId,'approve','rep_visit',visitId,{status:'approved'});
      return {status:'approved'};
    }).immediate();
  }
  function photo(adminId,photoId) {
    user(db,adminId,'admin');
    photoId=positiveId(photoId);
    const row=db.prepare('SELECT visit_id FROM rep_visit_photos WHERE id=?').get(positiveId(photoId));
    if (!row) return fail(404,'Photo not found.');
    const p=verifyPhotos(db,row.visit_id).find(p=>p.id===photoId);
    return Buffer.from(p.bytes);
  }
  function reviewStatus(repId,uuid) {
    user(db,repId,'rep');
    if (typeof uuid!=='string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uuid))
      return fail(404,'Visit not found.');
    const r=db.prepare(`SELECT v.visit_uuid,v.status AS visit_status,r.status,r.review_source,r.review_note,r.reviewed_at
      FROM rep_visits v LEFT JOIN rep_visit_reviews r ON r.visit_id=v.id WHERE v.visit_uuid=? AND v.rep_user_id=?`)
      .get(uuid.toLowerCase(),repId);
    if (!r) return fail(404,'Visit not found.');
    return {success:true,visitUuid:r.visit_uuid,status:r.visit_status==='receiving'?'processing':r.visit_status==='failed'?'failed'
      :r.status==='approved'?'approved':r.status==='reshoot'?'reshoot_requested':'pending_review',
      reviewSource:r.review_source??null,reviewNote:r.review_note??null,reviewedAt:r.reviewed_at??null};
  }
  function timeEvidence(visitId) { return contract(db,positiveId(visitId)).times; }
  return Object.freeze({route,routeView,startWork,stopWork,submit,decide,review,photo,reviewStatus,timeEvidence});
}
