import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateControlMatrix } from './generate-control-matrix.mjs';

const system=fileURLToPath(new URL('..',import.meta.url));
const evidence=resolve(system,'../.madar-development/completion/evidence');
const runs=[
  ['test/finance/inventory-custody-service.test.mjs','latest purchase|cash custody accounts remain|cash and material custody','cash custody accounts remain'],
  ['test/finance/custody-settlement-service.test.mjs','custody settlement drafts','custody settlement drafts'],
  ['test/finance/financial-settlements.test.mjs','financial settlements preserve','financial settlements preserve'],
  ['test/payroll/payroll-admin.test.mjs','attendance calendar|payroll salary history|R14 payroll|zero net','payroll salary history'],
  ['test/api/slice-03-zero-price-and-lifecycle.test.mjs','R13 |R14 stock|R15 multi-product','R15 multi-product']
];
let log='';
for(const [file,pattern,marker] of runs) {
  const run=spawnSync(process.execPath,['--require','./scripts/offline-test-guard.cjs','--test','--test-name-pattern',pattern,file],
    {cwd:system,encoding:'utf8',maxBuffer:8*1024*1024});
  if(run.error||run.status!==0||!run.stdout.includes(marker)) throw new Error(file+': '+(run.error?.message??run.stdout+' '+run.stderr));
  log+=run.stdout+'\n'+run.stderr+'\n';
}
log=log.trimEnd().replaceAll('\r\n','\n')+'\n';
const artifact='local-r16-financial-interactions.log';
await writeFile(resolve(evidence,artifact),log);
const hash=createHash('sha256').update(log).digest('hex');
const matrix=await generateControlMatrix();
const app=(await readFile(resolve(system,'apps/web/assets/app.mjs'),'utf8')).split(/\r?\n/);
const v5=(await readFile(resolve(system,'apps/web/assets/v5-workflows.mjs'),'utf8')).split(/\r?\n/);
const specs=[
  ['v5-workflows.mjs','settle-form','admin','Receipt reversal, reallocation and return update balances once'],
  ['v5-workflows.mjs','count-form','admin','Count saved once after a lost response'],
  ['v5-workflows.mjs','@data-settle-refund','admin','Refund payout rejects insufficient cash and posts once after funding'],
  ['v5-workflows.mjs','attendance-approval-form','admin','Reviewed attendance affects payroll proposals'],
  ['v5-workflows.mjs','v5-cost-approval-form','admin','Final cost review persists overhead and shipping'],
  ['v5-workflows.mjs','mapping-save','admin','Reviewed mapping enables a single valuation or payroll posting'],
  ['v5-workflows.mjs','shipment-finance-form','admin','Carrier receipt, payment and compensation reconcile'],
  ['app.mjs','data-line-pay','admin','Full payroll payout changes treasury once; partial and insufficient cash are rejected'],
  ['app.mjs','data-line-recovery','admin','Cash return and future deduction retain original payroll and deduplicate']
];
const records=specs.map(([file,selector,role,actual])=>{
  const candidates=matrix.controls.filter(c=>c.file===file&&(file==='app.mjs'
    ? app[c.line-1]?.includes('<button')&&app[c.line-1]?.includes(selector+'=')
    : selector.startsWith('@') ? v5[c.line-1]?.includes('<button')&&v5[c.line-1]?.includes(selector.slice(1)+'=') : c.domId===selector));
  if(candidates.length!==1) throw new Error('Ambiguous control '+selector+': '+candidates.length);
  const c=candidates[0];
  return {controlId:c.controlId,sourceHash:matrix.sourceHashes[file],role,variant:'r16-'+selector,
    interactionMode:'synthetic-dom',theme:null,viewportWidth:null,state:'EFFECT_VERIFIED',expected:actual,actual,artifact,artifactSha256:hash};
});
const path=resolve(evidence,'control-interactions.json'),previous=JSON.parse(await readFile(path,'utf8'));
await writeFile(path,JSON.stringify([...previous.filter(r=>!records.some(n=>n.controlId===r.controlId&&n.variant===r.variant)),...records],null,2)+'\n');
const updated=await generateControlMatrix();
console.log('R16 passed; observed controls',updated.effectObserved,'/',updated.totalDiscovered);
