import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { createSandbox, loadApp } from './integrated-bootstrap-12.mjs';
import { issueOwnerActivation } from '../server/update-runtime/auth.mjs';

const sandbox=createSandbox(), {db}=sandbox;
const origin='https://update.example.invalid';
const app=await loadApp(db,{origin,nativeSigningKey:randomBytes(48).toString('hex')});
const server=app.listen(0,'127.0.0.1');
await new Promise(resolve=>server.once('listening',resolve));
const base='http://127.0.0.1:'+server.address().port;
let cookie='', passed=0;
async function call(method,path,body,{auth=cookie,native=false,status=200,key=randomUUID()}={}) {
  const headers={};
  if (auth) headers[native?'Authorization':'Cookie']=native?'Bearer '+auth:auth;
  if (native) headers['x-madar-native-client']='android';
  else headers.Origin=origin;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type']='application/json';
    headers['Idempotency-Key']=key;
  }
  const response=await fetch(base+path,{method,headers,body:body instanceof FormData?body:body?JSON.stringify(body):undefined});
  const data=await response.json();
  if (response.status!==status) throw new Error(method+' '+path+' expected '+status+' got '+response.status+' '+JSON.stringify(data));
  passed++;
  return {data,response};
}
try {
  const activation=issueOwnerActivation(db), password='Synthetic-test-password-123!';
  await call('POST','/api/v3/setup/admin',{login:'owner-test',password,passwordConfirmation:password,activationToken:activation});
  const login=await call('POST','/api/v3/auth/sessions',{login:'owner-test',password});
  cookie=login.response.headers.get('set-cookie').split(';')[0];
  const createAccount=async(login)=> (await call('POST','/api/v3/admin/accounts',{
    login,fullName:'Synthetic '+login,role:'rep',regions:['East'],password,passwordConfirmation:password
  },{status:201})).data.id;
  const repId=await createAccount('rep-test'), otherId=await createAccount('other-test');
  const repLogin=await call('POST','/api/rep/login',{username:'rep-test',password,deviceId:'test-device'},{auth:'',native:true});
  const otherLogin=await call('POST','/api/rep/login',{username:'other-test',password,deviceId:'other-device'},{auth:'',native:true});
  const rep=repLogin.data.token, other=otherLogin.data.token;
  const repOpt={auth:rep,native:true}, otherOpt={auth:other,native:true};
  await call('GET','/api/clients',undefined,{...repOpt,status:403});
  const clientKey=randomUUID();
  const client=(await call('POST','/api/clients',{name:'Synthetic Client'},{status:201,key:clientKey})).data;
  const clientReplay=(await call('POST','/api/clients',{name:'Synthetic Client'},{status:201,key:clientKey})).data;
  assert.equal(client.id,clientReplay.id);
  await call('POST','/api/clients',{name:'Changed'},{status:409,key:clientKey});
  await call('GET','/api/v3/update/operations/'+clientKey);
  const clientId=Number(client.id);
  db.prepare("UPDATE clients SET code='CIB' WHERE id=?").run(clientId);
  const employeeId=db.prepare('SELECT id FROM employees WHERE user_id=?').get(repId).id;
  const machineId=Number(db.prepare("INSERT INTO machines(code,name_ar,area,latitude,longitude,is_location_locked) VALUES('M1','Synthetic machine','East',30,31,1)").run().lastInsertRowid);
  db.prepare("INSERT INTO client_machines(client_id,machine_id,site_area,active) VALUES(?,?,'East',1)").run(clientId,machineId);
  const b='/api/v3/admin/maintenance', branch=randomUUID(), area=randomUUID(), site=randomUUID();
  const reg=async(type,id,extra)=>call('POST',b+'/directory/'+type,{id,clientId,label:type,sourceRef:'synthetic',...extra},{status:200});
  await reg('branches',branch,{label:'East branch'});
  await reg('areas',area,{label:'East',legacyArea:'East'});
  await reg('sites',site,{label:'East site',areaId:area,branchId:branch});
  const month=new Date().toISOString().slice(0,7);
  await call('POST',b+'/eligibility',{reviewId:randomUUID(),clientId,machineId,kind:'month',effectiveMonth:month,siteId:site,sourceType:'owner_review',sourceRef:'synthetic'});
  const cycle=(await call('POST',b+'/cycles',{requestId:randomUUID(),clientId,month})).data;
  const publish={requestId:randomUUID(),areaId:area,branchId:branch,siteId:site,repEmployeeId:employeeId,
    employeeIds:[],machineIds:[machineId],plannedDate:null,note:'Synthetic'};
  const order=(await call('POST',b+'/cycles/'+cycle.cycleId+'/areas',publish)).data;
  const route=(await call('GET','/api/rep/today-route',undefined,repOpt)).data;
  const cards=route.regions.flatMap(r=>r.machines);
  assert.equal(cards.length,1);
  assert.equal((await call('GET','/api/rep/today-route',undefined,otherOpt)).data.regions.flatMap(r=>r.machines).length,0);
  const cardId=cards[0].cardId, visitUuid=randomUUID();
  const location={latitude:30,longitude:31,accuracy:5,updatedAt:new Date().toISOString()};
  await call('POST','/api/rep/device-heartbeat',{installationId:'synthetic-device',appVersionCode:48},repOpt);
  const attendance={actionUuid:randomUUID(),action:'in',occurredAt:new Date().toISOString(),location,biometricVerified:true};
  await call('POST','/api/rep/attendance/sync',attendance,repOpt);
  await call('POST','/api/rep/attendance/sync',attendance,repOpt);
  await call('GET','/api/rep/attendance/today',undefined,repOpt);
  await call('POST','/api/rep/machines/'+cardId+'/start-work',{visitUuid,location},{...otherOpt,status:403});
  await call('POST','/api/rep/machines/'+cardId+'/start-work',{visitUuid,location:{...location,isMock:true}},{...repOpt,status:400});
  await call('POST','/api/rep/machines/'+cardId+'/start-work',{visitUuid,location},repOpt);
  const image=await sharp({create:{width:16,height:16,channels:3,background:'#346789'}}).jpeg().toBuffer();
  const webp=await sharp(image).webp().toBuffer();
  const now=new Date().toISOString();
  const visit={visitUuid,cardId,machineCode:'M1',regionName:'East',machineCondition:'working',reasonIds:[],
    notes:'Synthetic',capturedAt:now,photoPolicyVersion:2,beforeCapturedAt:[now],afterCapturedAt:[now],location};
  const form=()=>{const f=new FormData();f.append('visit',JSON.stringify(visit));f.append('beforePhoto',new Blob([image],{type:'image/jpeg'}),'before.jpg');f.append('afterPhoto',new Blob([webp],{type:'image/webp'}),'after.webp');return f;};
  const first=(await call('POST','/api/rep/sync-visit',form(),repOpt)).data;
  const replay=(await call('POST','/api/rep/sync-visit',form(),repOpt)).data;
  assert.equal(first.visitId??first.id,replay.visitId??replay.id);
  const rows=db.prepare('SELECT stored_path FROM rep_visit_photos ORDER BY phase').all();
  assert.equal(rows.length,2);
  const {readFileSync}=await import('node:fs');
  assert(rows.some(r=>readFileSync(join(sandbox.storageRoot,r.stored_path)).equals(image)));
  assert(rows.some(r=>readFileSync(join(sandbox.storageRoot,r.stored_path)).equals(webp)));
  const visitRow=db.prepare('SELECT id FROM rep_visits WHERE visit_uuid=?').get(visitUuid);
  const photo=db.prepare('SELECT id FROM rep_visit_photos WHERE visit_id=? ORDER BY id').get(visitRow.id);
  await call('POST','/api/v3/admin/accounts',{login:'supervisor-test',fullName:'Synthetic supervisor',role:'supervisor',
    regions:[],password,passwordConfirmation:password},{status:201});
  const supervisorLogin=await call('POST','/api/v3/auth/sessions',{login:'supervisor-test',password});
  const supervisorCookie=supervisorLogin.response.headers.get('set-cookie').split(';')[0];
  const filePath='/api/v3/update/files/visit/'+photo.id;
  for (const authorization of [{Cookie:cookie},{Cookie:supervisorCookie},{Authorization:'Bearer '+rep}]) {
    const response=await fetch(base+filePath,{headers:authorization});
    assert.equal(response.status,200);
    const bytes=Buffer.from(await response.arrayBuffer());assert(bytes.equals(image)||bytes.equals(webp));
  }
  assert.equal((await fetch(base+filePath,{headers:{Authorization:'Bearer '+other}})).status,403);
  const queue=(await call('GET','/api/supervisor/qa/queue',undefined,{auth:supervisorCookie})).data;
  assert(queue.visits[0].beforePhotos[0].url.startsWith('/api/v3/update/files/'));
  const workbook=await fetch(base+'/api/supervisor/reports/approved-visits.xlsx',{headers:{Cookie:supervisorCookie}});
  assert.equal(workbook.status,200);
  assert.equal(Buffer.from(await workbook.arrayBuffer()).subarray(0,2).toString(),'PK');
  const reviewBase='/api/supervisor/visits/'+visitRow.id;
  await call('POST',reviewBase+'/photos/'+photo.id+'/review',{action:'reshoot',note:'Synthetic reason'});
  await call('POST',reviewBase+'/review',{action:'approve'},{status:409});
  await call('POST',reviewBase+'/photos/'+photo.id+'/review',{action:'approve'});
  await call('POST',reviewBase+'/review',{action:'reshoot',note:'Synthetic reshoot'});
  assert.equal(db.prepare('SELECT COUNT(*) n FROM rep_visit_photos WHERE visit_id=?').get(visitRow.id).n,2);
  await call('GET','/api/rep/visits/'+visitUuid+'/review-status',undefined,repOpt);
  const refresh=(await call('POST','/api/rep/refresh',{deviceId:'test-device',refreshToken:repLogin.data.refreshToken},{auth:'',native:true})).data;
  await call('GET','/api/rep/today-route',undefined,{...repOpt,status:401});
  await call('POST','/api/rep/refresh',{deviceId:'test-device',refreshToken:repLogin.data.refreshToken},{auth:'',native:true,status:401});
  await call('GET','/api/rep/today-route',undefined,{auth:refresh.token,native:true,status:401});
  const second=new (await import('better-sqlite3')).default(sandbox.databasePath,{readonly:true});
  assert.equal(second.prepare('SELECT COUNT(*) n FROM rep_visit_photos').get().n,2);second.close();
  console.log('PASS integrated HTTP, role isolation, GPS rejection, assignment, upload, byte preservation, replay, review, reshoot, operation replay, refresh reuse and SQLite reopen; requests='+passed);
} finally {await new Promise(resolve=>server.close(resolve));sandbox.close();}
