import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Inventory evidence only. A reference to an ID is not proof of acceptance.
const system = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docs = resolve(system, '../.madar-development/completion');
const matrix = await readFile(resolve(docs, '03-REQUIREMENTS-MATRIX.md'), 'utf8');
const ownerRegister = await readFile(resolve(docs,'02-OWNER-DECISIONS.md'),'utf8');
const ownerEntries=new Map();
for (const match of ownerRegister.matchAll(/^- \*\*(D\d{3})(?:[–-](D\d{3}))? \(([^)]+)\):\*\* (.+)$/gm)) {
  const first=Number(match[1].slice(1)),last=Number((match[2] ?? match[1]).slice(1));
  for (let n=first;n<=last;n++) ownerEntries.set('D'+String(n).padStart(3,'0'),{
    phase:match[3],text:match[4],grouped:last!==first
  });
}
const decisions = [...matrix.matchAll(/^\| (D\d{3}) \|([^\r\n]+)$/gm)];
const defects = [...matrix.matchAll(/^\| (FIX-\d{3}) \|([^\r\n]+)$/gm)];
const scenarios = [...matrix.matchAll(/^\| (?:SCENARIO )?([A-H])(?: — | \|)([^\r\n]+)$/gm)];
const expected = (prefix, count, width) => Array.from({length:count}, (_,i) => prefix + String(i+1).padStart(width,'0'));
function exact(rows, ids) {
  const found=rows.map(r=>r[1]);
  if (found.length!==ids.length || new Set(found).size!==ids.length || ids.some(id=>!found.includes(id))) {
    throw new Error('Traceability IDs do not match the required register: '+ids[0]);
  }
}
exact(decisions,expected('D',128,3));
exact(defects,expected('FIX-',36,3));
exact(scenarios,['A','B','C','D','E','F','G','H']);
async function testFiles(dir) {
  const files=[];
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    const path=resolve(dir,entry.name);
    if (entry.isDirectory()) files.push(...await testFiles(path));
    else if (entry.name.endsWith('.test.mjs')) files.push(path);
  }
  return files;
}
const references=new Map();
for (const path of (await testFiles(resolve(system,'test'))).sort()) {
  const lines=(await readFile(path,'utf8')).split(/\r?\n/);
  for (const [index,line] of lines.entries()) {
    for (const id of new Set(line.match(/\b(?:D\d{3}|FIX-\d{3})\b/g) ?? [])) {
      const list=references.get(id) ?? [];
      list.push(relative(system,path).replaceAll('\\','/')+':'+(index+1));
      references.set(id,list);
    }
  }
}
const rows = matches => matches.map(m=>({
  id:m[1], historicalMatrixRow:m[0],
  ...(ownerEntries.has(m[1]) ? {ownerDecision:ownerEntries.get(m[1])} : {}),
  explicitTestReferences:references.get(m[1]) ?? [],
  acceptance:'REQUIRES_REVIEW'
}));
const report={
  generatedAt:new Date().toISOString(),
  note:'ID presence and test references are inventory leads only. Tests may cover a subset or be excluded from the offline run. Consult 20-LOCAL-TAKEOVER-STATUS.md and actual test logs.',
  decisions:rows(decisions),defects:rows(defects),scenarios:rows(scenarios),
  phases:Array.from({length:16},(_,i)=>String(i).padStart(2,'0')).map(id=>({
    id, ...(id==='12'?{subphases:['12A','12B']}:{}), acceptance:'REQUIRES_REVIEW'
  }))
};
if (report.decisions.some(d=>!d.ownerDecision)) throw new Error('Missing owner decision text in register');
await writeFile(resolve(docs,'evidence/local-traceability-inventory.json'),JSON.stringify(report,null,2)+'\n');
console.log('Inventory:',report.decisions.length,'decisions,',report.defects.length,'defects,',report.scenarios.length,'scenarios,',report.phases.length,'phase entries.');
