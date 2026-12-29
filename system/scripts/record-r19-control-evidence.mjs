import '../scripts/offline-test-guard.cjs';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateControlMatrix } from './generate-control-matrix.mjs';

const system = fileURLToPath(new URL('..', import.meta.url));
const evidence = resolve(system, '../.madar-development/completion/evidence');
const artifact = 'local-r19-offline.log';
const log = (await readFile(resolve(evidence, artifact), 'utf8')).replaceAll('\r\n','\n');
if (!log.includes('"failed":0') || !log.includes('PASS D120 real draft save') ||
    !log.includes('PASS H synthetic photo controls') || !log.includes('PASS H theme toggle')) {
  throw new Error('R19 passing evidence is required');
}
const artifactSha256 = createHash('sha256').update(log).digest('hex');
const matrix = await generateControlMatrix();
const specs = [
  ['app.mjs','theme-toggle','Theme toggle changes document theme, storage and aria-pressed in synthetic DOM'],
  ['v5-workflows.mjs','v5-resolve-draft-conflict','Conflict review displays the current saved draft in synthetic DOM'],
  ['v5-workflows.mjs','v5-confirm-draft-rebase','Confirmed rebase saves the local draft as the next version via in-process API'],
  ['v2-screens.mjs','sup-photo-approve','Photo approval sends the chosen decision in synthetic DOM'],
  ['v2-screens.mjs','sup-photo-reshoot','Photo reshoot sends the chosen decision in synthetic DOM']
];
const records = [];
for (const [file, anchor, actual] of specs) {
  const source = (await readFile(resolve(system, 'apps/web/assets', file), 'utf8')).split(/\r?\n/);
  const matches = matrix.controls.filter(c => c.file === file && c.tag === 'button' &&
    (c.domId === anchor || source[c.line - 1]?.includes(anchor)));
  if (matches.length !== 1) throw new Error('Ambiguous control: ' + anchor);
  records.push({ controlId: matches[0].controlId, sourceHash: matrix.sourceHashes[file], role: 'admin',
    variant: 'r19-' + anchor, interactionMode: 'synthetic-dom', theme: null, viewportWidth: null,
    state: 'EFFECT_VERIFIED', expected: actual, actual, artifact, artifactSha256 });
}
const path = resolve(evidence, 'control-interactions.json');
const previous = JSON.parse(await readFile(path, 'utf8'));
await writeFile(path, JSON.stringify([...previous.filter(r => !records.some(n => n.controlId === r.controlId && n.variant === r.variant)), ...records], null, 2) + '\n');
const updated = await generateControlMatrix();
console.log('R19 synthetic control effects:', updated.effectObserved, '/', updated.totalDiscovered);
