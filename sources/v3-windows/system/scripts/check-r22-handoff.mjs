import './offline-test-guard.cjs';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

// The caller supplies the local Git index listing on stdin. No Git process is
// started here and no untracked handoff is opened.
let input=''; for await (const chunk of process.stdin) input+=chunk;
const tracked=new Set(input.split(/\r?\n/).filter(Boolean));
const root=fileURLToPath(new URL('../../',import.meta.url));
const base='.madar-development/completion';
const docs=['00-START-HERE.md','15-HANDOFF.md','02-OWNER-DECISIONS.md','03-REQUIREMENTS-MATRIX.md',
  '04-SYSTEM-ARCHITECTURE.md','05-DATABASE-MAP.md','06-API-CONTRACTS.md','07-BUSINESS-RULES.md',
  '08-ROLE-PERMISSIONS.md','10-TEST-RESULTS.md','44-R22-LOCAL-ACCEPTANCE.md'];
const checks=[];
for (const name of docs) {
  const path=posix.join(base,name);
  if (!tracked.has(path)) throw new Error('Handoff document is not tracked: '+path);
  const text=await readFile(resolve(root,path),'utf8');
  if (!text.trim()) throw new Error('Empty handoff document: '+path);
  checks.push({path,read:true,sha256:createHash('sha256').update(text).digest('hex')});
}
const decisionText=await readFile(resolve(root,base,'02-OWNER-DECISIONS.md'),'utf8');
const ids=[...decisionText.matchAll(/\*\*D(\d{3})(?:–D(\d{3}))?\s*\(/g)].flatMap(m =>
  Array.from({length:Number(m[2] ?? m[1])-Number(m[1])+1},(_,i)=>'D'+String(Number(m[1])+i).padStart(3,'0')));
if (ids.length!==128 || new Set(ids).size!==128 || Array.from({length:128},(_,i)=>'D'+String(i+1).padStart(3,'0')).some(id=>!ids.includes(id)))
  throw new Error('Tracked decision register does not contain D001–D128 exactly once.');
for (const path of ['system/apps/web/assets/v5-workflows.mjs','system/apps/api/server.mjs',
  'system/src/sync/v3-operation-dispatcher.mjs','system/src/sync/operation-engine.mjs',
  'system/src/maintenance/master-archive-service.mjs','system/scripts/run-r22-offline.mjs'])
  if (!tracked.has(path)) throw new Error('Takeover route is not tracked: '+path);
for (const name of ['00-START-HERE.md','15-HANDOFF.md']) {
  const text=await readFile(resolve(root,base,name),'utf8');
  const current=text.match(/## (?:Current local handoff|Current handoff — R22)\r?\n([\s\S]*?)(?=\r?\n## |\s*$)/)?.[1];
  if (!current) throw new Error('Missing current handoff section: '+name);
  for (const match of current.matchAll(/\]\(([^)]+\.md)\)/g)) {
    const path=posix.normalize(posix.join(base,match[1]));
    if (!tracked.has(path)) throw new Error('Untracked current handoff link: '+path);
  }
}
const result={mode:'Fresh read using Git index paths only; same agent, no conversation or untracked documents',checks,decisionCount:ids.length,
  limitation:'This verifies document availability and current links. Independent human or agent takeover remains unverified.'};
await writeFile(new URL('../../.madar-development/completion/evidence/r22-handoff-review.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log('R22 handoff',checks.length,'tracked documents checked');
