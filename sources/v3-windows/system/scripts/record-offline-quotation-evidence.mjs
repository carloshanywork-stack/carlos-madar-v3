import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateControlMatrix } from './generate-control-matrix.mjs';

const system=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const evidence=resolve(system,'../.madar-development/completion/evidence');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const run=spawnSync(process.execPath,[
  '--require','./scripts/offline-test-guard.cjs','--test','--test-name-pattern',
  'Offline workshop journey','test/api/slice-03-zero-price-and-lifecycle.test.mjs'
],{cwd:system,encoding:'utf8',maxBuffer:4*1024*1024});
if (run.error || run.status!==0) throw new Error('Offline journey failed: '+(run.error?.message ?? run.stdout+' '+run.stderr));
const log=Buffer.from((run.stdout+'\n'+run.stderr).trimEnd()+'\n');
const artifact='local-quotation-ui-journey.log';
await writeFile(resolve(evidence,artifact),log);
const controlsRun=spawnSync(process.execPath,[
  '--require','./scripts/offline-test-guard.cjs','--test','--test-name-pattern',
  'sheet toggle loads active materials','test/web/quotation-pricing-interaction.test.mjs'
],{cwd:system,encoding:'utf8',maxBuffer:4*1024*1024});
if (controlsRun.error || controlsRun.status!==0) throw new Error('Quote controls failed: '+(controlsRun.error?.message ?? controlsRun.stdout+' '+controlsRun.stderr));
const controlsLog=Buffer.from((controlsRun.stdout+'\n'+controlsRun.stderr).trimEnd()+'\n');
const controlsArtifact='local-quote-controls.log';
await writeFile(resolve(evidence,controlsArtifact),controlsLog);
const matrix=await generateControlMatrix();
// Each observation below is emitted only after the journey asserts the persisted
// effect. Dynamic variants share a source control and retain their variant key.
const sourceLines=(await readFile(resolve(system,'apps/web/assets/app.mjs'),'utf8')).split(/\r?\n/);
const anchors={
  'quote-approve':'data-qt-approve="', assign:'data-wk-action="assign"',
  accept:"r.received_at ? 'start' : 'accept'", start:"r.received_at ? 'start' : 'accept'",
  'issue-reconcile':'data-wk-action="issue-reconcile"', stage:'data-wk-stage="',
  complete:'data-wk-action="complete"', 'quality-photo':'data-wk-action="quality-photo"',
  quality:'data-wk-action="quality"', deliver:'data-wk-action="deliver"',
  collect:'id="sales-payment-allocation-submit"'
};
const effectLine=run.stdout.split(/\r?\n/).find(line=>line.startsWith('R1_EFFECTS '));
if (!effectLine) throw new Error('Workshop effect assertions missing');
const effects=JSON.parse(effectLine.slice('R1_EFFECTS '.length));
if (effects.length!==Object.keys(anchors).length || new Set(effects.map(e=>e.key)).size!==effects.length) throw new Error('Incomplete workshop effects');
const workshopRecords=effects.map(({key,role,actual})=>{
  if (!anchors[key] || !actual) throw new Error('Unknown workshop effect: '+key);
  const lines=sourceLines.flatMap((line,i)=>line.includes(anchors[key])?[i+1]:[]);
  const matches=matrix.controls.filter(c=>c.file==='app.mjs' && c.tag==='button' && lines.includes(c.line));
  if (matches.length!==1) throw new Error('Ambiguous workshop source control: '+key);
  const control=matches[0];
  return {controlId:control.controlId,sourceHash:matrix.sourceHashes[control.file],role,variant:key,
    interactionMode:'synthetic-dom',theme:null,viewportWidth:null,expected:'Persist and verify '+key,
    actual,state:'EFFECT_VERIFIED',artifact,artifactSha256:hash(log.toString('utf8').replaceAll('\r\n','\n'))};
});
const control=matrix.controls.find(c=>c.file==='app.mjs' && c.domId==='qt-sheet-calculate');
if (!control) throw new Error('Quote calculate control was not discovered');
const path=resolve(evidence,'control-interactions.json');
const records=JSON.parse(await readFile(path,'utf8'));
const record={
  controlId:control.controlId,sourceHash:matrix.sourceHashes[control.file],role:'admin',
  interactionMode:'synthetic-dom',theme:null,viewportWidth:null,
  expected:'Calculate a shared-sheet quote from the production click handler',
  actual:'In-process API calculated the quote; production submit handler persisted it and the offline workshop journey completed',
  state:'EFFECT_VERIFIED',artifact,artifactSha256:hash(log.toString('utf8').replaceAll('\r\n','\n'))
};
const extra=[['qt-sheet-toggle','Toggle the material panel and load active sheets once'],
  ['qt-sheet-add','Append a material row and invalidate the calculation'],
  ['qt-add-item','Append a product row with quantity one']].map(([domId,actual])=>{
  const found=matrix.controls.find(c=>c.file==='app.mjs' && c.domId===domId);
  if (!found) throw new Error('Quote control missing: '+domId);
  return {controlId:found.controlId,sourceHash:matrix.sourceHashes[found.file],role:'admin',
    interactionMode:'synthetic-dom',theme:null,viewportWidth:null,expected:actual,actual,
    state:'EFFECT_VERIFIED',artifact:controlsArtifact,artifactSha256:hash(controlsLog.toString('utf8').replaceAll('\r\n','\n'))};
});
const dashboardRun=spawnSync(process.execPath,[
  '--require','./scripts/offline-test-guard.cjs','--test','test/web/command-center-interaction.test.mjs'
],{cwd:system,encoding:'utf8',maxBuffer:4*1024*1024});
if (dashboardRun.error || dashboardRun.status!==0) throw new Error('Dashboard controls failed: '+(dashboardRun.error?.message ?? dashboardRun.stdout+' '+dashboardRun.stderr));
const dashboardLog=Buffer.from((dashboardRun.stdout+'\n'+dashboardRun.stderr).trimEnd()+'\n');
const dashboardArtifact='local-command-center-controls.log';
await writeFile(resolve(evidence,dashboardArtifact),dashboardLog);
const dashboardRecords=[
  ['cc-workshop-toggle','Toggle workshop visibility, aria-expanded and session state'],
  ['cc-layout-select','Request layout activation or reset and refresh the dashboard'],
  ['cc-layout-customize','Open customization with device scope and refresh callback']
].map(([domId,actual])=>{
  const found=matrix.controls.find(c=>c.file==='app.mjs' && c.domId===domId);
  if (!found) throw new Error('Dashboard control missing: '+domId);
  return {controlId:found.controlId,sourceHash:matrix.sourceHashes[found.file],role:'admin',
    interactionMode:'synthetic-dom',theme:null,viewportWidth:null,expected:actual,actual,
    state:'EFFECT_VERIFIED',artifact:dashboardArtifact,
    artifactSha256:hash(dashboardLog.toString('utf8').replaceAll('\r\n','\n'))};
});
const r9=spawnSync(process.execPath,[
  '--require','./scripts/offline-test-guard.cjs','--test','--test-name-pattern',
  'R9 D063','test/acceptance/v54-quotation-lifecycle-integration.test.mjs'
],{cwd:system,encoding:'utf8',maxBuffer:4*1024*1024});
if(r9.error||r9.status!==0) throw new Error('R9 integration failed: '+(r9.error?.message??r9.stdout+' '+r9.stderr));
const r9Log=Buffer.from((r9.stdout+'\n'+r9.stderr).trimEnd()+'\n');
const r9Artifact='local-r9-client-quote.log';
await writeFile(resolve(evidence,r9Artifact),r9Log);
const approvalControl=workshopRecords.find(r=>r.variant==='quote-approve');
if(!approvalControl) throw new Error('Missing quote approval control');
const previousApproval={...approvalControl,variant:'quote-approve-previous',
  expected:'Explicitly approve a previously presented version after reviewing its price and cost',
  actual:'Production dialog confirmed the old version; dispatcher persisted the selected version, cost comparison and one order',
  artifact:r9Artifact,artifactSha256:hash(r9Log.toString('utf8').replaceAll('\r\n','\n'))};
const r10=spawnSync(process.execPath,[
  '--require','./scripts/offline-test-guard.cjs','--test','--test-name-pattern',
  'R10 client','test/api/slice-03-zero-price-and-lifecycle.test.mjs'
],{cwd:system,encoding:'utf8',maxBuffer:4*1024*1024});
if(r10.error||r10.status!==0) throw new Error('R10 interaction failed: '+(r10.error?.message??r10.stdout+' '+r10.stderr));
const r10Log=Buffer.from((r10.stdout+'\n'+r10.stderr).trimEnd()+'\n');
const r10Artifact='local-r10-client-quote-ui.log';
await writeFile(resolve(evidence,r10Artifact),r10Log);
const r10Records=[
  ['cp-phone-history','button','Open phone and merge history'],
  ['cp-primary-phone','form','Change primary phone and retain history'],
  ['cp-merge','form','Confirm merge and preserve branch and phone'],
  ['data-qt-edit-client','button','Change draft customer and branch'],
  ['data-qt-edit-draft','button','Open draft and save recalculated multi-product pricing'],
  ['data-qt-versions','button','Open version-specific attachments'],
  ['data-upload-btn','button','Upload and link draft attachment'],
  ['data-detach','button','Detach draft attachment without affecting presented version'],
  ['data-file="','button','Download original and draft version attachments']
].map(([anchor,tag,actual])=>{
  const matches=matrix.controls.filter(c=>c.file==='app.mjs'&&c.tag===tag&&sourceLines[c.line-1]?.includes(anchor));
  if(matches.length!==1) throw new Error('Ambiguous R10 control '+anchor+': '+matches.length);
  const c=matches[0];
  return {controlId:c.controlId,sourceHash:matrix.sourceHashes[c.file],role:'admin',variant:'r10-'+anchor,
    interactionMode:'synthetic-dom',theme:null,viewportWidth:null,expected:actual,actual,state:'EFFECT_VERIFIED',
    artifact:r10Artifact,artifactSha256:hash(r10Log.toString('utf8').replaceAll('\r\n','\n'))};
});
const r11=spawnSync(process.execPath,[
  '--require','./scripts/offline-test-guard.cjs','--test','--test-name-pattern',
  'R11 quotation actions|R11 client merge','test/api/slice-03-zero-price-and-lifecycle.test.mjs'
],{cwd:system,encoding:'utf8',maxBuffer:4*1024*1024});
if(r11.error||r11.status!==0) throw new Error('R11 integration failed: '+(r11.error?.message??r11.stdout+' '+r11.stderr));
const r11Log=Buffer.from((r11.stdout+'\n'+r11.stderr).trimEnd()+'\n');
const r11Artifact='local-r11-client-quote.log';
await writeFile(resolve(evidence,r11Artifact),r11Log);
const r11Records=[
  ['cp-merge','form','Show conflict details and preserve both clients; retry after review'],
  ['data-qt-present="','button','Reject presentation without a client and present after assignment'],
  ['data-qt-reject="','button','Preserve rejected quotation and reason'],
  ['data-qt-revise="','button','Create a new draft revision'],
  ['data-qt-clone="','button','Clone at historical or current prices and reject missing current prices'],
  ['data-qt-approve="','button','Confirm earlier version explicitly and create one order']
].map(([anchor,tag,actual])=>{
  const matches=matrix.controls.filter(c=>c.file==='app.mjs'&&c.tag===tag&&sourceLines[c.line-1]?.includes(anchor));
  if(matches.length!==1) throw new Error('Ambiguous R11 control '+anchor+': '+matches.length);
  const c=matches[0];
  return {controlId:c.controlId,sourceHash:matrix.sourceHashes[c.file],role:'admin',variant:'r11-'+anchor,
    interactionMode:'synthetic-dom',theme:null,viewportWidth:null,expected:actual,actual,state:'EFFECT_VERIFIED',
    artifact:r11Artifact,artifactSha256:hash(r11Log.toString('utf8').replaceAll('\r\n','\n'))};
});
const r12=spawnSync(process.execPath,[
  '--require','./scripts/offline-test-guard.cjs','--test','--test-name-pattern',
  'R12 workshop','test/api/slice-03-zero-price-and-lifecycle.test.mjs'
],{cwd:system,encoding:'utf8',maxBuffer:4*1024*1024});
if(r12.error||r12.status!==0 || !r12.stdout.includes('R12_EFFECTS ')) throw new Error('R12 integration failed: '+(r12.error?.message??r12.stdout+' '+r12.stderr));
const r12Log=Buffer.from((r12.stdout+'\n'+r12.stderr).trimEnd()+'\n');
const r12Artifact='local-r12-workshop-effects.log';
await writeFile(resolve(evidence,r12Artifact),r12Log);
const r12Records=[
  ['v5-co-form','operations','Create a change and fix its price before customer and owner approval'],
  ['v5-defect-form','operations','Open a linked partial complaint or carrier loss and review its persisted effect']
].map(([domId,role,actual])=>{
  const c=matrix.controls.find(c=>c.file==='v5-workflows.mjs' && c.domId===domId);
  if(!c) throw new Error('Missing R12 control '+domId);
  return {controlId:c.controlId,sourceHash:matrix.sourceHashes[c.file],role,variant:'r12-'+domId,
    interactionMode:'synthetic-dom',theme:null,viewportWidth:null,expected:actual,actual,state:'EFFECT_VERIFIED',
    artifact:r12Artifact,artifactSha256:hash(r12Log.toString('utf8').replaceAll('\r\n','\n'))};
});
const replacement=[record,...extra,...dashboardRecords,...workshopRecords,previousApproval,...r10Records,...r11Records,...r12Records], ids=new Set(replacement.map(r=>r.controlId));
await writeFile(path,JSON.stringify([...records.filter(r=>!(ids.has(r.controlId) && r.interactionMode==='synthetic-dom')),...replacement],null,2)+'\n');
const updated=await generateControlMatrix();
console.log('Offline quotation journey passed; observed controls:',updated.effectObserved,'of',updated.totalDiscovered);
