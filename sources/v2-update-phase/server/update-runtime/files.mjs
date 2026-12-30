import { open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { createPhaseFileReader } from '../integrations/v3/files/v2-file-reader.mjs';
import { resolveStorageFile } from '../modules/storage.js';

const safe=key=>typeof key==='string' && key.length>0 &&
  key.split('/').every(p=>p && p!=='.' && p!=='..' && !/[\\\\\0:]/.test(p));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

export function mountUpdateFiles(app,auth,db,originals) {
  const reader=createPhaseFileReader(db,{
    availability:key=> originals?.availability(key) ?? 'unavailable_in_update_phase',
    async read(key) {
      if (!safe(key)) throw Object.assign(new Error('Unsafe file reference.'),{status:400});
      if (originals?.availability(key)==='available') return originals.read(key);
      let absolute;
      try { absolute=await resolveStorageFile(key); }
      catch { throw Object.assign(new Error('File unavailable.'),{status:404}); }
      const handle=await open(absolute,constants.O_RDONLY|constants.O_NOFOLLOW);
      try {
        const stat=await handle.stat();
        if (!stat.isFile() || stat.size<1 || stat.size>256*1024*1024) throw new Error('Invalid file.');
        const bytes=await handle.readFile();
        const journal=db.prepare("SELECT sha256,byte_size FROM rep_visit_upload_files WHERE stored_path=? AND state='published' LIMIT 1").get(key);
        if (journal && (journal.byte_size!==bytes.length || journal.sha256!==digest(bytes)))
          throw Object.assign(new Error('File integrity requires review.'),{status:409});
        return bytes;
      } finally {await handle.close();}
    }
  },{allowSupervisor:true});
  const serve=reference=>async(req,res,next)=>{
    try {
      const actor=auth.authenticate(req);
      const result=await reader.read(actor.id,reference(req));
      const b=result.bytes;
      const type=b[0]===0xff && b[1]===0xd8 ? 'image/jpeg' :
        b.subarray(0,4).toString()==='RIFF' && b.subarray(8,12).toString()==='WEBP' ? 'image/webp' :
        b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'image/png' : 'application/octet-stream';
      res.set({'Content-Type':type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}).send(b);
    } catch(error) {
      if (['FORBIDDEN','UNAUTHENTICATED','REFERENCE_NOT_FOUND','FILE_UNAVAILABLE_IN_UPDATE_PHASE','ORIGINAL_UNAVAILABLE'].includes(error.code))
        error.status=error.code==='FORBIDDEN'?403:error.code==='UNAUTHENTICATED'?401:404;
      next(error);
    }
  };
  app.get('/api/v3/update/files/visit/:id',serve(req=>({kind:'visit_photo',id:Number(req.params.id)})));
  app.get('/api/v3/update/files/card/:id/:phase/:hash',serve(req=>({
    kind:'card_photo',id:Number(req.params.id),phase:req.params.phase,pathHash:req.params.hash
  })));
  return reader;
}
