import '../scripts/offline-test-guard.cjs';
import { run } from 'node:test';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const system = fileURLToPath(new URL('..', import.meta.url));
const files = [
  'test/acceptance/r18-file-transfer-ui.test.mjs',
  'test/acceptance/phase13-sync-and-recovery.test.mjs',
  'test/files/offline-transfer-recovery.test.mjs',
  'test/api/file-transfers.test.mjs',
  'test/db/schema-draft.test.mjs'
];
const lines = [];
let failed = false;
for await (const event of run({ files: files.map(path => resolve(system, path)), isolation: 'none', concurrency: 1 })) {
  if (event.type === 'test:pass' || event.type === 'test:fail') {
    lines.push((event.type === 'test:pass' ? 'PASS ' : 'FAIL ') + event.data.name);
    if (event.type === 'test:fail') failed = true;
  }
  if (event.type === 'test:summary' && event.data.file == null) {
    lines.push('SUMMARY ' + JSON.stringify(event.data.counts));
    if (!event.data.success) failed = true;
  }
}
const log = lines.join('\n') + '\n';
if (failed) throw new Error(log);
if (!process.argv.includes('--check-only')) {
  await writeFile(resolve(system, '../.madar-development/completion/evidence/local-r18-offline-transfer.log'), log);
}
process.stdout.write(log);
