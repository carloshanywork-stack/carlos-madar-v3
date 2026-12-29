import './offline-test-guard.cjs';
import { run } from 'node:test';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { root, selectOfflineTests } from './r21-offline-manifest.mjs';
const selection = await selectOfflineTests();
const saved = JSON.parse(await readFile(new URL('../../.madar-development/completion/evidence/r21-offline-selection.json', import.meta.url), 'utf8'));
if (JSON.stringify(saved) !== JSON.stringify(selection)) throw new Error('Run the static audit again before testing.');
const cases = [], lines = [], summaries = [];
let failed = false;
const focus = new Set(process.argv.slice(2));
for (const f of focus) if (!selection.selected.includes(f) && !selection.scoped.some(s => s.file === f)) throw new Error('Unreviewed test: ' + f);
const chosen = f => !focus.size || focus.has(f);
// Explicit per-test skips are used because in-process name filters do not
// reliably isolate tests on all supported Node releases.
process.env.MADAR_R21_OFFLINE = '1';
const batches = [{ files: [...selection.selected, ...selection.scoped.map(s => s.file)].filter(chosen).map(f => resolve(root, f)) }].filter(b => b.files.length);
for (const batch of batches) {
for await (const event of run({ ...batch, isolation: 'none', concurrency: 1 })) {
  if (event.type === 'test:pass' || event.type === 'test:fail') {
    const data = event.data;
    const file = data.file ? relative(root, data.file).replaceAll('\\', '/') : null;
    const outcome = event.type === 'test:fail' ? 'FAIL' : data.skip ? 'SKIP' : data.todo ? 'TODO' : 'PASS';
    cases.push({ file, line: data.line, name: data.name, outcome });
    lines.push(`${outcome} ${file ?? ''} ${data.name}`);
    if (outcome === 'FAIL') { failed = true; const e = data.details?.error; lines.push(String(e?.cause?.stack ?? e?.stack ?? '')); }
  }
  if (event.type === 'test:summary' && event.data.file == null) {
    summaries.push(event.data.counts);
    if (!event.data.success) failed = true;
  }
}
}
const summary = Object.fromEntries(['tests','failed','passed','cancelled','skipped','todo','topLevel','suites'].map(k => [k, summaries.reduce((n,s) => n + (s[k] ?? 0), 0)]));
const report = { mode: 'single process, R19 guard, synthetic in-memory fixtures', summary, summaries, failed, cases };
const suffix = focus.size ? 'focused' : 'offline';
await writeFile(new URL(`../../.madar-development/completion/evidence/r21-${suffix}-results.json`, import.meta.url), JSON.stringify(report, null, 2) + '\n');
await writeFile(new URL(`../../.madar-development/completion/evidence/local-r21-${suffix}.log`, import.meta.url), lines.join('\n') + '\nSUMMARY ' + JSON.stringify(summary) + '\n');
console.log('R21', JSON.stringify(summary), failed ? 'FAIL' : 'PASS');
if (failed) process.exitCode = 1;
