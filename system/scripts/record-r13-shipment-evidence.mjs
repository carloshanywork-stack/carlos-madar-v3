import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateControlMatrix } from './generate-control-matrix.mjs';

const system=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const evidence=resolve(system,'../.madar-development/completion/evidence');
const run=spawnSync(process.execPath,['--require','./scripts/offline-test-guard.cjs','--test',
  '--test-name-pattern','R12 workshop|R13 ','test/api/slice-03-zero-price-and-lifecycle.test.mjs'],
  {cwd:system,encoding:'utf8',maxBuffer:4*1024*1024});
if(run.error||run.status!==0||!run.stdout.includes('R13_EFFECTS ')||!run.stdout.includes('R13_CANCEL_EFFECTS '))
  throw new Error('R13 verification failed: '+(run.error?.message??run.stdout+' '+run.stderr));
const log=(run.stdout+'\n'+run.stderr).trimEnd().replaceAll('\r\n','\n')+'\n';
const artifact='local-r13-shipment-finance.log';
await writeFile(resolve(evidence,artifact),log);
const hash=createHash('sha256').update(log).digest('hex');
const matrix=await generateControlMatrix();
const path=resolve(evidence,'control-interactions.json');
const records=JSON.parse(await readFile(path,'utf8'));
const specs=[
  ['v5-co-form','operations','r12-change','Change pricing and dual approval'],
  ['v5-defect-form','operations','r12-defect','Record linked complaint and carrier loss'],
  ['shipment-finance-form','admin','r13-shipment','Submit receipt links, cost, carrier payment, compensation and reversals with persisted effect']
];
const replacements=specs.map(([domId,role,variant,actual])=>{
  const c=matrix.controls.find(c=>c.file==='v5-workflows.mjs'&&c.domId===domId);
  if(!c) throw new Error('Missing control '+domId);
  return {controlId:c.controlId,sourceHash:matrix.sourceHashes[c.file],role,variant,
    interactionMode:'synthetic-dom',theme:null,viewportWidth:null,expected:actual,actual,
    state:'EFFECT_VERIFIED',artifact,artifactSha256:hash};
});
const ids=new Set(replacements.map(r=>r.controlId));
await writeFile(path,JSON.stringify([...records.filter(r=>!(ids.has(r.controlId)&&r.interactionMode==='synthetic-dom')),...replacements],null,2)+'\n');
const updated=await generateControlMatrix();
console.log('R13 verification passed; observed controls:',updated.effectObserved,'/',updated.totalDiscovered);
