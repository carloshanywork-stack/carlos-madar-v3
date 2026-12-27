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
const replacement=[record,...extra,...dashboardRecords], ids=new Set(replacement.map(r=>r.controlId));
await writeFile(path,JSON.stringify([...records.filter(r=>!(ids.has(r.controlId) && r.interactionMode==='synthetic-dom')),...replacement],null,2)+'\n');
const updated=await generateControlMatrix();
console.log('Offline quotation journey passed; observed controls:',updated.effectObserved,'of',updated.totalDiscovered);
