import { randomBytes } from 'node:crypto';
import { createSandbox, loadApp } from './integrated-bootstrap-12.mjs';
import { issueOwnerActivation } from '../server/update-runtime/auth.mjs';
import { updateServiceGroups } from '../web-v3/assets/update-service-panels.mjs';

const sandbox=createSandbox(), {db}=sandbox, origin='https://update.example.invalid';
const app=await loadApp(db,{origin,nativeSigningKey:randomBytes(48)});
const server=app.listen(0,'127.0.0.1');
await new Promise(resolve=>server.once('listening',resolve));
const base='http://127.0.0.1:'+server.address().port;
async function post(path,body) {
  return fetch(base+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
}
try {
  const password='Synthetic-panels-password-123!';
  const setup=await post('/api/v3/setup/admin',{login:'panel-test',password,passwordConfirmation:password,activationToken:issueOwnerActivation(db)});
  if (!setup.ok) throw Error('Setup failed.');
  const login=await post('/api/v3/auth/sessions',{login:'panel-test',password});
  if (!login.ok) throw Error('Login failed.');
  const cookie=login.headers.get('set-cookie').split(';')[0];
  let count=0, failed=[];
  for (const [section,tabs] of Object.entries(updateServiceGroups)) {
    for (const tab of tabs) {
      const path=['attendance','payroll'].includes(section)?tab.path+'?month=2026-01':tab.path;
      const response=await fetch(base+path,{headers:{Cookie:cookie}});count++;
      if (!response.ok) failed.push(section+' '+path+' '+response.status);
    }
  }
  for (const [role,path] of Object.entries({
    operations:'/api/clients',supervisor:'/api/supervisor/qa/queue',sales:'/api/workshop/quotations',
    purchasing:'/api/warehouse/materials',finance:'/api/finance/invoices?kind=sales',accountant:'/api/finance/ledger/entries'
  })) {
    const headers={Origin:origin,Cookie:cookie,'Content-Type':'application/json'};
    const created=await fetch(base+'/api/v3/admin/accounts',{method:'POST',headers,
      body:JSON.stringify({login:'test-'+role,fullName:'Synthetic '+role,role,regions:[],password,passwordConfirmation:password})});
    if (created.status!==201) throw Error('Account creation failed: '+role+' '+created.status);
    const signed=await post('/api/v3/auth/sessions',{login:'test-'+role,password});
    if (!signed.ok) throw Error('Login failed: '+role);
    const roleCookie=signed.headers.get('set-cookie').split(';')[0];
    const allowed=await fetch(base+path,{headers:{Cookie:roleCookie}});
    const denied=await fetch(base+'/api/v3/admin/accounts',{headers:{Cookie:roleCookie}});
    if (!allowed.ok || denied.status!==403) throw Error('Role contract failed: '+role+' '+allowed.status+'/'+denied.status);
  }
  console.log('PASS six browser roles: allowed reads and administrator denial');
  console.log('Panel read contracts:',count,'failures:',failed.length);
  if (failed.length) {console.error(failed.join('\n'));process.exitCode=1;}
} finally {await new Promise(resolve=>server.close(resolve));sandbox.close();}
