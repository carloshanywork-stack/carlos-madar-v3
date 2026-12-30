import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import sharp from 'sharp';
import { memoryUpload } from '../modules/upload.js';
import { saveClientLogo } from '../modules/clients/service.js';
import { saveWorkshopDesign } from '../modules/workshop/service.js';
import { saveQualityPhoto } from './quality-photos.mjs';
import { requireOperationKey } from './operations.mjs';

const imageTypes={'.jpg':['image/jpeg','jpeg'],'.jpeg':['image/jpeg','jpeg'],
  '.png':['image/png','png'],'.webp':['image/webp','webp']};
export function mountUpdateAttachments(app,authenticated,db) {
  function mount(path,roles,field,extensions,maxBytes,save) {
    const parse=memoryUpload({maxBytes,extensions}).single(field);
    app.post(path,authenticated,(req,res,next)=>{
      if (!roles.includes(req.updateActor.role)) return res.status(403).json({error:'Access denied.'});
      next();
    },(req,res,next)=>parse(req,res,error=>{
      if (error) return res.status(400).json({error:'Invalid or oversized upload.'});
      next();
    }),async(req,res,next)=>{
      try {
        const file=req.file, extension=extname(file?.originalname??'').toLowerCase();
        if (!file?.buffer?.length || Object.keys(req.body??{}).length) return res.status(400).json({error:'One file is required.'});
        const image=imageTypes[extension];
        if (image) {
          if (file.mimetype!==image[0]) return res.status(400).json({error:'Image MIME mismatch.'});
          const input=sharp(file.buffer,{failOn:'error',limitInputPixels:40_000_000});
          const metadata=await input.metadata();
          if (metadata.format!==image[1] || !metadata.width || !metadata.height) throw Error('Invalid image.');
          await input.stats();
        } else if (extension!=='.pdf' || file.mimetype!=='application/pdf' ||
          !file.buffer.subarray(0,5).equals(Buffer.from('%PDF-')) ||
          !file.buffer.subarray(-1024).includes(Buffer.from('%%EOF'))) {
          return res.status(400).json({error:'Invalid PDF.'});
        }
        req.updateUploadFingerprint=[file.originalname,file.mimetype,createHash('sha256').update(file.buffer).digest('hex')];
        next();
      } catch {res.status(400).json({error:'Invalid file content.'});}
    },requireOperationKey(db),(req,res,next)=>{
      Promise.resolve(save(req.params.id,req.file,req.user.id,db))
        .then(result=>res.status(201).json(result),next);
    });
  }
  mount('/api/clients/:id/logo',['admin'],'logo',
    Object.keys(imageTypes),10*1024*1024,saveClientLogo);
  mount('/api/workshop/orders/:id/quality-photos',['admin','workshop'],'file',
    Object.keys(imageTypes),10*1024*1024,saveQualityPhoto);
  mount('/api/workshop/orders/:id/designs',['admin','workshop'],'file',
    ['.pdf'],40*1024*1024,saveWorkshopDesign);
}
