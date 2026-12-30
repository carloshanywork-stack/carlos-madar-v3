import { randomUUID, createHash } from 'node:crypto';
import { decideWorkshopQuality } from '../../src/workshop/work-order-service.mjs';

// Synthetic metadata for an already verified local image. No filesystem or scanner access.
export async function seedWorkshopQualityPhoto(db, orderId, userId) {
  const fileId = randomUUID();
  const hash = createHash('sha256').update(fileId).digest('hex');
  await db.query(`INSERT INTO files (id,sha256,byte_size,mime_type,display_name,scan_state,created_by,created_at)
    VALUES ($1,$2,68,'image/png','synthetic.png','accepted',$3,NOW())`, [fileId,hash,userId]);
  await db.query(`INSERT INTO file_locations (id,file_id,storage_target,relative_key,verified_at,verified_sha256,status)
    VALUES ($1,$2,'synthetic',$3,NOW(),$4,'verified')`, [randomUUID(),fileId,fileId,hash]);
  await db.query(`INSERT INTO file_links (id,file_id,entity_type,entity_id,role,display_position,created_at)
    VALUES ($1,$2,'workshop_order',$3,'quality_final',0,NOW())`, [randomUUID(),fileId,orderId]);
  return fileId;
}

export async function approveSyntheticWorkshopQuality(db, actor) {
  const photoFileId = await seedWorkshopQualityPhoto(db, actor.entityId, actor.userId);
  await db.transaction(tx => decideWorkshopQuality(tx, actor, { decision:'approved', photoFileId, reason:'Synthetic quality review' }));
  return photoFileId;
}
