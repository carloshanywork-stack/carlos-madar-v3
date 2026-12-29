import { spawnSync } from 'node:child_process';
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
const run = spawnSync(process.execPath, ['--require','./scripts/offline-test-guard.cjs',
  '--test','--test-concurrency=1', ...files], { cwd: system, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stdout + '\n' + run.stderr);
const log = (run.stdout + '\n' + run.stderr).trimEnd().replaceAll('\r\n','\n') + '\n';
await writeFile(resolve(system, '../.madar-development/completion/evidence/local-r18-offline-transfer.log'), log);
process.stdout.write(log);
