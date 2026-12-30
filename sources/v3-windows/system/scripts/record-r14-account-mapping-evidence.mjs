import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile,writeFile } from 'node:fs/promises';
import { dirname,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateControlMatrix } from './generate-control-matrix.mjs';

const system=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const evidence=resolve(system,'../.madar-development/completion/evidence');
const runs=[
  ['test/api/slice-03-zero-price-and-lifecycle.test.mjs','R14 stock|R13 shipment receipt','R14_STOCK_EFFECTS'],
  ['test/payroll/payroll-admin.test.mjs','R14 payroll','R14_PAYROLL_EFFECTS'],
  ['test/web/account-mapping-review.test.mjs','R14 mapping rejection','R14 mapping rejection'],
  ['test/acceptance/v54-workshop-integration.test.mjs','Starter accounts','Starter accounts']
];
let log='';
for(const [file,pattern,marker] of runs) {
  const r=spawnSync(process.execPath,['--require','./scripts/offline-test-guard.cjs','--test','--test-name-pattern',pattern,file],
    {cwd:system,encoding:'utf8',maxBuffer:4*1024*1024});
  if(r.error||r.status!==0||!r.stdout.includes(marker))
    throw new Error('R14 verification failed '+file+': '+(r.error?.message??r.stdout+' '+r.stderr));
  log+=r.stdout+'\n'+r.stderr+'\n';
}
log=log.trimEnd().replaceAll('\r\n','\n')+'\n';
const artifact='local-r14-account-mapping.log';
await writeFile(resolve(evidence,artifact),log);
const matrix=await generateControlMatrix();
const c=matrix.controls.find(x=>x.file==='v5-workflows.mjs'&&x.domId==='mapping-save');
if(!c) throw new Error('Mapping form not discovered');
const path=resolve(evidence,'control-interactions.json'),records=JSON.parse(await readFile(path,'utf8'));
const record={controlId:c.controlId,sourceHash:matrix.sourceHashes[c.file],role:'admin',variant:'r14-account-mapping',
  interactionMode:'synthetic-dom',theme:null,viewportWidth:null,state:'EFFECT_VERIFIED',
  expected:'Review and approve a compatible active account',
  actual:'Production form filters account types, requires review and saves an audited mapping; posting retries once',
  artifact,artifactSha256:createHash('sha256').update(log).digest('hex')};
await writeFile(path,JSON.stringify([...records.filter(r=>r.controlId!==c.controlId||r.interactionMode!=='synthetic-dom'),record],null,2)+'\n');
const updated=await generateControlMatrix();
console.log('R14 evidence passed; observed controls',updated.effectObserved,'/',updated.totalDiscovered);
