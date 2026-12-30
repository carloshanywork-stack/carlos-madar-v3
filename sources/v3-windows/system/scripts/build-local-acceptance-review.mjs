import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const evidence = resolve(root, '../.madar-development/completion/evidence');
const inventory = JSON.parse(await readFile(resolve(evidence, 'local-traceability-inventory.json'), 'utf8'));
const logName = 'offline-v542-verified-regression.log';
const log = await readFile(resolve(evidence, logName), 'utf8');
const passes = log.split(/\r?\n/).flatMap((line) => {
  const match = line.match(/^✔ (.*?) \([\d.]+ms\)$/);
  return match ? [match[1]] : [];
});
const passingTitles = new Set(passes);
async function walk(dir) {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) result.push(...await walk(path));
    else if (/\.(mjs|sql)$/.test(entry.name)) result.push(relative(root, path).replaceAll('\\', '/'));
  }
  return result;
}
const sources = [...await walk(resolve(root, 'src')), ...await walk(resolve(root, 'apps')), ...await walk(resolve(root, 'db'))];
// Link IDs mentioned inside actual passing test blocks, including assertions
// annotated with an ID inside a test whose title covers several decisions.
const testBlocksById = new Map();
for (const path of (await walk(resolve(root, 'test'))).filter(p=>p.endsWith('.test.mjs'))) {
  const lines = (await readFile(resolve(root, path), 'utf8')).split(/\r?\n/);
  const starts = [];
  for (const [index,line] of lines.entries()) {
    const match = line.match(/^\s*(?:test|it)\(\s*(['"])(.*?)\1/);
    if (match) starts.push({index,title:match[2]});
  }
  for (const [index,block] of starts.entries()) {
    if (!passingTitles.has(block.title)) continue;
    const end = starts[index+1]?.index ?? lines.length;
    const seen = new Set();
    for (let line=block.index; line<end; line++) {
      for (const match of lines[line].matchAll(/\b(?:D\d{3}|FIX-\d{3})\b/g)) {
        const id=match[0];
        if (seen.has(id)) continue;
        seen.add(id);
        const entries=testBlocksById.get(id) ?? [];
        entries.push({path,line:block.index+1,title:block.title,referenceLine:line+1,
          nearbyAssertions:lines.slice(line,Math.min(line+7,end)).filter(s=>/\bassert\./.test(s)).map(s=>s.trim())});
        testBlocksById.set(id,entries);
      }
    }
  }
}
const topics = new Map();
for (const row of inventory.decisions) {
  const owner = row.ownerDecision;
  if (!owner.grouped) topics.set(row.id, owner.text);
}
for (const [start, end] of [[63,72],[73,84],[85,97],[98,108],[109,116],[117,128]]) {
  const parts = inventory.decisions[start - 1].ownerDecision.text.replace(/\.$/, '').split(';').map((s) => s.trim());
  if (parts.length !== end - start + 1) throw new Error('Invalid grouped owner decisions at ' + start);
  for (let n = start; n <= end; n++) topics.set('D' + String(n).padStart(3, '0'), parts[n - start]);
}
function sourceLeads(row) {
  const additional = {
    D056:['src/maintenance/client-master-service.mjs','src/maintenance/maintenance-catalog-service.mjs','src/finance/workshop-material-service.mjs'],
    D062:['../.madar-development/completion/15-HANDOFF.md'],
    D119:['src/auth/sessions.mjs','src/sync/operation-engine.mjs'],
    D120:['src/sync/operation-engine.mjs','src/finance/v5-persistence-service.mjs'],
    D128:['../.madar-development/completion/00-START-HERE.md','../.madar-development/completion/15-HANDOFF.md']
  };
  const primary = row.historicalMatrixRow.split('|')[3] || '';
  const names = [...primary.matchAll(/`([^`]+)`/g)].flatMap((m) => m[1].split(';').map((s) => s.trim()));
  return [...(additional[row.id] ?? []), ...names.flatMap((name) => {
    const clean = name.replace(/^system\//, '').split('/').at(-1);
    return sources.filter((path) => path === name.replace(/^system\//, '') || basename(path) === clean);
  })];
}
function namedPasses(id) {
  return passes.filter((title) => {
    if (title.includes(id)) return true;
    const n = Number(id.replace(/\D/g, ''));
    for (const range of title.matchAll(/D(\d{3})[-–]D(\d{3})/g)) {
      if (n >= Number(range[1]) && n <= Number(range[2]) && id.startsWith('D')) return true;
    }
    return false;
  });
}
const defectLeads = [
  'test/dashboard/overview-query.test.mjs','test/api/live-demo-e2e.test.mjs',
  'scripts/build-vercel-preview.mjs','test/web/interactive-dialog.test.mjs',
  'test/finance/sales-invoice-service.test.mjs','test/finance/slice-04-finance-gl.test.mjs',
  'test/workshop/sheet-quote-pricing.test.mjs','test/workshop/owner-policy-v2.test.mjs',
  'test/workshop/quote-pricing-service.test.mjs','test/workshop/quotation-approval.test.mjs',
  'test/workshop/mixed-sheet-allocation.test.mjs','test/workshop/quotation-approval.test.mjs',
  'test/acceptance/v54-workshop-integration.test.mjs','test/acceptance/v54-mandatory-financial-reconciliation.test.mjs',
  'test/api/slice-03-zero-price-and-lifecycle.test.mjs','test/sync/operation-engine.test.mjs',
  'test/finance/sales-invoice-service.test.mjs','test/workshop/work-order-service.test.mjs',
  'test/workshop/work-order-service.test.mjs','test/workshop/work-order-service.test.mjs',
  'test/finance/workshop-material-service.test.mjs','test/workshop/stage10-cancel-and-delivery.test.mjs',
  'test/api/slice-03-zero-price-and-lifecycle.test.mjs','test/workshop/work-order-service.test.mjs',
  'test/acceptance/v54-workshop-integration.test.mjs','test/maintenance/cycle-service.test.mjs',
  'test/dashboard/command-center.test.mjs','test/db/local-schema-migrations.test.mjs',
  'test/db/schema-draft.test.mjs','test/auth/sessions.test.mjs',
  'test/payroll/payroll-admin.test.mjs','test/acceptance/v5-persistence-e2e.test.mjs',
  'test/acceptance/phase13-sync-and-recovery.test.mjs',null,
  'test/acceptance/control-discovery.test.mjs','test/acceptance/v54-all-partial-decisions.test.mjs'
];
const scenarioLeads = [
  ['test/api/slice-03-zero-price-and-lifecycle.test.mjs','Offline workshop journey','Synthetic DOM and API journey; cost allocation and final approval also use direct dispatch.'],
  ['test/workshop/stage10-cancel-and-delivery.test.mjs','cancel','Cancellation service tests; complete browser journey remains open.'],
  ['test/finance/sales-invoice-service.test.mjs','overpayment','Financial service checks; browser coverage remains partial.'],
  ['test/acceptance/v5-persistence-e2e.test.mjs','revaluation','In-memory revaluation checks; physical stock verification remains external.'],
  ['test/payroll/payroll-admin.test.mjs','payroll','Payroll service checks; complete interactive payroll journey remains open.'],
  ['test/maintenance/cycle-service.test.mjs','cycle','Local maintenance contracts; physical Android and GPS blocked.'],
  ['test/auth/rbac-privacy-audit.test.mjs','privacy','Role checks; exhaustive role and device browser coverage remains open.'],
  ['test/acceptance/control-discovery.test.mjs','control','Discovery and synthetic controls; exhaustive visual and interaction acceptance remains open.']
];
function requireIds(rows, expected) {
  const actual = rows.map(row=>row.id);
  if (new Set(actual).size !== expected.length || expected.some(id=>!actual.includes(id))) throw new Error('Invalid register IDs');
}
requireIds(inventory.decisions,Array.from({length:128},(_,i)=>'D'+String(i+1).padStart(3,'0')));
requireIds(inventory.defects,Array.from({length:36},(_,i)=>'FIX-'+String(i+1).padStart(3,'0')));
requireIds(inventory.scenarios,[...'ABCDEFGH']);
requireIds(inventory.phases,Array.from({length:16},(_,i)=>String(i).padStart(2,'0')));
if (defectLeads.length !== 36) throw new Error('Invalid defect leads');
const exists = async (path) => { try { await readFile(resolve(root, path)); return true; } catch { return false; } };
const decisions = inventory.decisions.map((row) => ({
  id: row.id, requirement: topics.get(row.id), phase: row.ownerDecision.phase,
  sourceCandidates: [...new Set(sourceLeads(row))],
  testReferences: row.explicitTestReferences,
  namedPassingTests: namedPasses(row.id),
  passingTestBlocks: testBlocksById.get(row.id) ?? [],
  status: 'REVIEW_REQUIRED'
}));
const defects = [];
for (const [index, row] of inventory.defects.entries()) {
  const path = defectLeads[index];
  defects.push({ id: row.id, historicalDescription: row.historicalMatrixRow,
    testLead: path, testLeadExists: path ? await exists(path) : false,
    namedPassingTests: namedPasses(row.id), passingTestBlocks:testBlocksById.get(row.id) ?? [],
    status: row.id === 'FIX-034' ? 'EXTERNAL_BLOCKED' : 'REVIEW_REQUIRED' });
}
const scenarios = [];
for (const [index, row] of inventory.scenarios.entries()) {
  const [path, title, limitation] = scenarioLeads[index];
  scenarios.push({ id: row.id, testLead: path, testLeadExists: await exists(path),
    observedTitles: passes.filter((p) => p.toLowerCase().includes(title.toLowerCase())),
    limitation, status: 'PARTIAL_REVIEW_REQUIRED' });
}
const phases = inventory.phases.map(({ id }) => ({ id,
  ...(id === '12' ? { subphases: ['12A','12B'] } : {}),
  decisionIds: decisions.filter((d) => d.phase.split('/').some((p) => p === id || (id === '12' && ['12A','12B'].includes(p)))).map((d) => d.id),
  status: 'REVIEW_REQUIRED'
}));
const report = { generatedAt: new Date().toISOString(), evidence: logName,
  note: 'Individual requirement topics and source/test leads are listed for review. Named passing tests and existing files do not establish complete acceptance. No row is certified by this generator.',
  decisions, defects, scenarios, phases };
if (decisions.some((d) => !d.requirement)) throw new Error('Missing individual decision topic');
await writeFile(resolve(evidence, 'local-acceptance-review-v542.json'), JSON.stringify(report, null, 2) + '\n');
console.log('Review register:', decisions.length, 'decisions,', defects.length, 'defects,', scenarios.length, 'scenarios,', phases.length, 'phases');
