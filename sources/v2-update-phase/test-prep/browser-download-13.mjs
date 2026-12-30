import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { mkdirSync, copyFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import { sandbox13, app13 } from './bootstrap-13.mjs';
import { inspectApk, UPDATE_PACKAGES } from '../server/update-runtime/app-releases.mjs';
import { issueOwnerActivation } from '../server/update-runtime/auth.mjs';

const [repFile,adminFile]=process.argv.slice(2);
if (!repFile || !adminFile) throw Error('Verification APKs required.');
const tools={aapt:'/home/carlos/android-sdk/build-tools/36.0.0/aapt',apksigner:'/home/carlos/android-sdk/build-tools/36.0.0/apksigner'};
const packages={rep:UPDATE_PACKAGES.rep+'.verification',admin:UPDATE_PACKAGES.admin+'.verification'};
const origin='https://update-verification.example.org';
const repInfo=await inspectApk(repFile,tools),adminInfo=await inspectApk(adminFile,tools);
const policy={rep:{signer:repInfo.signer,origin},admin:{signer:adminInfo.signer,origin}};
const sandbox=sandbox13(),root=join(sandbox.dataDirectory,'app-releases');
for (const path of [root,join(root,'incoming'),join(root,'artifacts')]) mkdirSync(path,{mode:0o700});
copyFileSync(repFile,join(root,'incoming','rep.apk'));copyFileSync(adminFile,join(root,'incoming','admin.apk'));
const app=await app13(sandbox.db,{origin,nativeSigningKey:randomBytes(48),releaseConfig:{root,policy,packages,tools}});
const wrapper=express();let local;
wrapper.use((req,res,next)=>{if(req.headers.origin===local)req.headers.origin=origin;next();});
wrapper.use('/assets',express.static(fileURLToPath(new URL('../web-v3/assets/',import.meta.url)),{fallthrough:false}));
wrapper.use((req,res,next)=>req.method!=='GET' || req.path.startsWith('/api/')?next():res.sendFile(fileURLToPath(new URL('../web-v3/index.html',import.meta.url))));
wrapper.use(app);
const server=wrapper.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
local='http://127.0.0.1:'+server.address().port;
const password='Synthetic-browser-password-123!';
async function post(path,body,cookie) {
  return fetch(local+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
}
let response=await post('/api/v3/setup/admin',{login:'browser-admin',password,passwordConfirmation:password,activationToken:issueOwnerActivation(sandbox.db)});
assert.equal(response.status,200);
response=await post('/api/v3/auth/sessions',{login:'browser-admin',password});
const cookie=response.headers.get('set-cookie').split(';')[0];
response=await post('/api/v3/admin/accounts',{login:'browser-rep',fullName:'Synthetic rep',role:'rep',regions:['East'],password,passwordConfirmation:password},cookie);
assert.equal(response.status,201);
const profile=await mkdtemp(join(sandbox.root,'chrome-')), downloads=join(sandbox.root,'downloads');
mkdirSync(downloads,{mode:0o700});
const chrome=spawn('/usr/bin/google-chrome',['--headless','--disable-gpu','--disable-background-networking',
  '--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
  '--remote-debugging-pipe','--user-data-dir='+profile],{stdio:['ignore','ignore','pipe','pipe','pipe']});
const chromeClosed=new Promise(r=>chrome.once('close',r));
let seq=0,buffer='',session,stderr='',exceptions=[],networkErrors=[];
const pending=new Map();
chrome.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString()).slice(-2000);});
function failed(error) {for (const item of pending.values()) {clearTimeout(item.timer);item.reject(error);} pending.clear();}
chrome.stdio[3].on('error',failed);chrome.stdio[4].on('error',failed);
chrome.on('error',failed);chrome.on('exit',(code,signal)=>failed(Error('Chrome exited '+code+' '+signal+' '+stderr)));
chrome.stdio[4].on('data',chunk=>{
  buffer+=chunk.toString();let n;
  while ((n=buffer.indexOf('\0'))>=0) {
    const raw=buffer.slice(0,n);buffer=buffer.slice(n+1);if (!raw) continue;
    const msg=JSON.parse(raw);
    if (msg.id && pending.has(msg.id)) {
      const {resolve,reject,timer}=pending.get(msg.id);clearTimeout(timer);pending.delete(msg.id);
      if (msg.error) reject(Error(msg.error.message));else resolve(msg.result);
    } else if (msg.method==='Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails.text);
    else if (msg.method==='Network.responseReceived' && msg.params.response.status>=400) {
      const url=new URL(msg.params.response.url);
      if (url.origin===local) networkErrors.push(url.pathname+' '+msg.params.response.status);
    }
  }
});
function call(method,params={},target=session) {
  const id=++seq;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method+' '+stderr));},15000);
    pending.set(id,{resolve,reject,timer});
    chrome.stdio[3].write(JSON.stringify({id,method,params,...(target?{sessionId:target}:{})})+'\0');
  });
}
async function evaluate(expression) {
  const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
  return r.result.value;
}
async function until(expression) {
  for (let i=0;i<150;i++) {
    if (await evaluate(expression)) return;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('Browser condition failed: '+expression+'; '+await evaluate('document.body.innerText.slice(0,600)'));
}
const query=s=>'document.querySelector('+JSON.stringify(s)+')';
async function click(s) {await until('!!'+query(s));await evaluate(query(s)+'.click()');}
async function fill(s,v) {await evaluate('(()=>{const e='+query(s)+';e.value='+JSON.stringify(v)+';e.dispatchEvent(new Event("input",{bubbles:true}));})()');}

try {
  const target=await call('Target.createTarget',{url:'about:blank'},null);
  session=(await call('Target.attachToTarget',{targetId:target.targetId,flatten:true},null)).sessionId;
  await call('Runtime.enable');await call('Page.enable');
  await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads},null);
  await call('Page.navigate',{url:local+'/'});
  await until('!!'+query('#login-form'));
  await fill('#login','browser-admin');await fill('#password',password);await click('#login-form button[type=submit]');
  await until('Array.from(document.querySelectorAll("#directory-nav button")).some(b=>b.textContent.includes("تنزيل التطبيقات"))');
  await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).find(b=>b.textContent.includes("تنزيل التطبيقات")).click()');
  await until('document.body.innerText.includes("لا يوجد إصدار صالح")');
  await evaluate('window.confirm=()=>true;Array.from(document.querySelectorAll(".content button")).find(b=>b.textContent.includes("نشر الملف")).click()');
  await until('Array.from(document.querySelectorAll(".content a")).some(a=>a.href.includes("rep/download"))');
  await evaluate('Array.from(document.querySelectorAll(".content button")).filter(b=>b.textContent.includes("نشر الملف"))[1].click()');
  await until('Array.from(document.querySelectorAll(".content a")).some(a=>a.href.includes("admin/download"))');
  await click('#logout-button');await until('!!'+query('#login-form'));
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await fill('#login','browser-rep');await fill('#password',password);await click('#login-form button[type=submit]');
  await until('Array.from(document.querySelectorAll(".content a")).some(a=>a.href.includes("rep/download"))');
  assert.equal(await evaluate('document.querySelectorAll(".content a[href*=download]").length'),1);
  assert.equal(await evaluate('document.body.innerText.includes("تنزيل تطبيق الإدارة")'),false);
  await evaluate('document.querySelector(".content a[href*=download]").click()');
  const expected=createHash('sha256').update(readFileSync(repFile)).digest('hex');
  let file;
  for(let i=0;i<150;i++) {
    file=readdirSync(downloads).find(n=>n.endsWith('.apk'));
    if(file) break;
    await new Promise(r=>setTimeout(r,100));
  }
  assert.ok(file,'Chrome download missing');
  assert.equal(createHash('sha256').update(readFileSync(join(downloads,file))).digest('hex'),expected);
  if(exceptions.length) throw Error('Chrome exceptions: '+exceptions.join(','));
  console.log('PASS real Chrome admin publication, representative-only mobile viewport and authenticated APK download SHA256; local Origin bridge');
} finally {
  try {await call('Browser.close',{},null);} catch {}
  if(chrome.exitCode===null && chrome.signalCode===null) chrome.kill();
  await chromeClosed;await new Promise(r=>server.close(r));
  await rm(profile,{recursive:true,force:true,maxRetries:5});sandbox.close();
}
