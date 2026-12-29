import './offline-test-guard.cjs';
import { run } from 'node:test';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { root, selectOfflineTests } from './r21-offline-manifest.mjs';

const file = 'test/acceptance/r23-preview-contracts.test.mjs';
const selection = await selectOfflineTests();
if (!selection.selected.includes(file)) throw Error('R23 static review excluded: ' + JSON.stringify(selection.excluded.find(x=>x.file===file)));
const cases = [], errors = [];
let failed = false;
for await (const event of run({ files:[resolve(root,file)], isolation:'none', concurrency:1 })) {
  if (event.type === 'test:pass' || event.type === 'test:fail') {
    const d=event.data, outcome=event.type==='test:fail'?'FAIL':d.skip?'SKIP':'PASS';
    cases.push({name:d.name,outcome});
    if (outcome==='FAIL') { failed=true; errors.push(String(d.details?.error?.cause?.stack || d.details?.error?.stack)); }
  }
  if (event.type==='test:summary' && event.data.file==null && !event.data.success) failed=true;
}
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,cases.filter(c=>c.outcome===s).length]));
await writeFile(new URL('../../.madar-development/completion/evidence/r23-preview-results.json',import.meta.url),
  JSON.stringify({mode:'R19 guarded in-process synthetic router and contracts',file,counts,cases,errors,
    limitations:['No browser rendering, real upload, PDF, external service, database or network verification.']},null,2)+'\n');
console.log('R23',JSON.stringify(counts),failed?'FAIL':'PASS');
if(failed){console.error(errors.join('\n'));process.exitCode=1;}
