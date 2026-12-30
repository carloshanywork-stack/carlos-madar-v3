import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = resolve(systemRoot, 'apps/web/assets');
const evidenceDir = resolve(systemRoot, '../.madar-development/completion/evidence');
const evidencePath = resolve(evidenceDir, 'control-interactions.json');
const outPath = resolve(evidenceDir, 'control-matrix-live.json');
const hash = (value) => createHash('sha256').update(value).digest('hex');
const normalizeText = value => value.replaceAll('\r\n','\n');

// A source occurrence is a discovery lead. Dynamic controls require browser evidence.
export function discoverControls(file, source) {
  const occurrences = new Map();
  const controls = [];
  const re = /<(button|form|select|input)\b([^>]*)>/gi;
  for (const match of source.matchAll(re)) {
    const tag = match[1].toLowerCase();
    const attrs = match[2];
    const attr = (key) => attrs.match(new RegExp('(?:^|\\s)' + key + '=["\x27]([^"\x27]*)["\x27]', 'i'))?.[1] ?? null;
    const domId = attr('id');
    const name = attr('name');
    const type = attr('type') ?? tag;
    const signature = JSON.stringify([tag, domId, name, type, attrs.trim()]);
    const occurrence = (occurrences.get(signature) ?? 0) + 1;
    occurrences.set(signature, occurrence);
    const controlId = 'CTRL-' + hash(JSON.stringify([file, signature, occurrence])).slice(0, 16);
    controls.push({ controlId, file, line: source.slice(0, match.index).split('\n').length,
      tag, type, domId, name, verificationState: 'DISCOVERED', evidence: null });
  }
  return controls;
}

export async function generateControlMatrix() {
  const files = (await readdir(assetsDir)).filter((f) => f.endsWith('.mjs')).sort();
  const controls = [];
  const sourceHashes = {};
  for (const file of files) {
    const source = normalizeText(await readFile(resolve(assetsDir, file), 'utf8'));
    sourceHashes[file] = hash(source);
    controls.push(...discoverControls(file, source));
  }
  // Evidence must come from an actual interaction harness. Missing, stale, or
  // malformed evidence leaves the control unverified.
  let records = [];
  try {
    records = JSON.parse(await readFile(evidencePath, 'utf8'));
    if (!Array.isArray(records)) throw new Error('Control evidence must be an array');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const byId = new Map(controls.map((c) => [c.controlId, c]));
  const observations = [];
  for (const record of records) {
    const control = byId.get(record.controlId);
    const validSurface=record.interactionMode==='synthetic-dom'
      ? record.theme===null && record.viewportWidth===null
      : ['light','dark'].includes(record.theme) && Number.isInteger(record.viewportWidth);
    if (!control || record.sourceHash !== sourceHashes[control.file] ||
        !['admin', 'operations', 'rep'].includes(record.role) ||
        !validSurface ||
        typeof record.expected !== 'string' || !record.expected ||
        typeof record.actual !== 'string' || !record.actual ||
        !['EFFECT_VERIFIED', 'FAILED', 'BLOCKED'].includes(record.state) ||
        typeof record.artifact !== 'string') continue;
    const artifact = resolve(evidenceDir, record.artifact);
    const rel = relative(evidenceDir, artifact);
    if (!rel || rel.startsWith('..' + sep) || rel === '..' || /^[A-Za-z]:/.test(rel)) continue;
    const bytes = await readFile(artifact).catch(() => null);
    const artifactHash=bytes && (record.interactionMode==='synthetic-dom'
      ? hash(normalizeText(bytes.toString('utf8'))) : hash(bytes));
    if (!bytes || artifactHash !== record.artifactSha256) continue;
    observations.push(record);
  }
  for (const control of controls) {
    const matching = observations.filter((r) => r.controlId === control.controlId);
    if (matching.length) {
      control.evidence = matching;
      control.verificationState = matching.some((r) => r.state === 'FAILED') ? 'FAILED'
        : matching.some((r) => r.state === 'EFFECT_VERIFIED') ? 'EFFECT_OBSERVED' : 'BLOCKED';
    }
  }
  const count = (state) => controls.filter((c) => c.verificationState === state).length;
  const result = { generatedAt: new Date().toISOString(), totalDiscovered: controls.length,
    effectObserved: count('EFFECT_OBSERVED'), failed: count('FAILED'), blocked: count('BLOCKED'),
    discoveredOnly: count('DISCOVERED'), sourceHashes, controls,
    note: 'Static discovery is incomplete for dynamic controls. Observed effects cover only the recorded role, theme and viewport.' };
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(outPath, JSON.stringify(result, null, 2) + '\n', 'utf8');
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await generateControlMatrix();
  console.log('Discovered', result.totalDiscovered, 'effect observed', result.effectObserved);
}
