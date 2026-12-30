import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const system=fileURLToPath(new URL('..',import.meta.url));
const result=spawnSync(process.execPath,['--require','./scripts/offline-test-guard.cjs','--test',
  '--test-name-pattern=R15 multi-product|Offline workshop journey','test/api/slice-03-zero-price-and-lifecycle.test.mjs'],
  {cwd:system,encoding:'utf8',maxBuffer:4*1024*1024});
if(result.error||result.status!==0||!result.stdout.includes('R15_EFFECTS '))
  throw new Error(result.error?.message??result.stdout+' '+result.stderr);
await writeFile(new URL('../../.madar-development/completion/evidence/local-r15-workshop-journey.log',import.meta.url),
  (result.stdout+'\n'+result.stderr).replaceAll('\r\n','\n').trimEnd()+'\n');
console.log('R15 and original workshop journey passed');
