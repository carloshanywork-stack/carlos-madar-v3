import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const url=new URL(process.argv[2]);
if (url.hostname!=='127.0.0.1' || url.protocol!=='http:') throw Error('Loopback test URL required');
const evidence=fileURLToPath(new URL('../../update-phase-evidence/',import.meta.url));
const profile=await mkdtemp(join(evidence,'chrome-test-'));
const chrome=spawn('/usr/bin/google-chrome',['--headless','--no-sandbox','--disable-gpu',
  '--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run',
  '--no-default-browser-check','--remote-debugging-pipe','--user-data-dir='+profile],
  {stdio:['ignore','ignore','pipe','pipe','pipe']});
let seq=0, buffer='', session, errors=[];
const pending=new Map();
let chromeLog='';
chrome.stderr.on('data',chunk=>{chromeLog=(chromeLog+chunk.toString()).slice(-4000);});
function pipeFailed(error) {
  for (const item of pending.values()) {clearTimeout(item.timer);item.reject(error);}
  pending.clear();
}
chrome.stdio[3].on('error',pipeFailed);
chrome.stdio[4].on('error',pipeFailed);
chrome.on('error',pipeFailed);
chrome.on('exit',(code,signal)=>pipeFailed(Error('Chrome exited: '+code+' '+signal)));
chrome.stdio[4].on('data',chunk=>{
  buffer+=chunk.toString();
  let n;
  while ((n=buffer.indexOf('\0'))>=0) {
    const raw=buffer.slice(0,n);buffer=buffer.slice(n+1);
    if (!raw) continue;
    const msg=JSON.parse(raw);
    if (msg.id && pending.has(msg.id)) {
      const {resolve,reject,timer}=pending.get(msg.id);clearTimeout(timer);pending.delete(msg.id);
      if (msg.error) reject(Error(msg.error.message)); else resolve(msg.result);
    } else if (msg.method==='Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
  }
});
function call(method,params={},target=session) {
  if (chrome.exitCode!==null || chrome.signalCode!==null) return Promise.reject(Error('Chrome is closed'));
  const id=++seq;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},10000);
    pending.set(id,{resolve,reject,timer});
    chrome.stdio[3].write(JSON.stringify({id,method,params,...(target?{sessionId:target}:{})})+'\0');
  });
}
async function evaluate(expression) {
  const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expression) {
  for (let i=0;i<100;i++) {
    if (await evaluate(expression)) return;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('Timed out: '+expression);
}
const q=selector=>'document.querySelector('+JSON.stringify(selector)+')';
const click=async selector=>{await waitFor('!!'+q(selector));await evaluate(q(selector)+'.click()');};
const textClick=async text=>{
  const expr='Array.from(document.querySelectorAll("button")).find(b=>!b.disabled && b.textContent.trim()==='+JSON.stringify(text)+')';
  await waitFor('!!('+expr+')');await evaluate('('+expr+').click()');
};
const set=async (selector,value)=>evaluate('(()=>{const e='+q(selector)+';e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("change",{bubbles:true}));})()');
const steps=[];
try {
  const target=await call('Target.createTarget',{url:'about:blank'},null);
  session=(await call('Target.attachToTarget',{targetId:target.targetId,flatten:true},null)).sessionId;
  await call('Runtime.enable');await call('Page.enable');
  await call('Page.navigate',{url:url.origin+'/?section=cycles'});
  await waitFor('!!'+q('#login-form'));
  await set('#login','rep1');await set('#password','synthetic-rep1');
  await click('#login-form button[type="submit"]');
  await waitFor('document.querySelector("#login-error").textContent.includes("المندوب")');
  steps.push('Web login rejects representative');
  await set('#login','admin');await set('#password','synthetic-admin');
  await click('#login-form button[type="submit"]');
  await waitFor('!!'+q('#sidebar')+' && !!'+q('#cycle-create'));
  await textClick('الصيانة الميدانية');
  await waitFor('!!'+q('#hub-tabs [role="tab"]'));
  await textClick('دورات الصيانة');
  await waitFor('!!'+q('#cycle-create'));
  steps.push('Admin signs in and navigates maintenance through real V3 shell');
  await set('#cycle-month','2026-12');await click('#cycle-create');
  await waitFor('!!'+q('[data-cycle-form]'));
  await set('[data-field="area"]',await evaluate('Array.from(document.querySelector(\'[data-field="area"]\').options).find(o=>o.textContent==="East").value'));
  await set('[data-field="branch"]',await evaluate('Array.from(document.querySelector(\'[data-field="branch"]\').options).find(o=>o.textContent==="East branch").value'));
  await set('[data-field="site"]',await evaluate('Array.from(document.querySelector(\'[data-field="site"]\').options).find(o=>o.textContent==="East site").value'));
  await set('[data-field="rep"]','20');
  await evaluate('(()=>{const e=document.querySelector(\'[data-field="machines"]\');Array.from(e.options).find(o=>o.textContent==="M1").selected=true;})()');
  await click('[data-field="publish"]');await waitFor('!!'+q('[data-cycle-progress]'));
  steps.push('Create cycle and assign selected machine to representative');
  await call('Page.reload');
  await waitFor('!!'+q('#sidebar')+' && !!'+q('[data-cycle-progress]'));
  steps.push('Reload authenticated shell and read saved order');
  const route=await evaluate(`(async()=>{
    const login=async(login,password)=>{
      const r=await fetch('/api/v3/auth/sessions',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({login,password,appCode:'rep-android',platform:'android'})});
      return (await r.json()).accessToken;
    };
    const read=async(path,token,body)=>{
      const r=await fetch(path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        ...(body?{body:JSON.stringify(body)}:{})});
      return {status:r.status,body:await r.json()};
    };
    const rep=await login('rep1','synthetic-rep1'), other=await login('rep2','synthetic-rep2');
    window.__testRep={rep,other,read};
    const a=await read('/api/rep/today-route',rep), b=await read('/api/rep/today-route',other);
    const denied=await read('/api/v3/admin/maintenance/cycles',rep);
    const adminDenied=await read('/api/rep/today-route',localStorage.getItem('madar-v3-web-token'));
    return {assigned:a.body.regions.flatMap(r=>r.machines).map(m=>m.cardId),
      other:b.body.regions.flatMap(r=>r.machines).length,denied:denied.status,adminDenied:adminDenied.status};
  })()`);
  assert.equal(route.assigned.length,1);assert.equal(route.other,0);
  assert.equal(route.denied,403);assert.equal(route.adminDenied,403);
  steps.push('Assigned representative sees only own route; wrong roles denied');
  const submit=async()=>evaluate(`(async()=>{
    const {rep,read}=window.__testRep;
    const route=await read('/api/rep/today-route',rep);
    const card=route.body.regions[0].machines[0].cardId;
    const result=await read('/__test/rep/submit',rep,{cardId:card,visitUuid:crypto.randomUUID()});
    return result.status;
  })()`);
  assert.equal(await submit(),200);
  await click('[data-cycle-progress]');await waitFor('!!'+q('dialog[open] figure img[src]'));
  await evaluate('(()=>{const a=document.querySelector("dialog[open] article");const inputs=a.querySelectorAll("input");inputs[inputs.length-1].value="Synthetic reshoot";const b=Array.from(a.querySelectorAll("button")).filter(x=>x.textContent==="طلب إعادة التصوير");b[b.length-1].click();})()');
  await waitFor('document.querySelector("dialog[open]")?.textContent.includes("إعادة تصوير") && !document.querySelector("dialog[open] [data-review-action]")');
  await click('dialog[open] > button:last-child');
  assert.equal(await submit(),200);
  steps.push('Request reshoot and retain previous visit');
  await click('[data-cycle-progress]');await waitFor('document.querySelectorAll("dialog[open] article").length===2');
  const latest='Array.from(document.querySelectorAll("dialog[open] article")).find(a=>a.textContent.includes("زيارة 2"))';
  const pending='Array.from(('+latest+').querySelectorAll("figure")).find(f=>f.querySelector("figcaption")?.textContent.includes("بانتظار المراجعة"))?.querySelector("[data-review-action]:not(:disabled)")';
  await waitFor('!!('+pending+')');await evaluate('('+pending+').click()');
  await waitFor('!!('+pending+') && ('+latest+').querySelector("figcaption").textContent.includes("معتمد")');
  await evaluate('('+pending+').click()');
  await waitFor('Array.from(('+latest+').querySelectorAll("figcaption")).every(e=>e.textContent.includes("معتمد"))');
  await evaluate('Array.from(('+latest+').querySelectorAll("button")).find(b=>b.textContent==="اعتماد الزيارة" && !b.disabled).click()');
  await waitFor('('+latest+').textContent.includes("زيارة 2 · معتمد")');
  steps.push('Approve each photo and the second visit through V3 shell');
  const evidenceData=await evaluate(`fetch('/__test/evidence',{headers:{Authorization:'Bearer '+localStorage.getItem('madar-v3-web-token')}}).then(r=>r.json())`);
  assert.deepEqual(evidenceData.counts,{orders:1,visits:2,photos:4,decisions:2});
  assert.ok(evidenceData.events.some(e=>e.status===403 && e.role==='rep'));
  const shot=await call('Page.captureScreenshot',{format:'png'});
  await writeFile(join(evidence,'maintenance-07-shell.png'),Buffer.from(shot.data,'base64'));
  assert.deepEqual(errors,[]);
  process.stdout.write(JSON.stringify({result:'PASS',steps,counts:evidenceData.counts,events:evidenceData.events,uncaughtExceptions:errors},null,2)+'\n');
} catch(error) {
  console.error('Chrome diagnostics:',chromeLog);
  console.error('Browser state:',await evaluate('document.body.innerText.slice(-3500)').catch(()=>''));
  throw error;
} finally {
  try {await call('Browser.close',{},null);} catch {}
  if (chrome.exitCode===null && chrome.signalCode===null) {
    await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);
    if (chrome.exitCode===null && chrome.signalCode===null) {chrome.kill();await new Promise(resolve=>chrome.once('exit',resolve));}
  }
  await rm(profile,{recursive:true,force:true,maxRetries:15,retryDelay:200});
}
