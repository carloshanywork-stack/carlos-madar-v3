import './offline-test-guard.cjs';
import { run } from 'node:test';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { root, selectOfflineTests } from './r21-offline-manifest.mjs';

const files = ['test/acceptance/r22-master-archive.test.mjs','test/acceptance/r22-command-source-recovery.test.mjs',
  'test/api/slice-03-zero-price-and-lifecycle.test.mjs','test/payroll/payroll-admin.test.mjs',
  'test/workshop/extra-cost-and-direct-sale.test.mjs'];
const selection = await selectOfflineTests();
for (const file of files) if (!selection.selected.includes(file) && !selection.scoped.some(s => s.file === file))
  throw new Error('Static review excluded ' + file);
process.env.MADAR_R21_OFFLINE='1';
process.env.MADAR_R22_OFFLINE='1';
const cases=[], errors=[]; let failed=false;
for await (const event of run({files:files.map(f=>resolve(root,f)),isolation:'none',concurrency:1})) {
  if (event.type==='test:pass' || event.type==='test:fail') {
    const d=event.data; const outcome=event.type==='test:fail'?'FAIL':d.skip?'SKIP':'PASS';
    cases.push({file:d.file?.replaceAll('\\','/').split('/system/').at(-1),name:d.name,outcome});
    if (outcome==='FAIL') { failed=true; errors.push(String(d.details?.error?.cause?.stack ?? d.details?.error?.stack)); }
  }
  if (event.type==='test:summary' && event.data.file==null && !event.data.success) failed=true;
}
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,cases.filter(c=>c.outcome===s).length]));
const report={mode:'R19 guarded in-process synthetic tests; native PDF assertions excluded',files,counts,failed,cases,errors,
  exclusions:['Native PDF rendering and PDF bytes for R15, payroll and additional invoice. No native renderer was invoked.']};
await writeFile(new URL('../../.madar-development/completion/evidence/r22-focused-results.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
console.log('R22',JSON.stringify(counts),failed?'FAIL':'PASS');
if (failed) { console.error(errors.join('\n')); process.exitCode=1; }
