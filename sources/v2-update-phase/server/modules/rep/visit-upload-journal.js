import { createHash, randomUUID } from 'node:crypto';
import { HttpError } from '../http.js';
import { writeStorageFile, publishStorageFileRetained, storageFilesShareIdentity,
  verifyStorageFile, removeProvenPublication, removeStorageFile } from '../storage.js';

const digest=buffer=>createHash('sha256').update(buffer).digest('hex');
const missing=error=>error.code==='ENOENT' || error.status===404;
async function exists(path) {
  try {await verifyStorageFile(path);return true;} catch(error) {if(missing(error)) return false;throw error;}
}
export function beginVisitUpload(db,visitId) {
  const id=randomUUID(), root='.madar-recovery/rep-visits/'+id;
  db.prepare("INSERT INTO rep_visit_upload_attempts(id,visit_id,staging_root,state) VALUES(?,?,?,'receiving')").run(id,visitId,root);
  return {id,root};
}
export function latestVisitUpload(db,visitId) {
  return db.prepare('SELECT * FROM rep_visit_upload_attempts WHERE visit_id=? ORDER BY rowid DESC LIMIT 1').get(visitId);
}
export function planVisitFile(db,attempt,phase,ordinal,storedPath,buffer) {
  const stagedPath=attempt.root+'/'+phase+'/'+String(ordinal)+'.jpg';
  const sha256=digest(buffer), size=buffer.length;
  db.prepare(`INSERT INTO rep_visit_upload_files
    (attempt_id,phase,ordinal,staged_path,stored_path,sha256,byte_size,state) VALUES(?,?,?,?,?,?,?,'planned')`)
    .run(attempt.id,phase,ordinal,stagedPath,storedPath,sha256,size);
  return {stagedPath,storedPath,sha256,size};
}
export async function stageAndPublishVisitFile(db,attempt,phase,ordinal,storedPath,buffer) {
  const file=planVisitFile(db,attempt,phase,ordinal,storedPath,buffer);
  await writeStorageFile(file.stagedPath,buffer);
  db.prepare("UPDATE rep_visit_upload_files SET state='staged' WHERE attempt_id=? AND phase=? AND ordinal=?").run(attempt.id,phase,ordinal);
  await verifyStorageFile(file.stagedPath,file.sha256,file.size);
  try {await publishStorageFileRetained(file.stagedPath,file.storedPath);}
  catch(error) {
    if(error.code==='EEXIST') throw new HttpError(409,'A visit photo destination already exists. Its contents were preserved.');
    throw error;
  }
  db.prepare("UPDATE rep_visit_upload_files SET state='published' WHERE attempt_id=? AND phase=? AND ordinal=?").run(attempt.id,phase,ordinal);
  await verifyStorageFile(file.storedPath,file.sha256,file.size);
  return file;
}
export function commitVisitUpload(db,attemptId) {
  const result=db.prepare("UPDATE rep_visit_upload_attempts SET state='committed' WHERE id=? AND state='receiving'").run(attemptId);
  if(result.changes!==1) throw new HttpError(409,'Visit upload state changed.');
}
function files(db,id) {
  return db.prepare('SELECT * FROM rep_visit_upload_files WHERE attempt_id=? ORDER BY phase,ordinal').all(id);
}
// Never remove a destination unless it is still the same inode as our retained
// stage. Unknown files, including name collisions, remain available for review.
export async function reconcileVisitUpload(db,attempt) {
  if(!attempt) return 'review';
  const rows=files(db,attempt.id);
  let review=false;
  for(const row of rows) {
    if(attempt.state==='committed') {
      try {
        await verifyStorageFile(row.stored_path,row.sha256,row.byte_size);
        if(await storageFilesShareIdentity(row.staged_path,row.stored_path)) {
          const path=await verifyStorageFile(row.staged_path,row.sha256,row.byte_size);
          await removeStorageFile(path);
        } else if(await exists(row.staged_path)) review=true;
      } catch {review=true;}
      continue;
    }
    try {
      if(row.state==='planned') {
        if(await exists(row.staged_path) || await exists(row.stored_path)) review=true;
        continue;
      }
      const same=await storageFilesShareIdentity(row.staged_path,row.stored_path);
      if(same) await removeProvenPublication(row.staged_path,row.stored_path);
      else if(await exists(row.stored_path)) {review=true;continue;}
      if(await exists(row.staged_path)) {
        const path=await verifyStorageFile(row.staged_path,row.sha256,row.byte_size);
        await removeStorageFile(path);
      }
    } catch {review=true;}
  }
  const state=review?'review':attempt.state==='committed'?'committed':'rolled_back';
  db.prepare(`UPDATE rep_visit_upload_attempts SET state=?,cleaned_at=CASE WHEN ?='committed' THEN CURRENT_TIMESTAMP ELSE cleaned_at END WHERE id=?`)
    .run(state,state,attempt.id);
  return state;
}
export async function verifyCompletedVisitFiles(db,visitId) {
  const attempt=latestVisitUpload(db,visitId);
  if(attempt?.state==='committed') {
    const rows=files(db,attempt.id);
    const linked=db.prepare('SELECT phase,ordinal,stored_path FROM rep_visit_photos WHERE visit_id=?').all(visitId);
    if(!rows.length || rows.length!==linked.length || rows.some(row=>!linked.some(photo=>
      photo.phase===row.phase && photo.ordinal===row.ordinal && photo.stored_path===row.stored_path)))
      throw new HttpError(409,'Visit photo links require review.');
    try {for(const row of rows) await verifyStorageFile(row.stored_path,row.sha256,row.byte_size);}
    catch {throw new HttpError(409,'A committed visit photo is missing or damaged. Keep the local visit for review.');}
    return;
  }
  if(attempt) throw new HttpError(409,'Visit photo storage requires review.');
  // Legacy rows have no stored digest. Check existence and size without changing them.
  const rows=db.prepare('SELECT stored_path FROM rep_visit_photos WHERE visit_id=?').all(visitId);
  if(!rows.length) throw new HttpError(409,'Visit photo links require review.');
  try {for(const row of rows) await verifyStorageFile(row.stored_path);}
  catch {throw new HttpError(409,'A legacy visit photo is missing. Keep the local visit for review.');}
}

export async function verifyVisitPhotoFile(db,visitId,photoId) {
  const photo=db.prepare('SELECT phase,ordinal,stored_path FROM rep_visit_photos WHERE visit_id=? AND id=?').get(visitId,photoId);
  if(!photo) throw new HttpError(404,'Visit photo was not found.');
  const attempt=latestVisitUpload(db,visitId);
  const row=attempt && db.prepare('SELECT * FROM rep_visit_upload_files WHERE attempt_id=? AND phase=? AND ordinal=?')
    .get(attempt.id,photo.phase,photo.ordinal);
  if(attempt && (attempt.state!=='committed' || !row || row.stored_path!==photo.stored_path))
    throw new HttpError(409,'Visit photo link requires review.');
  try {await verifyStorageFile(photo.stored_path,row?.sha256 ?? null,row?.byte_size ?? null);}
  catch {throw new HttpError(409,'The visit photo is missing or damaged. Request a new photo.');}
}
