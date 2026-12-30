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
  await call('Runtime.enable');await call('Page.enable');await call('Page.navigate',{url:url.href});
  await waitFor('!!'+q('#cycle-create'));
  await set('#cycle-month','2026-12');await click('#cycle-create');
  await waitFor('!!'+q('[data-cycle-form]'));steps.push('Create cycle through V3 console');
  const area=await evaluate(q('[data-field="area"]')+'.options.length');
  assert.ok(area>=1);
  const east=await evaluate('Array.from('+q('[data-field="area"]')+'.options).find(o=>o.textContent==="East").value');
  await set('[data-field="area"]',east);
  await set('[data-field="rep"]','20');
  await evaluate('(()=>{const e='+q('[data-field="machines"]')+';Array.from(e.options).find(o=>o.textContent==="M1").selected=true;})()');
  await click('[data-field="publish"]');await waitFor('!!'+q('[data-cycle-progress]'));
  steps.push('Publish selected machine and representative');
  await click('[data-cycle-edit]');await waitFor('!!'+q('dialog[open] form'));
  await set('dialog[open] textarea','Browser synthetic edit');
  await click('dialog[open] button[type="submit"]');await waitFor('!'+q('dialog[open]'));
  steps.push('Edit and reload order');
  await click('#rep-refresh');await textClick('بدء الزيارة');
  await textClick('حفظ صورة قبل');await textClick('حفظ صورة بعد');
  await textClick('إرسال مع فقد الرد');await waitFor('document.querySelector("#rep-status").textContent.includes("Simulated")');
  await call('Page.reload');await textClick('إرسال أو إعادة المحاولة');
  await waitFor('document.querySelector("#rep-status").textContent.includes("تم إرسال")');
  steps.push('Simulate draft, lost response, reload and idempotent retry');
  await click('[data-cycle-progress]');await waitFor('!!'+q('dialog[open] figure img[src]'));
  await waitFor('document.querySelectorAll("dialog[open] figure img[src]").length===2');
  await evaluate('(()=>{const a=document.querySelector("dialog[open] article");a.querySelector("input:last-of-type") ; const inputs=a.querySelectorAll("input");inputs[inputs.length-1].value="Synthetic reshoot"; const buttons=Array.from(a.querySelectorAll("button")).filter(b=>b.textContent==="طلب إعادة التصوير");buttons[buttons.length-1].click();})()');
  await waitFor('document.querySelector("dialog[open]")?.textContent.includes("إعادة تصوير") && !document.querySelector("dialog[open] [data-review-action]")');
  await click('dialog[open] > button:last-child');
  await click('#rep-refresh');await textClick('بدء الزيارة');
  await textClick('حفظ صورة قبل');await textClick('حفظ صورة بعد');await textClick('إرسال أو إعادة المحاولة');
  await waitFor('document.querySelector("#rep-status").textContent.includes("تم إرسال")');
  steps.push('Request reshoot and submit a new visit without removing history');
  await click('[data-cycle-progress]');await waitFor('document.querySelectorAll("dialog[open] article").length===2');
  const latest='Array.from(document.querySelectorAll("dialog[open] article")).find(a=>a.textContent.includes("زيارة 2"))';
  const approvePending='Array.from(('+latest+').querySelectorAll("figure")).find(f=>f.querySelector("figcaption")?.textContent.includes("بانتظار المراجعة"))?.querySelector("[data-review-action]:not(:disabled)")';
  await waitFor('!!('+approvePending+')');await evaluate('('+approvePending+').click()');
  await waitFor('!!('+approvePending+') && ('+latest+').querySelector("figcaption").textContent.includes("معتمد")');
  await evaluate('('+approvePending+').click()');
  await waitFor('Array.from(('+latest+').querySelectorAll("figcaption")).every(e=>e.textContent.includes("معتمد"))');
  await evaluate('Array.from(('+latest+').querySelectorAll("button")).find(b=>b.textContent==="اعتماد الزيارة" && !b.disabled).click()');
  await waitFor('('+latest+').textContent.includes("زيارة 2 · معتمد")');
  steps.push('Read both images, approve independently and approve visit');
  const shot=await call('Page.captureScreenshot',{format:'png'});
  await writeFile(join(evidence,process.env.MADAR_BROWSER_EVIDENCE_NAME || 'maintenance-05-browser.png'),Buffer.from(shot.data,'base64'));
  assert.deepEqual(errors,[]);
  process.stdout.write(JSON.stringify({result:'PASS',steps,uncaughtExceptions:errors},null,2)+'\n');
} catch(error) {
  console.error('Chrome diagnostics:',chromeLog);
  console.error('Browser state:',await evaluate('document.body.innerText.slice(-4000)').catch(()=>''), 'Steps:',steps);
  throw error;
} finally {
  try {await call('Browser.close',{},null);} catch {}
  if (chrome.exitCode===null && chrome.signalCode===null) {
    await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);
    if (chrome.exitCode===null && chrome.signalCode===null) {chrome.kill();await new Promise(resolve=>chrome.once('exit',resolve));}
  }
  await rm(profile,{recursive:true,force:true,maxRetries:15,retryDelay:200});
}
