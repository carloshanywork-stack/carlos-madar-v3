import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fixture } from './maintenance-fixture.mjs';
import { png } from './synthetic-photo.mjs';

const f=fixture(), sessions=new Map(), events=[];
const web=new URL('../web-v3/',import.meta.url);
const profiles=new Map([
  [1,{userId:1,login:'admin',role:'admin',permissionCodes:['maintenance.manage']}],
  [2,{userId:2,login:'rep1',role:'rep',permissionCodes:[]}],
  [3,{userId:3,login:'rep2',role:'rep',permissionCodes:[]}]
]);
const passwords=new Map([['admin','synthetic-admin'],['rep1','synthetic-rep1'],['rep2','synthetic-rep2']]);
const apis=new Map([1,2,3].map(id=>[id,id===1?f.api:id===2?f.rep:f.other]));
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  const send=(status,data,type='application/json')=>{
    res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'"});
    res.end(type==='application/json'?JSON.stringify(data):data);
  };
  const token=(req.headers.authorization||'').replace(/^Bearer /,'');
  const actor=sessions.get(token);
  try {
    if (req.method==='GET' && (['/', '/index.html', '/cycles'].includes(url.pathname)))
      return send(200,await readFile(new URL('index.html',web)),'text/html; charset=utf-8');
    if (req.method==='GET' && /^\/assets\/(?:fonts\/)?[A-Za-z0-9_-]+\.(?:mjs|css|svg|woff2?|png)$/.test(url.pathname)) {
      const file=url.pathname.slice(1);
      let bytes=await readFile(new URL(file,web));
      if (file==='assets/app.mjs') {
        const original="./maintenance-cycle-console.mjs";
        if (!bytes.toString().includes(original)) throw Error('Console import not found');
        bytes=Buffer.from(bytes.toString().replace(original,'/__test/maintenance-console-adapter.mjs'));
      }
      const ext=file.split('.').pop();
      return send(200,bytes,({mjs:'text/javascript',css:'text/css',svg:'image/svg+xml',woff2:'font/woff2',woff:'font/woff',png:'image/png'})[ext]);
    }
    if (req.method==='GET' && url.pathname==='/__test/maintenance-console-adapter.mjs')
      return send(200,"import {renderMaintenanceCyclesConsole as render} from '/assets/maintenance-cycle-console.mjs'; export function renderMaintenanceCyclesConsole(args){return render({...args,reviewRequest:args.apiRequest});}",'text/javascript');
    let raw='';
    for await (const chunk of req) {raw+=chunk;if(raw.length>65536) return send(413,{error:'Request too large'});}
    const body=raw?JSON.parse(raw):undefined;
    if (url.pathname==='/api/v3/health' && req.method==='GET') return send(200,{status:'ok',testOnly:true});
    if (url.pathname==='/api/v3/setup/status' && req.method==='GET') return send(200,{setupRequired:false});
    if (url.pathname==='/api/v3/auth/sessions' && req.method==='POST') {
      const profile=[...profiles.values()].find(p=>p.login===body?.login);
      if (!profile || passwords.get(profile.login)!==body.password) return send(401,{error:'Invalid synthetic credentials'});
      if (profile.role==='rep' && body.appCode==='web') {
        events.push({path:url.pathname,status:403,role:'rep'});
        return send(403,{error:'حساب المندوب مخصص للتطبيق الميداني.'});
      }
      if (!['web','rep-android'].includes(body.appCode)) return send(403,{error:'Invalid app'});
      const accessToken=randomBytes(24).toString('hex');sessions.set(accessToken,profile.userId);
      events.push({path:url.pathname,status:200,role:profile.role});
      return send(200,{status:'authenticated',accessToken});
    }
    if (!actor) return send(401,{error:'Authentication required'});
    const profile=profiles.get(actor);
    if (url.pathname==='/api/v3/auth/me' && req.method==='GET') return send(200,{profile});
    if (url.pathname==='/api/v3/auth/logout' && req.method==='POST') {sessions.delete(token);return send(200,{ok:true});}
    if (url.pathname==='/__test/evidence' && req.method==='GET' && actor===1)
      return send(200,{events,counts:{orders:f.count('maintenance_orders'),visits:f.count('rep_visits'),
        photos:f.count('rep_visit_photos'),decisions:f.count('rep_visit_photo_decisions')}});
    if (url.pathname==='/__test/rep/submit' && req.method==='POST') {
      if (profile.role!=='rep') return send(403,{error:'Representative required'});
      const card=f.rep.workflow.route(actor).find(c=>c.card_id===body.cardId);
      if (!card) return send(403,{error:'Card unavailable'});
      const visit={...f.visit(body.cardId),visitUuid:body.visitUuid,machineCode:card.machine_code};
      const result=await apis.get(actor).request('/api/rep/sync-visit',{method:'POST',body:{
        visit:JSON.stringify(visit),files:[{fieldname:'beforePhoto',buffer:png(10)},{fieldname:'afterPhoto',buffer:png(20)}]}});
      events.push({path:url.pathname,status:200,role:profile.role});
      return send(200,result);
    }
    if (url.pathname.startsWith('/api/')) {
      try {
        const api=apis.get(actor);
        if (url.pathname.endsWith('/content') && req.method==='GET') {
          const result=await api.authorizedFetch(url.pathname);
          events.push({path:url.pathname,status:200,role:profile.role});
          return send(200,Buffer.from(await result.arrayBuffer()),'image/png');
        }
        const result=await api.request(url.pathname+url.search,{method:req.method,body});
        events.push({path:url.pathname,status:200,role:profile.role});
        return send(200,result);
      } catch(error) {
        events.push({path:url.pathname,status:error.status||500,role:profile.role});
        throw error;
      }
    }
    return send(404,{error:'Not found'});
  } catch(error) {return send(error.status||500,{error:{message:error.message}});}
});
server.listen(0,'127.0.0.1',()=>process.stdout.write('TEST_ONLY http://127.0.0.1:'+server.address().port+'\n'));
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>server.close(()=>{f.db.close();process.exit(0);}));
