import assert from 'node:assert/strict';
import { randomBytes,randomUUID,createHash } from 'node:crypto';
import { mkdirSync,cpSync,readFileSync,writeFileSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { createSandbox,loadApp } from './integrated-bootstrap-14.mjs';
import { issueOwnerActivation } from '../server/update-runtime/auth.mjs';
import { backup,restore } from '../../update-phase-evidence/14/backup-restore.mjs';
process.umask(0o077);
const root=join(process.cwd(),'update-phase-offline/14','restore-integration-'+randomUUID());
mkdirSync(root,{mode:0o700});
const source=join(root,'source'),snapshot=join(root,'snapshot'),restored=join(root,'restored');
mkdirSync(source,{mode:0o700});
const s=createSandbox(),origin='https://update.example.invalid';
let server,cookie='';
try {
  const app=await loadApp(s.db,{origin,nativeSigningKey:randomBytes(48).toString('hex')});
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  async function call(path,body,status=200) {
    const r=await fetch(base+path,{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json',
      'Idempotency-Key':randomUUID()},body:JSON.stringify(body)});
    assert.equal(r.status,status);return {data:await r.json(),headers:r.headers};
  }
  const password='Synthetic-restore-password-14!';
  await call('/api/v3/setup/admin',{login:'restore-test',password,passwordConfirmation:password,activationToken:issueOwnerActivation(s.db)});
  cookie=(await call('/api/v3/auth/sessions',{login:'restore-test',password})).headers.get('set-cookie').split(';')[0];
  const client=(await call('/api/clients',{name:'Synthetic restored client'},201)).data;
  await call('/api/finance/treasury/entries',{kind:'income',category:'Synthetic',amountCents:8700},201);
  const image=await sharp({create:{width:8,height:8,channels:3,background:'#147852'}}).webp().toBuffer();
  const form=new FormData();form.append('logo',new Blob([image],{type:'image/webp'}),'synthetic.webp');
  const upload=await fetch(base+'/api/clients/'+client.id+'/logo',{method:'POST',headers:{Origin:origin,Cookie:cookie,'Idempotency-Key':randomUUID()},body:form});
  assert.equal(upload.status,201);
  const path=s.db.prepare('SELECT logo_path FROM clients WHERE id=?').get(client.id).logo_path;
  await new Promise(r=>server.close(r));server=null;
  // No writers remain in this isolated test before copying the database and files.
  await s.db.backup(join(source,'update.sqlite'));
  cpSync(s.storageRoot,join(source,'storage'),{recursive:true});
  await backup(source,snapshot,{quiesced:true});restore(snapshot,restored);
  const db=new Database(join(restored,'update.sqlite'),{readonly:true});
  try {
    assert.equal(db.pragma('integrity_check',{simple:true}),'ok');
    assert.equal(db.prepare('SELECT logo_path FROM clients WHERE id=?').get(client.id).logo_path,path);
    assert.equal(db.prepare("SELECT SUM(CASE kind WHEN 'income' THEN amount_cents ELSE -amount_cents END) n FROM treasury_entries").get().n,8700);
    assert.equal(createHash('sha256').update(readFileSync(join(restored,'storage',path))).digest('hex'),
      createHash('sha256').update(image).digest('hex'));
  } finally {db.close();}
  writeFileSync(join(source,'storage',path),'damaged');
  // Legacy logos lack stored digests. Missing files are rejected by the reference check.
  const {unlinkSync}=await import('node:fs');unlinkSync(join(source,'storage',path));
  await assert.rejects(()=>backup(source,join(root,'missing'),{quiesced:true}));
  console.log('PASS actual update schema: isolated database, treasury balance, client logo bytes, restore and missing-reference rejection');
} finally {
  if(server) await new Promise(r=>server.close(r));
  s.close();rmSync(root,{recursive:true,force:true});
}
