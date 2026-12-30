import { randomUUID,createHash } from 'node:crypto';
import { extname } from 'node:path';
import { readFile } from 'node:fs/promises';
import { storageDirectory,writeStorageFile,removeStorageFile,resolveStorageFile } from '../modules/storage.js';
import { HttpError,positiveId } from '../modules/http.js';

export function migrateQualityPhotos(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS update_quality_photos (
    id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES workshop_orders(id),
    stored_path TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL, mime TEXT NOT NULL, byte_size INTEGER NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
}
export async function saveQualityPhoto(orderId,file,actorId,db) {
  const id=positiveId(orderId,'orderId');
  if(!db.prepare("SELECT 1 FROM workshop_orders WHERE id=? AND deleted_at IS NULL AND status IN ('in_production','ready')").get(id))
    throw new HttpError(409,'An active workshop order is required.');
  const extension=extname(file.originalname).toLowerCase();
  const path=storageDirectory('Workshop','Orders',String(id),'quality')+'/'+randomUUID()+extension;
  const saved=await writeStorageFile(path,file.buffer);
  try {
    const sha=createHash('sha256').update(file.buffer).digest('hex');
    const photo=Number(db.prepare(`INSERT INTO update_quality_photos(order_id,stored_path,sha256,mime,byte_size,actor_id)
      VALUES(?,?,?,?,?,?)`).run(id,path,sha,file.mimetype,file.buffer.length,actorId).lastInsertRowid);
    return {id:photo,orderId:id,sha256:sha};
  } catch(error) {await removeStorageFile(saved.absolutePath);throw error;}
}
export function mountQualityPhotoReads(app,auth,db) {
  app.get('/api/v3/update/quality-photos/:id',async(req,res,next)=>{
    try {
      const actor=auth.authenticate(req);
      if(!['admin','workshop'].includes(actor.role)) throw new HttpError(403,'Access denied.');
      const row=db.prepare('SELECT * FROM update_quality_photos WHERE id=?').get(positiveId(req.params.id,'photo'));
      if(!row) throw new HttpError(404,'Photo not found.');
      const bytes=await readFile(await resolveStorageFile(row.stored_path));
      if(bytes.length!==row.byte_size || createHash('sha256').update(bytes).digest('hex')!==row.sha256)
        throw new HttpError(409,'Photo integrity mismatch.');
      res.set({'Content-Type':row.mime,'Cache-Control':'private, no-store'}).send(bytes);
    } catch(error){next(error);}
  });
}
