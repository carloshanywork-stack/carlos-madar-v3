import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { scopes } from './r21-decision-scopes.mjs';
const evidence = new URL('../../.madar-development/completion/evidence/', import.meta.url);
const readJson = async name => JSON.parse(await readFile(new URL(name, evidence), 'utf8'));
const prior = await readJson('r20-individual-acceptance.json');
const results = await readJson('r21-offline-results.json');
const selection = await readJson('r21-offline-selection.json');
const oldPartial = prior.decisions.filter(d => d.status === 'PARTIAL_REVIEW');
if (new Set(scopes.map(s => s.id)).size !== oldPartial.length || oldPartial.some(d => !scopes.some(s => s.id === d.id)))
  throw new Error('R21 scope must cover every R20 partial decision exactly once.');
const sha = data => createHash('sha256').update(data).digest('hex');
const sourceHash = async path => {
  try { return sha(await readFile(new URL('../' + path, import.meta.url))); }
  catch { return null; }
};
const external = new Set(['D009','D016','D025','D028','D059','D126','D127']);
const remaining = {
  D002:'Check native PDF output and every tax-rate variant.', D003:'Verify manual override across all UI and rounding variants.',
  D004:'Verify every material unit and irregular remainder valuation path.', D005:'Verify irregular offcut review and all valuation postings.',
  D007:'Review all historical edit paths and correction impact.', D008:'Owner must approve real account mappings and categories.',
  D009:'Physical new-device login remains untested.', D010:'Verify all report and UI profit variance causes.',
  D011:'Check visual display of rounding in all document variants.', D012:'Review custom tier configuration through the UI.',
  D013:'Review all change-order rollback and permission variants.', D015:'Verify manual date editing in all interfaces.',
  D016:'Visual reminder presentation remains unverified.', D017:'Physical quality review remains manual.',
  D018:'Review all alert scheduling and delivery date boundaries.', D019:'Review fixed and percentage discount combinations.',
  D020:'Review quote-level percentage and line-level fixed discounts.', D021:'Verify all issue units and historical snapshots.',
  D022:'Review all treasury payout routes.', D023:'Owner funding is outside scope; review any indirect routes.',
  D024:'Customer proof is manually supplied; review optional attachment variants.', D025:'Visual sorting on physical devices remains unverified.',
  D027:'Review taxable shipping variants.', D028:'Physical image and visual review remain unverified.',
  D048:'Offcut count variances require separate review; cross-writer concurrency is not proven.',
  D049:'Review all policy revisions and draft notification variants.', D050:'Review discount limits in every UI entry path.',
  D051:'Review zero-base and equal-remainder allocation variants.', D052:'Review monthly report boundaries and cancellations.',
  D053:'Review all monthly report formats and actual fixed-cost reconciliation.', D054:'Review all reopen and subsequent settlement variants.',
  D055:'Period reopening audit does not prove every prior-month edit and report refresh.',
  D056:'Archive of referenced clients, materials and employees needs individual verification.',
  D057:'Owner approval of real account mappings remains external.', D058:'Review missing configuration and manual estimate in the UI.',
  D059:'Physical role-specific screens remain unverified.', D060:'Static route scan cannot prove absence of every outbound integration.',
  D061:'Real browser storage and long-draft recovery remain unverified.', D080:'Review service-only invoice and print paths.',
  D081:'Review supplier charge through persistence and invoice.', D082:'Review all override approval and permission paths.',
  D083:'Review all compatible units in UI and stored values.', D084:'Review missing packaging settings in the UI.',
  D086:'Review concurrent reassignment and history visibility.', D087:'Review pause duration on all order states.',
  D088:'Review rejected and repeated date approvals.', D089:'Visual overdue presentation remains unverified.',
  D094:'Review negative change and invoice variants.', D095:'Review all cancellation settlement variants.',
  D096:'Review tracking updates and carrier reconciliation variants.', D097:'Review partial and full compensation and reversals.',
  D103:'Review correction reversal and invalid allocations.', D104:'Review future effective months and duplicate generation.',
  D105:'Review budget override in the UI and audit.', D108:'Review live prior-month report refresh separately from frozen snapshots.',
  D117:'Review every session revocation route.', D118:'Review permission rechecks on all sensitive commands.',
  D121:'Add a dedicated unavailable-source interaction and recovery test.', D122:'Review per-device persistence and other tables.',
  D123:'Review all role-filtered search categories and UI interactions.', D124:'Review snooze expiry in the persisted alert workflow.',
  D125:'Review duplicate alert keys across repeated refreshes.', D126:'Actual visual and report parity requires browser acceptance.',
  D127:'Actual visual acceptance remains unverified.', D128:'Independent takeover has not been exercised.'
};
const reviewed = [];
for (const d of oldPartial) {
  const scope = scopes.find(s => s.id === d.id);
  const matches = results.cases.filter(c => c.file === scope.file && c.name.includes(scope.fragment) && c.outcome === 'PASS');
  const match = matches.length === 1 ? matches[0] : null;
  reviewed.push({ id: d.id, requirement: d.requirement.text,
    classification: match ? 'SCOPED_PASS' : 'LOCAL_REVIEW_REQUIRED',
    sourceLeads: await Promise.all(d.sources.map(async s => ({ path: s.path, sha256: await sourceHash(s.path) }))),
    evidence: match ? { file: match.file, line: match.line, test: match.name, observed: scope.effect } : null,
    remaining: remaining[d.id] ?? 'Review the full requirement.',
    externalCheck: external.has(d.id) ? 'Physical device or visual acceptance remains outside this run.' : null });
}
const counts = Object.fromEntries(['SCOPED_PASS','LOCAL_REVIEW_REQUIRED'].map(k => [k, reviewed.filter(r => r.classification === k).length]));
const report = { method: 'Individual scoped assertions matched to the guarded run. No scoped pass certifies a whole decision.',
  testRunFailed: results.failed, testSummary: results.summary, selection: { fullFiles: selection.selected.length,
    scopedFiles: selection.scoped.length, excludedFiles: selection.excluded.length },
  priorCounts: prior.counts, counts, externalChecks: reviewed.filter(r => r.externalCheck).length,
  decisions: reviewed, unchangedScope: prior.decisions.filter(d => d.status !== 'PARTIAL_REVIEW').map(d => ({ id: d.id, status: d.status })),
  defects: prior.defects.map(d => ({ id: d.id, status: d.status, remaining: d.remaining })),
  scenarios: prior.scenarios.map(d => ({ id: d.id, status: d.status, remaining: d.remaining })),
  phases: prior.phases.map(d => ({ id: d.id, status: d.status, remaining: d.remaining })) };
await writeFile(new URL('r21-individual-review.json', evidence), JSON.stringify(report, null, 2) + '\n');
console.log('R21 review', JSON.stringify(counts), 'run failed:', results.failed);
