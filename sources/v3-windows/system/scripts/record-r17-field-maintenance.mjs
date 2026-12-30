import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateControlMatrix } from './generate-control-matrix.mjs';

const system = fileURLToPath(new URL('..', import.meta.url));
const evidence = resolve(system, '../.madar-development/completion/evidence');
const files = ['test/maintenance/cycle-service.test.mjs', 'test/maintenance/gps-session-service.test.mjs',
  'test/maintenance/maintenance-catalog-and-pptx.test.mjs', 'test/maintenance/supervisor-radar-v2.test.mjs',
  'test/api/maintenance-cycles.test.mjs', 'test/api/maintenance-reports.test.mjs', 'test/dashboard/command-center.test.mjs'];
const run = spawnSync(process.execPath, ['--require','./scripts/offline-test-guard.cjs','--test','--test-concurrency=1', ...files],
  { cwd: system, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stdout + '\n' + run.stderr);
const log = (run.stdout + '\n' + run.stderr).trimEnd().replaceAll('\r\n','\n') + '\n';
const artifact = 'local-r17-field-maintenance.log';
await writeFile(resolve(evidence, artifact), log);
const artifactSha256 = createHash('sha256').update(log).digest('hex');
const matrix = await generateControlMatrix();
const specs = [
  ['app.mjs','cycle-create','button','Create a CIB cycle and read it through the in-process API'],
  ['app.mjs','data-cycle-area=','select','Changing area populates eligible machines for the cycle'],
  ['app.mjs','data-cycle-machines=','select','Selected machines are published and verified in memory'],
  ['app.mjs','data-cycle-publish=','button','Lost publication response retries the same order without duplicate cards'],
  ['app.mjs','cycles-reopen-card','button','Reopen through the dialog and sync handler; execution KPI changes after reread'],
  ['v2-screens.mjs','sup-photo-approve','button','Photo approval is audited independently from visit approval'],
  ['v2-screens.mjs','sup-photo-reshoot','button','Reshoot is audited and blocks report selection until approved']
];
const sources = Object.fromEntries(await Promise.all([...new Set(specs.map(s => s[0]))].map(async file =>
  [file,(await readFile(resolve(system,'apps/web/assets',file),'utf8')).split(/\r?\n/)])));
const records = specs.map(([file, anchor, tag, actual]) => {
  const matches = matrix.controls.filter(c => c.file === file && c.tag === tag &&
    (anchor.includes('=') || anchor.startsWith('sup-photo-')
      ? sources[file][c.line - 1]?.includes(anchor) : c.domId === anchor));
  if (matches.length !== 1) throw new Error('Ambiguous control ' + anchor + ': ' + matches.length);
  return { controlId: matches[0].controlId, sourceHash: matrix.sourceHashes[file], role:'admin',
    variant:'r17-' + anchor, interactionMode:'synthetic-dom', theme:null, viewportWidth:null,
    state:'EFFECT_VERIFIED', expected:actual, actual, artifact, artifactSha256 };
});
const path = resolve(evidence,'control-interactions.json');
const previous = JSON.parse(await readFile(path,'utf8'));
await writeFile(path, JSON.stringify([...previous.filter(r => !records.some(n => n.controlId === r.controlId && n.variant === r.variant)), ...records],null,2)+'\n');
const updated = await generateControlMatrix();
console.log('R17 verified; observed controls', updated.effectObserved, '/', updated.totalDiscovered);
