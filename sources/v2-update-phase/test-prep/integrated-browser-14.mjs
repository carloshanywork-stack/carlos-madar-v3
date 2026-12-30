import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { createSandbox, loadApp } from './integrated-bootstrap-14.mjs';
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
  await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==="إضافة عميل").click()');
  await until('!!'+query('dialog[open] form'));
  await fill('dialog[open] input','Synthetic browser 14');
  await click('dialog[open] button[type=submit]');
  await until('document.body.innerText.includes("Synthetic browser 14")');
  await call('Page.reload');await until('document.body.innerText.includes("Synthetic browser 14")');
  const seeded=await evaluate(`(async()=>{
    const write=async(path,body)=>{const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',
      'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(body)});if(!r.ok) throw Error(path+' '+r.status);return r.json();};
    const d=await (await fetch('/api/clients')).json();
    const client=(Array.isArray(d)?d:Object.values(d).flat()).find(x=>x.name==='Synthetic browser 14');
    const material=await write('/api/warehouse/materials',{code:'B14',name:'Synthetic sheet',family:'acrylic',type:'sheet',
      unit:'sheet',minStock:0,initialStock:10,unitCostCents:100000,dimensions:{widthMm:2000,heightMm:1000,thicknessMm:3}});
    const employee=await write('/api/employees',{name:'Synthetic browser worker',department:'Workshop'});
    return {client:client.id,material:material.id,employee:employee.id};
  })()`);
  await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).find(b=>b.textContent.includes("المبيعات")).click()');
  await until('document.body.innerText.includes("إنشاء عرض متعدد المنتجات")');
  await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==="إنشاء عرض متعدد المنتجات").click()');
  await until('!!'+query('dialog[open] textarea'));
  await fill('dialog[open] input[type=number]',String(seeded.client));
  await fill('dialog[open] input:not([type=number])','Synthetic browser quote');
  const unified={products:[{description:'Panel',quantity:2,materials:[{materialId:seeded.material,partWidthMm:500,partLengthMm:500}]},
    {description:'Letters',quantity:1,materials:[{materialId:seeded.material,units:1}]}]};
  await fill('dialog[open] textarea',JSON.stringify(unified));
  await click('dialog[open] button[type=submit]');
  await until('document.body.innerText.includes("Synthetic browser quote")');
  await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Synthetic browser quote")).click()');
  await evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==="اعتماد العرض").click()');
  await until('!!'+query('dialog[open] textarea'));
  await fill('dialog[open] textarea',JSON.stringify([seeded.employee]));
  await click('dialog[open] button[type=submit]');
  await until('!'+query('dialog[open]'));
  await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).find(b=>b.textContent.includes("إجراءات التكامل")).click()');
  await until('document.body.innerText.includes("استلام مرتجع منتج")');
  await evaluate('Array.from(document.querySelectorAll("summary")).find(b=>b.textContent==="استلام مرتجع منتج").click()');
  await until('!!'+query('details[open] input[type=checkbox]'));
  networkErrors.length=0;
  const labels=await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).map(b=>b.textContent.trim())');
  let tabs=0,analysisChecked=false;
  for(const label of labels) {
    await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).find(b=>b.textContent.trim()==='+JSON.stringify(label)+').click()');
    await new Promise(r=>setTimeout(r,500));
    const names=await evaluate('Array.from(document.querySelectorAll("#hub-tabs button")).map(b=>b.textContent.trim())');
    for(const name of names) {
      tabs++;
      await evaluate('Array.from(document.querySelectorAll("#hub-tabs button")).find(b=>b.textContent.trim()==='+JSON.stringify(name)+').click()');
      await new Promise(r=>setTimeout(r,400));
      if(name.includes('دورات الصيانة')) {
        await until('!!'+query('#analysis-load'));
        await click('#analysis-load');
        await until('document.querySelector("#analysis-status")?.textContent.includes("تم تحميل التحليل")');
        analysisChecked=true;
      }
    }
  }
  if(labels.length<5 || tabs<15 || !analysisChecked) throw Error('Navigation coverage unexpectedly small.');
  if(networkErrors.length) throw Error('Navigation HTTP failures: '+[...new Set(networkErrors)].join(', '));
  const status=await evaluate(`fetch('/api/v3/admin/accounts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    login:'browser-workshop',fullName:'Synthetic workshop',role:'workshop',regions:[],password:${JSON.stringify(password)},passwordConfirmation:${JSON.stringify(password)}})}).then(r=>r.status)`);
  if(status!==201) throw Error('Workshop creation failed '+status);
  await click('#logout-button');await until('!!'+query('#login-form'));
  await fill('#login','browser-workshop');await fill('#password',password);await click('#login-form button[type=submit]');
  await until('document.body.innerText.includes("الورشة والإنتاج")');
  const workshopNav=await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).map(b=>b.textContent.trim())');
  if(workshopNav.some(x=>x.includes('المالية')||x.includes('الموظفون'))) throw Error('Workshop navigation scope failed.');
  await evaluate('Array.from(document.querySelectorAll("#directory-nav button")).find(b=>b.textContent.includes("الورشة والإنتاج")).click()');
  await until('document.body.innerText.includes("إعداد الإنتاج")');
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  if(exceptions.length) throw Error('Browser exceptions: '+exceptions.join(','));
  console.log('PASS Chrome actual shell, client write and reload, multi-product quote creation and approval, maintenance analysis, navigation hubs='+labels.length+', tabs='+tabs+', workshop scope and mobile viewport; local origin bridge');
} finally {
  try {await call('Browser.close',{},null);} catch {}
  if(chrome.exitCode===null && chrome.signalCode===null) chrome.kill();
  await chromeClosed;
  await new Promise(resolve=>server.close(resolve));
  await rm(profile,{recursive:true,force:true,maxRetries:5});
  sandbox.close();
}
