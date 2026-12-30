import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sandbox13, app13 } from './bootstrap-13.mjs';
import { inspectApk, validateRelease, UPDATE_PACKAGES } from '../server/update-runtime/app-releases.mjs';
import { issueOwnerActivation } from '../server/update-runtime/auth.mjs';

const [repFile,adminFile]=process.argv.slice(2);
if (!repFile || !adminFile) throw Error('Provide two local verification APK paths.');
const tools={aapt:'/home/carlos/android-sdk/build-tools/36.0.0/aapt',
  apksigner:'/home/carlos/android-sdk/build-tools/36.0.0/apksigner'};
const packages={rep:UPDATE_PACKAGES.rep+'.verification',admin:UPDATE_PACKAGES.admin+'.verification'};
const infos={rep:await inspectApk(resolve(repFile),tools),admin:await inspectApk(resolve(adminFile),tools)};
const policy={rep:{signer:infos.rep.signer,origin:'https://update-verification.example.org'},
  admin:{signer:infos.admin.signer,origin:'https://update-verification.example.org'}};
for (const target of ['rep','admin']) {
  validateRelease(infos[target],target,policy,packages);
  assert.throws(()=>validateRelease(infos[target],target,policy,UPDATE_PACKAGES));
  assert.throws(()=>validateRelease({...infos[target],signer:'0'.repeat(64)},target,policy,packages));
  assert.throws(()=>validateRelease({...infos[target],origin:'https://wrong.example.org'},target,policy,packages));
  assert.throws(()=>validateRelease({...infos[target],versionCode:0},target,policy,packages));
}
const sandbox=sandbox13(), root=join(sandbox.dataDirectory,'app-releases');
for (const path of [root,join(root,'incoming'),join(root,'artifacts')]) mkdirSync(path,{mode:0o700});
copyFileSync(repFile,join(root,'incoming','rep.apk'));copyFileSync(adminFile,join(root,'incoming','admin.apk'));
const origin='https://update-verification.example.org';
const app=await app13(sandbox.db,{origin,nativeSigningKey:randomBytes(48),releaseConfig:{root,policy,packages,tools}});
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const base='http://127.0.0.1:'+server.address().port;
let count=0;
async function request(path,{method='GET',cookie='',body,status=200,bytes=false}={}) {
  const headers={Origin:origin};
  if (cookie) headers.Cookie=cookie;
  if (body) headers['Content-Type']='application/json';
  const response=await fetch(base+path,{method,headers,body:body?JSON.stringify(body):undefined});
  assert.equal(response.status,status,method+' '+path);
  count++;
  return {response,data:bytes?Buffer.from(await response.arrayBuffer()):await response.json()};
}
async function login(login,password) {
  const {response}=await request('/api/v3/auth/sessions',{method:'POST',body:{login,password}});
  return response.headers.get('set-cookie').split(';')[0];
}
try {
  const password='Synthetic-release-test-password-123!';
  await request('/api/v3/setup/admin',{method:'POST',body:{login:'owner-test',password,passwordConfirmation:password,
    activationToken:issueOwnerActivation(sandbox.db)}});
  const admin=await login('owner-test',password);
  for (const [login,role] of [['rep-test','rep'],['sales-test','sales']])
    await request('/api/v3/admin/accounts',{method:'POST',cookie:admin,status:201,
      body:{login,role,fullName:'Synthetic account',regions:role==='rep'?['East']:[],password,passwordConfirmation:password}});
  const rep=await login('rep-test',password), sales=await login('sales-test',password);
  await request('/api/v3/app-releases',{status:401});
  await request('/api/v3/app-releases',{cookie:sales,status:403});
  await request('/api/v3/app-releases/history',{cookie:rep,status:403});
  assert.deepEqual((await request('/api/v3/app-releases',{cookie:rep})).data.releases,[{target:'rep',release:null}]);
  await request('/api/v3/app-releases/admin/download',{cookie:rep,status:403});
  await request('/api/v3/app-releases/rep/download',{cookie:rep,status:404});
  await request('/api/clients',{cookie:rep,status:403});
  await request('/api/v3/app-releases/rep/publish',{method:'POST',cookie:rep,body:{},status:403});
  // A correctly signed APK for the wrong package must be rejected.
  copyFileSync(adminFile,join(root,'incoming','rep.apk'));
  await request('/api/v3/app-releases/rep/publish',{method:'POST',cookie:admin,body:{},status:409});
  writeFileSync(join(root,'incoming','rep.apk'),Buffer.from('not a signed APK'));
  await request('/api/v3/app-releases/rep/publish',{method:'POST',cookie:admin,body:{},status:409});
  copyFileSync(repFile,join(root,'incoming','rep.apk'));
  const repRelease=(await request('/api/v3/app-releases/rep/publish',{method:'POST',cookie:admin,body:{},status:201})).data.release;
  const adminRelease=(await request('/api/v3/app-releases/admin/publish',{method:'POST',cookie:admin,body:{},status:201})).data.release;
  assert.equal((await request('/api/v3/app-releases',{cookie:admin})).data.releases.length,2);
  assert.equal((await request('/api/v3/app-releases/history',{cookie:admin})).data.releases.length,2);
  const downloaded=await request('/api/v3/app-releases/rep/download',{cookie:rep,bytes:true});
  assert.deepEqual(downloaded.data,readFileSync(repFile));
  assert.equal(downloaded.response.headers.get('x-content-sha256'),repRelease.apkSha256);
  await request('/api/v3/app-releases/rep/publish',{method:'POST',cookie:admin,body:{},status:409});
  const artifact=join(root,'artifacts',repRelease.apkSha256+'.apk');
  writeFileSync(artifact,Buffer.from('tampered'));
  await request('/api/v3/app-releases/rep/download',{cookie:rep,status:409});
  writeFileSync(artifact,readFileSync(repFile));
  await request('/api/v3/app-releases/rep/'+repRelease.id+'/withdraw',{method:'POST',cookie:rep,body:{},status:403});
  await request('/api/v3/app-releases/rep/'+repRelease.id+'/withdraw',{method:'POST',cookie:admin,body:{}});
  await request('/api/v3/app-releases/rep/download',{cookie:rep,status:404});
  await request('/api/v3/app-releases/rep/publish',{method:'POST',cookie:admin,body:{},status:409});
  await request('/api/v3/app-releases/admin/'+adminRelease.id+'/withdraw',{method:'POST',cookie:admin,body:{}});
  assert.ok((await request('/api/v3/app-releases/history',{cookie:admin})).data.releases.every(r=>r.status==='withdrawn'));
  assert.equal(sandbox.db.prepare('SELECT COUNT(*) n FROM update_apk_audit').get().n,4);
  console.log('PASS real signed verification APK inspection, package/origin/signer policy, publication, role isolation, download byte equality, duplicate, tamper, withdrawal; HTTP requests='+count);
} finally {await new Promise(r=>server.close(r));sandbox.close();}
