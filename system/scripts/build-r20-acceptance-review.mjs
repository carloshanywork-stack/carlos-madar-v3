import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decisionScopes, defectScopes } from './r20-acceptance-scope.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docs = resolve(root, '../.madar-development/completion');
const evidence = resolve(docs, 'evidence');
const read = path => readFile(path, 'utf8');
const hash = text => createHash('sha256').update(text).digest('hex');
const inventory = JSON.parse(await read(resolve(evidence, 'local-traceability-inventory.json')));
const reports = (await readdir(docs)).filter(n => /^\d\d-R\d+-.*REVIEW\.md$/.test(n));
const reportLines = [];
for (const file of reports) {
  const lines = (await read(resolve(docs, file))).split(/\r?\n/);
  lines.forEach((text, i) => { if (/\b(?:D\d{3}|FIX-\d{3})\b/.test(text)) reportLines.push({ file, line: i + 1, text }); });
}
const logs = (await readdir(evidence)).filter(n => /^local-r\d+.*\.log$/.test(n) || n === 'local-quotation-ui-journey.log');
const passes = new Map();
const runSummaries = {};
for (const file of logs) {
  const log = await read(resolve(evidence, file));
  runSummaries[file] = { sha256: hash(log), summary: log.split(/\r?\n/).filter(l => /^(?:ℹ (?:tests|pass|fail|skipped)|SUMMARY )/.test(l)) };
  for (const line of log.split(/\r?\n/)) {
    const title = line.match(/^(?:PASS |✔ )(.*?)(?: \([\d.]+ms\))?$/)?.[1];
    if (title) passes.set(title, [...(passes.get(title) ?? []), file]);
  }
}
const runFiles = {
  1:'local-quotation-ui-journey.log', 2:'local-r2-financial-effects.log', 3:'local-r3-financial-effects.log',
  4:'local-r4-payroll.log', 5:'local-r5-settlements.log', 6:'local-r6-workshop.log',
  7:'local-r7-final.log', 8:'local-r8-final.log', 9:'local-r9-client-quote.log',
  10:'local-r10-client-quote-ui.log', 11:'local-r11-client-quote.log', 12:'local-r12-workshop-effects.log',
  13:'local-r13-shipment-finance.log', 14:'local-r14-account-mapping.log', 15:'local-r15-workshop-journey.log',
  16:'local-r16-financial-interactions.log', 17:'local-r17-field-maintenance.log',
  18:'local-r18-offline-transfer.log', 19:'local-r19-offline.log', 20:'local-r20-offline.log'
};
function scopeRuns(note) {
  return [...new Set([...note.matchAll(/\bR(\d+)\b/g)].map(m => runFiles[+m[1]]).filter(Boolean))]
    .map(file => ({ file, ...runSummaries[file] }));
}
function idsIn(text) {
  const result = new Set();
  for (const m of text.matchAll(/\b(D|FIX-)(\d{3})(?:[–-](?:D|FIX-)?(\d{3}))?/g)) {
    for (let i = +m[2]; i <= +(m[3] ?? m[2]); i++) result.add(m[1] + String(i).padStart(3, '0'));
  }
  return result;
}
async function describe(path, tests = false) {
  const content = await read(resolve(root, path));
  const result = { path, sha256: hash(content) };
  if (tests) {
    result.cases = [];
    content.split(/\r?\n/).forEach((line, i) => {
      const title = line.match(/^\s*(?:test|it)\(\s*(['"])(.*?)\1/)?.[2];
      if (title) result.cases.push({ line: i + 1, title, recordedPasses: passes.get(title) ?? [] });
    });
  }
  return result;
}
const cache = new Map();
async function describeMany(spec, test = false) {
  const out = [];
  for (const name of spec.split(';')) {
    const path = name.startsWith('../') ? name : /^(?:apps|scripts)\//.test(name) ? name + '.mjs' : (test ? 'test/' : 'src/') + name + '.mjs';
    const actual = test ? path.replace(/\.mjs$/, '.test.mjs') : path;
    const key = actual + String(test);
    if (!cache.has(key)) cache.set(key, await describe(actual, test));
    out.push(cache.get(key));
  }
  return out;
}
const scope = new Map();
for (const [range, code, tests, note] of decisionScopes) {
  const [start, end = start] = range.split('-').map(Number);
  const sources = await describeMany(code), testLeads = await describeMany(tests, true);
  for (let n = start; n <= end; n++) {
    const id = 'D' + String(n).padStart(3, '0');
    if (scope.has(id)) throw new Error('Duplicate scope ' + id);
    scope.set(id, { sources, testLeads, scopeNote: note });
  }
}
if (scope.size !== 128) throw new Error('Incomplete decision scope');
const reviewFor = id => reportLines.filter(row => idsIn(row.text).has(id));
const individual = new Map();
// Reviewed historical rows with an explicit effect in the R1/R4/R5/R6/R9–R11
// reports. This classification preserves their limited scope and grants no acceptance.
const scopedHistorical = new Set(['D001','D006','D014','D026','D029','D030','D031','D032','D033','D034','D035',
  'D036','D037','D038','D039','D040','D041','D042','D043','D044','D045','D046','D047','D063','D064',
  'D065','D066','D067','D068','D069','D070','D071','D072','D073','D074','D075','D076','D077',
  'D078','D079','D085','D090','D091','D092','D093','D098','D099','D100','D101','D102','D106',
  'D107','D109','D110','D111','D112','D113','D114','D115','D116','D119','D120']);
for (const [start, end] of [[63,72],[73,84],[85,97],[98,108],[109,116],[117,128]]) {
  const parts = inventory.decisions[start - 1].ownerDecision.text.replace(/\.$/, '').split(';').map(s => s.trim());
  if (parts.length !== end - start + 1) throw new Error('Invalid owner decision group ' + start);
  for (let n = start; n <= end; n++) individual.set('D' + String(n).padStart(3,'0'), parts[n - start]);
}
const decisions = inventory.decisions.map(row => {
  const requirement = { phase: row.historicalMatrixRow.split('|')[2].trim(), text: individual.get(row.id) ?? row.ownerDecision.text };
  const lines = reviewFor(row.id);
  const direct = lines.filter(l => l.text.startsWith('| ' + row.id + ' |'));
  return { id: row.id, requirement, ...scope.get(row.id), evidenceRuns: scopeRuns(scope.get(row.id).scopeNote), historicalReviewLines: lines,
    status: row.id === 'D062' ? 'DOCUMENTED_SCOPE' : scopedHistorical.has(row.id) && direct.length ? 'HISTORICAL_SCOPE' : 'PARTIAL_REVIEW',
    observedEffect: direct.map(l => ({ report: l.file, line: l.line, scope: l.text })),
    remaining: row.id === 'D062' ? 'Continue recording technical decisions in the handoff.'
      : 'Confirm the full rule and untested variants in the current implementation. Review target: ' + requirement.text,
    acceptanceLimit: 'Scoped historical observations only. Browser, physical and owner acceptance are not inferred.' };
});

// Each defect has an independently selected decision anchor. The original
// defect description remains attached so reviewers can assess the correspondence.
const defectAnchors = [null,null,null,null,'D001','D022','D002','D011','D049','D049','D074','D024',
  'D107','D085','D016','D063','D018','D086','D086','D085','D021','D090','D014','D093',
  'D028','D085','D052','D007','D009','D009','D006','D105','D120','D077','D127','D001'];
const special = {
  1: ['dashboard/overview-query-service','dashboard/overview-query'],
  2: ['dashboard/overview-query-service','api/live-demo-e2e'],
  3: ['scripts/build-vercel-preview','acceptance/r19-offline-guard'],
  4: ['apps/web/assets/app;sync/operation-engine','acceptance/r19-draft-queue-recovery'],
  13: ['workshop/quotation-approval-service','acceptance/v54-quotation-lifecycle-integration'],
  14: ['workshop/quotation-approval-service','acceptance/v54-workshop-integration'],
  15: ['workshop/quotation-approval-service;workshop/work-order-service;finance/sales-invoice-service','acceptance/v54-workshop-integration'],
  16: ['sync/operation-engine','sync/operation-engine'],
  26: ['maintenance/cycle-service','maintenance/cycle-service'],
  28: ['db/local-schema-migrations','db/local-schema-migrations'],
  29: ['db/local-schema-migrations','db/schema-draft'],
  35: ['apps/web/assets/app','acceptance/control-discovery'],
};
const defects = [];
if (defectScopes.length !== 36) throw new Error('Incomplete defect review scope');
for (const row of inventory.defects) {
  const n = Number(row.id.slice(-3)), anchor = defectAnchors[n - 1];
  const linked = special[n] ? { sources: await describeMany(special[n][0]), testLeads: await describeMany(special[n][1], true) } : scope.get(anchor);
  if (!linked) throw new Error('Missing defect anchor ' + row.id);
  const [observedEffect, remaining] = defectScopes[n - 1];
  defects.push({ id: row.id, historicalDescription: row.historicalMatrixRow, decisionAnchor: anchor,
    ...linked, evidenceRuns: scopeRuns(observedEffect), historicalReviewLines: reviewFor(row.id),
    status: n === 34 ? 'EXTERNAL_BLOCKED' : 'PARTIAL_REVIEW',
    observedEffect, remaining });
}
const scenarioAnchors = { A:['D013','D014','D026','D075','D092'], B:['D095','D102'],
  C:['D001','D022','D107'], D:['D004','D005','D021'], E:['D006','D037','D043'],
  F:['D071','D120'], G:['D009','D117','D118'], H:['D121','D122','D123','D126'] };
const scenarioLimits = { A:'R15 synthetic journey; visual browser and physical production remain open.',
  B:'R12/R13 cancellation and refund scopes; live financial acceptance remains open.',
  C:'R5/R16 synthetic balances and rollback; real account approval remains open.',
  D:'R3/R16 synthetic valuation; irregular geometry and physical stock remain open.',
  E:'R4/R16 synthetic payroll; real attendance import and legal review remain open.',
  F:'R17/R18 synthetic maintenance and transfers; physical GPS, camera and device remain open.',
  G:'R17/R19 synthetic role denials; exhaustive browser role variants remain open.',
  H:'R19 static CSS and synthetic handlers; actual visual and print acceptance remain open.' };
const scenarios = inventory.scenarios.map(row => ({ id: row.id, description: row.historicalMatrixRow,
  decisionAnchors: scenarioAnchors[row.id], sourceAndTestReferences: scenarioAnchors[row.id].map(id => ({ id,
    sources: scope.get(id).sources.map(s => s.path), tests: scope.get(id).testLeads.map(t => t.path) })),
  status: 'PARTIAL_REVIEW', remaining: scenarioLimits[row.id] }));
const plan = await read(resolve(docs, '01-MASTER-EXECUTION-PLAN.md'));
const phases = [...Array.from({ length: 16 }, (_, i) => String(i).padStart(2, '0')), '12A', '12B'].sort().map(id => ({
  id, plan: plan.split(/\r?\n/).find(line => line.includes('| ' + id + ' |')) ?? (id === '12' ? 'See subphases 12A and 12B in the master plan.' : null),
  decisionIds: decisions.filter(d => d.requirement.phase.split('/').some(p => p === id || (id === '12' && ['12A','12B'].includes(p)))).map(d => d.id),
  defectIds: ({'01':['FIX-001','FIX-002','FIX-003','FIX-004'],'02':['FIX-028','FIX-029','FIX-030'],
    '04':['FIX-021','FIX-022','FIX-034'],'05':['FIX-034'],'06':['FIX-007','FIX-008','FIX-009','FIX-010','FIX-011','FIX-012','FIX-014'],
    '07':['FIX-013','FIX-015','FIX-016'],'08':['FIX-018','FIX-019','FIX-020','FIX-021','FIX-022','FIX-023','FIX-024','FIX-025'],
    '09':['FIX-005','FIX-006','FIX-017','FIX-032'],'10':['FIX-026'],'11':['FIX-027'],
    '12A':['FIX-031'],'12B':['FIX-035'],'13':['FIX-033'],'14':['FIX-035','FIX-036']})[id] ?? [],
  status: 'PARTIAL_REVIEW', remaining: 'Verify the phase exit criteria against linked decisions and defects. No deployment or owner acceptance inferred.'
}));
for (const phase of phases) {
  if (!phase.plan) throw new Error('Missing phase plan ' + phase.id);
  phase.evidence = { decisions: phase.decisionIds.map(id => ({ id, source: scope.get(id).sources[0].path,
    test: scope.get(id).testLeads[0].path })), defects: phase.defectIds,
    documentation: ['00','15'].includes(phase.id) ? ['15-HANDOFF.md','20-LOCAL-TAKEOVER-STATUS.md'] : [] };
}
const count = rows => Object.fromEntries([...new Set(rows.map(r => r.status))].map(s => [s, rows.filter(r => r.status === s).length]));
const result = { method: 'Manual scope mapping with source hashes, test case leads and historical report lines. Recorded passes are historical observations, not proof of every linked rule. R20 does not certify untested cases.',
  counts: { decisions: count(decisions), defects: count(defects), scenarios: count(scenarios), phases: count(phases), primaryPhases: 16, subphases: ['12A','12B'] },
  decisions, defects, scenarios, phases };
await writeFile(resolve(evidence, 'r20-individual-acceptance.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result.counts));
