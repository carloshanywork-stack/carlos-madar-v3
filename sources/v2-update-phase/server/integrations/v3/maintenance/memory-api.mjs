import { createHash } from 'node:crypto';
import { assertMemoryDatabase } from './memory-database.mjs';
import { createPhaseFileReader } from '../files/v2-file-reader.mjs';
import { createMemoryMaintenanceWorkflow } from './memory-workflow.mjs';
import { HttpError } from '../../../modules/http.js';
import {
  cycleReferences, listMaintenanceCycles, createMaintenanceCycle, publishMaintenanceArea,
  getMaintenanceCycleOrder, editMaintenanceCycleOrder, getMaintenanceCycleProgress, listCycleReviewQueue
} from '../../../modules/maintenance/maintenance-cycles.js';

// In-process transport for the V3 cycle console. Never mounted on an HTTP server.
// The actor is resolved from the synthetic database, not from request payloads.
export function createMemoryMaintenanceApi(db, actorId) {
  assertMemoryDatabase(db);
  const workflow=createMemoryMaintenanceWorkflow(db);
  const files=createPhaseFileReader(db,{
    availability:key=>db.prepare('SELECT 1 FROM phase_photo_blobs WHERE stored_path=?').get(key)
      ? 'available' : 'unavailable_in_update_phase',
    async read(key) {
      const row=db.prepare('SELECT bytes,sha256 FROM phase_photo_blobs WHERE stored_path=?').get(key);
      if (!row || createHash('sha256').update(row.bytes).digest('hex')!==row.sha256) throw new HttpError(404,'File unavailable.');
      return Buffer.from(row.bytes);
    }
  });
  function actor() {
    const row=db.prepare('SELECT id,role FROM users WHERE id=? AND active=1 AND deleted_at IS NULL').get(actorId);
    if (!row) throw new HttpError(401,'Authentication required.');
    return row;
  }
  async function request(path,options={}) {
    const by=actor(), url=new URL(path,'https://memory.invalid');
    if (url.origin!=='https://memory.invalid') throw new HttpError(400,'External transport is disabled.');
    const p=url.pathname, method=options.method??'GET';
    const body=typeof options.body==='string'?JSON.parse(options.body):options.body;
    const base='/api/v3/admin/maintenance';
    if (method==='GET' && p==='/api/rep/today-route') return workflow.routeView(by.id);
    const work=p.match(/^\/api\/rep\/machines\/(\d+)\/(start|stop)-work$/);
    if (method==='POST' && work) return work[2]==='start'
      ? workflow.startWork(by.id,Number(work[1]),body) : workflow.stopWork(by.id,Number(work[1]),body);
    if (method==='POST' && p==='/api/rep/sync-visit') {
      // Synthetic multipart equivalent. No file paths or real streams are accepted.
      if (!body || !Array.isArray(body.files) || body.files.some(f=>!['beforePhoto','afterPhoto'].includes(f.fieldname)))
        throw new HttpError(400,'Invalid synthetic photo fields.');
      let visit;
      try { visit=JSON.parse(body.visit); } catch { throw new HttpError(400,'Invalid visit JSON.'); }
      const bundle={before:body.files.filter(f=>f.fieldname==='beforePhoto').map(f=>f.buffer),
        after:body.files.filter(f=>f.fieldname==='afterPhoto').map(f=>f.buffer)};
      const result=workflow.submit(by.id,visit,bundle);
      return {...workflow.reviewStatus(by.id,visit.visitUuid),idempotent:result.duplicate,
        cardId:visit.cardId,machineCode:visit.machineCode};
    }
    const reviewStatus=p.match(/^\/api\/rep\/visits\/([^/]+)\/review-status$/);
    if (method==='GET' && reviewStatus) return workflow.reviewStatus(by.id,reviewStatus[1]);
    if (method==='GET' && p===base+'/cycle-references') return cycleReferences(db,by,true);
    if (method==='GET' && p===base+'/cycles') return listMaintenanceCycles(db,by);
    if (method==='GET' && p===base+'/directory/review') return {rows:listCycleReviewQueue(db,by)};
    if (method==='POST' && p===base+'/cycles') return createMaintenanceCycle(db,by,body,true);
    let match=p.match(/^\/api\/v3\/admin\/maintenance\/cycles\/([^/]+)\/areas$/);
    if (method==='POST' && match) return publishMaintenanceArea(db,by,match[1],body,true);
    match=p.match(/^\/api\/v3\/admin\/maintenance\/cycles\/([^/]+)\/orders\/(\d+)(\/progress)?$/);
    if (match) {
      if (method==='GET') {
        if (!match[3]) return getMaintenanceCycleOrder(db,by,match[1],Number(match[2]));
        const progress=getMaintenanceCycleProgress(db,by,match[1],Number(match[2]));
        for (const card of progress.cards) for (const visit of card.visits) visit.timeEvidence=workflow.timeEvidence(visit.id);
        return progress;
      }
      if (method==='PATCH' && !match[3]) return editMaintenanceCycleOrder(db,by,match[1],Number(match[2]),body,true);
    }
    match=p.match(/^\/api\/supervisor\/visits\/(\d+)\/photos\/(\d+)\/review$/);
    if (method==='POST' && match) return workflow.decide(by.id,Number(match[1]),Number(match[2]),body);
    match=p.match(/^\/api\/supervisor\/visits\/(\d+)\/review$/);
    if (method==='POST' && match) return workflow.review(by.id,Number(match[1]),body);
    match=p.match(/^\/api\/v3\/update-phase\/files\/visit_photo\/(\d+)$/);
    if (method==='GET' && match) {
      try { workflow.photo(by.id,Number(match[1])); return {availability:'available'}; }
      catch (error) { if (error.status===404 || error.status===409) return {availability:'unavailable_in_update_phase'}; throw error; }
    }
    match=p.match(/^\/api\/v3\/update-phase\/files\/card\/(\d+)\/photos$/);
    if (method==='GET' && match) return {photos:files.listCardPhotos(by.id,Number(match[1]))};
    throw new HttpError(404,'No isolated handler for this route.');
  }
  async function authorizedFetch(path) {
    const by=actor();
    const match=path.match(/^\/api\/v3\/update-phase\/files\/visit_photo\/(\d+)\/content$/);
    const card=path.match(/^\/api\/v3\/update-phase\/files\/card\/(\d+)\/photos\/(before|after)\/([a-f0-9]{64})\/content$/);
    let bytes;
    if (match) bytes=workflow.photo(by.id,Number(match[1]));
    else if (card) bytes=(await files.read(by.id,{kind:'card_photo',id:Number(card[1]),phase:card[2],pathHash:card[3]})).bytes;
    else throw new HttpError(404,'No isolated file handler.');
    return new Response(bytes,{headers:{'Content-Type':'image/png','Cache-Control':'private, no-store'}});
  }
  return Object.freeze({request,authorizedFetch,workflow});
}
