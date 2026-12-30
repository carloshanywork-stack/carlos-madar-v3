import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createSandbox,loadApp} from './integrated-bootstrap-14.mjs';
import {groups,exportsBySection} from '../web-v3/assets/update-service-panels.mjs';
import {definitions} from '../web-v3/assets/update-operations-tools.mjs';
import {issueOwnerActivation} from '../server/update-runtime/auth.mjs';
const s=createSandbox();
try {
 const app=await loadApp(s.db,{origin:'https://update.example.invalid',nativeSigningKey:randomBytes(48).toString('hex')});
 const {updateBusinessModules}=await import('../server/update-runtime/business.mjs');
 const direct=app._router.stack.filter(l=>l.route).map(l=>({prefix:'',layer:l,dependency:'update-runtime'}));
 const mounted=updateBusinessModules.flatMap(([prefix,router,roles])=>router.stack.filter(l=>l.route).map(layer=>({prefix,layer,roles,dependency:prefix})));
 const rep=(await import('../server/modules/rep/routes.js')).default;
 mounted.push(...rep.stack.filter(l=>l.route).map(layer=>({prefix:'/api/rep',layer,dependency:'native rep'})));
 const routes=[...direct,...mounted];
 function match(method,path) {
   const p=path.split('?')[0].replace(/:[A-Za-z]+/g,'1');
   return routes.filter(({prefix,layer})=>{
     if(prefix && p!==prefix && !p.startsWith(prefix+'/')) return false;
     const rest=p.slice(prefix.length)||'/';
     return Boolean(layer.route.methods[method.toLowerCase()] && layer.match(rest));
   }).map(({prefix,layer,dependency,roles})=>({path:prefix+layer.route.path,dependency,roles}));
 }
 const entries=[];
 for(const [section,tabs] of Object.entries(groups)) for(const tab of tabs) {
   for(const [method,path,kind,label] of [['GET',tab.path,'read',tab.label],...tab.actions.map(a=>[
     a.method.endsWith('_BODY')?a.method.split('_')[0]:/APPROVE|RESHOOT|RESOOT/.test(a.method)?'POST':a.method,a.path,'action',a.label])]) {
     const matches=match(method,path);
     entries.push({section,kind,label,method,path,status:matches.length?'mounted':'unbound',matches,
       dependency:matches.length?undefined:'No matching mounted handler for this HTTP method'});
   }
 }
 function add(section,kind,label,method,path) {
   const matches=match(method,path);
   entries.push({section,kind,label,method,path,status:matches.length?'mounted':'unbound',matches,
     dependency:matches.length?undefined:'No matching mounted handler for this HTTP method'});
 }
 for(const [section,links] of Object.entries(exportsBySection)) for(const [label,path] of links)
   add(section,'download',label,'GET',path);
 for(const [label,path] of definitions) add('integration-tools','action',label,'POST',path);
 add('integration-tools','read','سجل المرتجعات','GET','/api/v3/update/finished-returns');
 for(const format of ['pdf','pptx','docx']) add('integration-tools','download',format,'GET','/api/v3/update/exports/quote/:id/'+format);
 for(const [method,path] of [
   ['GET','/api/v3/admin/maintenance/cycle-references'],['GET','/api/v3/admin/maintenance/directory/review'],
   ['GET','/api/v3/admin/maintenance/cycles'],['POST','/api/v3/admin/maintenance/cycles'],
   ['POST','/api/v3/admin/maintenance/cycles/:cycle/areas'],
   ['GET','/api/v3/admin/maintenance/cycles/:cycle/orders/:order'],
   ['PATCH','/api/v3/admin/maintenance/cycles/:cycle/orders/:order'],
   ['GET','/api/v3/admin/maintenance/cycles/:cycle/orders/:order/progress'],
   ['GET','/api/v3/update/maintenance-analysis'],['GET','/api/maintenance/analysis/export.xlsx']
 ]) add('maintenance-cycle','contract',path,method,path);
 for(const [method,path] of [
   ['GET','/api/v3/app-releases'],['GET','/api/v3/app-releases/history'],
   ['GET','/api/v3/app-releases/:target/download'],['POST','/api/v3/app-releases/:target/publish'],
   ['POST','/api/v3/app-releases/:target/:id/withdraw']
 ]) add('app-downloads','contract',path,method,path);
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port,probes=[];
 try {
   const origin='https://update.example.invalid',password='Synthetic-inventory-password-14!';
   const headers={Origin:origin,'Content-Type':'application/json'};
   const setup=await fetch(base+'/api/v3/setup/admin',{method:'POST',headers,body:JSON.stringify({
     login:'inventory-test',password,passwordConfirmation:password,activationToken:issueOwnerActivation(s.db)})});
   if(!setup.ok) throw Error('Synthetic setup failed.');
   const login=await fetch(base+'/api/v3/auth/sessions',{method:'POST',headers,body:JSON.stringify({login:'inventory-test',password})});
   if(!login.ok) throw Error('Synthetic login failed.');
   headers.Cookie=login.headers.get('set-cookie').split(';')[0];
   for(const [method,path,dependency] of [
     ['GET','/api/v3/v5/overview','Legacy V5 command center; replaced by update overview'],
     ['GET','/api/v3/maintenance/reports','Legacy report versions; current analysis uses V2 workbook'],
     ['GET','/api/v3/maintenance/orders/1/unmatched-folders','Legacy folder import and review disabled'],
     ['POST','/api/v3/maintenance/orders/1/trip-folders/import','Legacy folder import disabled'],
     ['POST','/api/v3/admin/diagnostics/import','Legacy diagnostics import unavailable']
   ]) {
     const r=await fetch(base+path,{method,headers, ...(method==='POST'?{body:'{}'}:{})});
     probes.push({method,path,status:r.status,dependency});
   }
 } finally {await new Promise(r=>server.close(r));}
 const out=join(process.cwd(),'update-phase-evidence/14/runtime-inventory.json');
 writeFileSync(out,JSON.stringify({scope:'Mounted Express routes and exported active panel configuration. Does not prove request schemas or middleware authorization. Office review has alternate path at runtime.',entries,legacyProbes:probes},null,2)+'\n');
 writeFileSync(out.replace('.json','.tsv'),'section\tkind\tmethod\tpath\tstatus\tdependency\n'+entries.map(e=>[e.section,e.kind,e.method,e.path,e.status,e.matches.map(m=>m.dependency).join(',')||e.dependency].join('\t')).join('\n')+'\n');
 console.log('Active panel contracts',entries.length,'unbound',entries.filter(e=>e.status==='unbound').length);
 for(const p of probes) console.log('Legacy probe',p.method,p.path,p.status);
 for(const e of entries.filter(e=>e.status==='unbound')) console.log(e.section,e.method,e.path);
} finally{s.close();}
