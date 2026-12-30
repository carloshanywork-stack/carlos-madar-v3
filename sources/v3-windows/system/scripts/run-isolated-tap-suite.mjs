import { spawn } from 'node:child_process';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { resolve, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Dynamically discovers every `test/**\/*.test.mjs` file, skips ONLY the 5 statically
 * audited socket/Postgres tests under V5.3 strict isolation, runs the rest with
 * `--test-concurrency=1 --test-reporter=tap`, and writes clean UTF-8 TAP evidence.
 */
const systemRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const testRoot = resolve(systemRoot, 'test');
const evidenceDir = resolve(systemRoot, '../.madar-development/completion/evidence');

const EXCLUDED = new Set([
  'test/api/live-demo-e2e.test.mjs',
  'test/safety/owned-loopback-server.test.mjs',
  'test/sync/cloud-buffer-drain.test.mjs',
  'test/sync/loopback-sync-transport.test.mjs',
  'test/db/local-runtime-bootstrap.test.mjs'
]);

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const full = resolve(dir, e.name);
    if (e.isDirectory()) files.push(...await walk(full));
    else if (e.isFile() && e.name.endsWith('.test.mjs')) files.push(full);
  }
  return files;
}

const allFiles = (await walk(testRoot))
  .map((f) => relative(systemRoot, f).replace(/\\/g, '/'))
  .sort();
const eligible = allFiles.filter((f) => !EXCLUDED.has(f));
const excludedFound = allFiles.filter((f) => EXCLUDED.has(f));

const batchIndex = process.argv[2] || 'all';
let selected = eligible;
if (batchIndex === '1') selected = eligible.slice(0, Math.ceil(eligible.length / 3));
else if (batchIndex === '2') selected = eligible.slice(Math.ceil(eligible.length / 3), Math.ceil((eligible.length * 2) / 3));
else if (batchIndex === '3') selected = eligible.slice(Math.ceil((eligible.length * 2) / 3));

console.log(`Discovered ${allFiles.length} total test files; eligible=${eligible.length}; excluded=${excludedFound.length}; running batch=${batchIndex} (${selected.length} files)`);

const outPath = resolve(evidenceDir, `v53-rerun-batch-${batchIndex}.tap`);
await mkdir(evidenceDir, { recursive: true });

const chunks = [];
const child = spawn(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', ...selected], {
  cwd: systemRoot,
  stdio: ['ignore', 'pipe', 'pipe']
});
child.stdout.on('data', (c) => chunks.push(c));
child.stderr.on('data', (c) => chunks.push(c));

const exitCode = await new Promise((res) => child.on('close', res));
const tapText = Buffer.concat(chunks).toString('utf8');
await writeFile(outPath, tapText, 'utf8');

const pick = (k) => {
  const m = [...tapText.matchAll(new RegExp(`^# ${k} (\\d+)`, 'gm'))].pop();
  return m ? Number(m[1]) : 0;
};
const summary = {
  batch: batchIndex,
  filesRun: selected.length,
  totalDiscovered: allFiles.length,
  excludedCount: excludedFound.length,
  tests: pick('tests'),
  pass: pick('pass'),
  fail: pick('fail'),
  cancelled: pick('cancelled'),
  skipped: pick('skipped'),
  todo: pick('todo'),
  exitCode,
  outPath
};
console.log(JSON.stringify(summary, null, 2));
if (exitCode !== 0 || summary.fail > 0) {
  const fails = tapText.split(/\r?\n/).filter((l) => l.startsWith('not ok '));
  console.log('FAILURES:\n' + fails.join('\n'));
}
process.exit(exitCode || 0);
