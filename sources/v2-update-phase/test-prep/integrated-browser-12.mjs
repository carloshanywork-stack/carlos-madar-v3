import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { createSandbox, loadApp } from './integrated-bootstrap-12.mjs';
import { issueOwnerActivation } from '../server/update-runtime/auth.mjs';

const sandbox=createSandbox(), origin='https://update.example.invalid';
const app=await loadApp(sandbox.db,{origin,nativeSigningKey:randomBytes(48).toString('hex')});
const wrapper=express();
let local;
wrapper.use((req,res,next)=>{
  if (req.headers.origin===local) req.headers.origin=origin;
  next();
});
wrapper.use('/assets',express.static(fileURLToPath(new URL('../web-v3/assets/',import.meta.url)),{fallthrough:false}));
wrapper.get(['/', '/clients', '/areas', '/sites', '/machines', '/overview'],(_req,res)=>res.sendFile(fileURLToPath(new URL('../web-v3/index.html',import.meta.url))));
wrapper.use(app);
const server=wrapper.listen(0,'127.0.0.1');
await new Promise(resolve=>server.once('listening',resolve));
local='http://127.0.0.1:'+server.address().port;
const password='Synthetic-browser-password-123!';
const setup=await fetch(local+'/api/v3/setup/admin',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
  body:JSON.stringify({login:'browser-test',password,passwordConfirmation:password,activationToken:issueOwnerActivation(sandbox.db)})});
if (!setup.ok) throw new Error('Synthetic setup failed.');
const profile=await mkdtemp(join(sandbox.root,'chrome-'));
const chrome=spawn('/usr/bin/google-chrome',['--headless','--disable-gpu','--disable-background-networking',
  '--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
  '--remote-debugging-pipe','--user-data-dir='+profile],{stdio:['ignore','ignore','pipe','pipe','pipe']});
const chromeClosed=new Promise(resolve=>chrome.once('close',resolve));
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
  await call('Runtime.enable');await call('Page.enable');await call('Network.enable');
  await call('Page.navigate',{url:local+'/?section=clients'});
  await until('!!'+query('#login-form'));
  await fill('#login','browser-test');await fill('#password',password);await click('#login-form button[type=submit]');
  await until('!!'+query('.content .table-card'));
  await until('Array.from(document.querySelectorAll("#directory-nav button")).some(b=>b.textContent.includes("العملاء والمواقع"))');
  await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).find(b=>b.textContent.includes("العملاء والمواقع")).click()');
  await until('document.body.innerText.includes("إضافة عميل")');
  const button='Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==="إضافة عميل")';
  await evaluate('('+button+').click()');
  await until('!!'+query('dialog[open] form'));
  await fill('dialog[open] input','Synthetic browser client');
  await click('dialog[open] button[type=submit]');
  await until('document.body.innerText.includes("Synthetic browser client")');
  await call('Page.reload');await until('document.body.innerText.includes("Synthetic browser client")');
  networkErrors.length=0;
  const navLabels=await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).map(b=>b.textContent.trim())');
  let tabCount=0;
  for (const label of navLabels) {
    await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).find(b=>b.textContent.trim()==='+JSON.stringify(label)+').click()');
    await new Promise(resolve=>setTimeout(resolve,500));
    const tabs=await evaluate('Array.from(document.querySelectorAll("#hub-tabs button")).map(b=>b.textContent.trim())');
    for (const tab of tabs) {
      tabCount++;
      await evaluate('Array.from(document.querySelectorAll("#hub-tabs button")).find(b=>b.textContent.trim()==='+JSON.stringify(tab)+').click()');
      await new Promise(resolve=>setTimeout(resolve,350));
    }
  }
  if (navLabels.length<5 || tabCount<15) throw Error('Navigation coverage unexpectedly small.');
  if (networkErrors.length) throw Error('Navigation HTTP failures: '+[...new Set(networkErrors)].join(', '));
  const created=await evaluate(`fetch('/api/v3/admin/accounts',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({login:'browser-sales',fullName:'Synthetic sales',role:'sales',regions:[],
      password:${JSON.stringify(password)},passwordConfirmation:${JSON.stringify(password)}})}).then(r=>r.status)`);
  if (created!==201) throw Error('Synthetic sales account creation failed.');
  await click('#logout-button');await until('!!'+query('#login-form'));
  await fill('#login','browser-sales');await fill('#password',password);await click('#login-form button[type=submit]');
  await until('document.body.innerText.includes("العملاء والمواقع")');
  const salesNav=await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).map(b=>b.textContent.trim())');
  if (salesNav.length!==2 || salesNav.some(label=>label.includes('الإدارة والنظام'))) throw Error('Sales navigation scope failed.');
  await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).find(b=>b.textContent.includes("المبيعات")).click()');
  await until('document.body.innerText.includes("إنشاء عرض")');
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await evaluate('document.querySelector("#theme-toggle").click()');
  await until('document.documentElement.dataset.theme==="dark"');
  if (exceptions.length) throw Error('Browser exceptions: '+exceptions.join(','));
  console.log('PASS Chrome real shell, login, client creation, reload, mobile viewport and dark theme; navigation hubs='+navLabels.length+', tabs='+tabCount+'; local test origin bridge only');
} finally {
  try {await call('Browser.close',{},null);} catch {}
  if (chrome.exitCode===null && chrome.signalCode===null) chrome.kill();
  await chromeClosed;
  await new Promise(resolve=>server.close(resolve));
  await rm(profile,{recursive:true,force:true,maxRetries:5});
  sandbox.close();
}
