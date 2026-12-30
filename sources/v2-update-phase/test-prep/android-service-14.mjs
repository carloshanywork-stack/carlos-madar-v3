import https from 'node:https';
import { readFileSync } from 'node:fs';
import { randomBytes,randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createSandbox,loadApp } from './integrated-bootstrap-14.mjs';
import { issueOwnerActivation } from '../server/update-runtime/auth.mjs';

const sandbox=createSandbox(),{db}=sandbox,origin='https://update.example.invalid';
const app=await loadApp(db,{origin,nativeSigningKey:randomBytes(48).toString('hex')});
const local=app.listen(0,'127.0.0.1');await new Promise(r=>local.once('listening',r));
const base='http://127.0.0.1:'+local.address().port;
let cookie='';
async function call(method,path,body,status=200) {
  const r=await fetch(base+path,{method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':randomUUID()},
    body:body===undefined?undefined:JSON.stringify(body)});
  const data=await r.json();if(r.status!==status) throw Error('Seed failed '+path+' '+r.status);return {data,r};
}
const password='Synthetic-Android-14-password!';
await call('POST','/api/v3/setup/admin',{login:'android-owner',password,passwordConfirmation:password,activationToken:issueOwnerActivation(db)});
cookie=(await call('POST','/api/v3/auth/sessions',{login:'android-owner',password})).r.headers.get('set-cookie').split(';')[0];
const rep=(await call('POST','/api/v3/admin/accounts',{login:'android-rep',fullName:'Synthetic rep',role:'rep',regions:['East'],password,passwordConfirmation:password},201)).data.id;
const client=(await call('POST','/api/clients',{name:'Synthetic Android'},201)).data.id;
db.prepare("UPDATE clients SET code='CIB' WHERE id=?").run(client);
const employee=db.prepare('SELECT id FROM employees WHERE user_id=?').get(rep).id;
const machine=Number(db.prepare("INSERT INTO machines(code,name_ar,area,latitude,longitude,is_location_locked) VALUES('M14','Synthetic machine','East',30,31,1)").run().lastInsertRowid);
db.prepare("INSERT INTO client_machines(client_id,machine_id,site_area,active) VALUES(?,?,'East',1)").run(client,machine);
const b='/api/v3/admin/maintenance',branch=randomUUID(),area=randomUUID(),site=randomUUID();
for(const [type,id,extra] of [['branches',branch,{label:'East branch'}],['areas',area,{label:'East',legacyArea:'East'}],
  ['sites',site,{label:'East site',areaId:area,branchId:branch}]])
  await call('POST',b+'/directory/'+type,{id,clientId:client,label:type,sourceRef:'synthetic',...extra});
const month=new Date().toISOString().slice(0,7);
await call('POST',b+'/eligibility',{reviewId:randomUUID(),clientId:client,machineId:machine,kind:'month',effectiveMonth:month,
  siteId:site,sourceType:'owner_review',sourceRef:'synthetic'});
const cycle=(await call('POST',b+'/cycles',{requestId:randomUUID(),clientId:client,month})).data;
await call('POST',b+'/cycles/'+cycle.cycleId+'/areas',{requestId:randomUUID(),areaId:area,branchId:branch,siteId:site,
  repEmployeeId:employee,employeeIds:[],machineIds:[machine],plannedDate:null,note:'Synthetic'});
// Read the assigned card through the actual native API contract.
const repLogin=await fetch(base+'/api/rep/login',{method:'POST',headers:{'Content-Type':'application/json','x-madar-native-client':'android'},
  body:JSON.stringify({username:'android-rep',password,deviceId:'seed-reader'})});
const token=(await repLogin.json()).token;
const route=await fetch(base+'/api/rep/today-route',{headers:{Authorization:'Bearer '+token}});
const cardId=(await route.json()).regions.flatMap(r=>r.machines)[0].cardId;
let drop=true,dropped=0;
const tlsDir=join(process.cwd(),'update-phase-offline/14/tls');
const server=https.createServer({key:readFileSync(join(tlsDir,'server.key')),cert:readFileSync(join(tlsDir,'server.crt'))},(req,res)=>{
  if(req.url==='/__test/info') {res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({cardId,repId:rep,machineCode:'M14'}));}
  if(req.url==='/__test/release') {drop=false;return res.end('released');}
  if(req.url==='/__test/assert') {
    const visits=db.prepare('SELECT id FROM rep_visits WHERE card_id=?').all(cardId);
    const photos=visits.length?db.prepare('SELECT stored_path FROM rep_visit_photos WHERE visit_id=? ORDER BY phase,ordinal').all(visits[0].id):[];
    const expected=String(req.headers['x-synthetic-photo-hashes']??'').split(',');
    const valid=photos.length===expected.length && photos.every((p,i)=>{try{return awaitHash(readFileSync(join(sandbox.storageRoot,p.stored_path)))===expected[i];}catch{return false;}});
    return res.end(JSON.stringify({visits:visits.length,photos:photos.length,valid,dropped}));
  }
  if(req.url.startsWith('/api/rep/sync-visit') && drop) {
    const end=res.end.bind(res);
    res.end=(...args)=>{if(res.statusCode>=200 && res.statusCode<300){dropped++;req.socket.destroy();return res;}return end(...args);};
  }
  return app(req,res);
});
function awaitHash(b) {return createHash('sha256').update(b).digest('hex');}
import { createHash } from 'node:crypto';
server.listen(18443,'127.0.0.1',()=>console.log('READY isolated Android TLS service'));
function stop(){server.close();local.close(()=>{sandbox.close();process.exit(0);});}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
