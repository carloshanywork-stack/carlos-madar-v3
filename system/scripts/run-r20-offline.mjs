import '../scripts/offline-test-guard.cjs';
import { run } from 'node:test';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const files = [
  'test/acceptance/r20-pricing-guards.test.mjs',
  'test/workshop/pricing-calculator.test.mjs',
  'test/workshop/quote-pricing-service.test.mjs',
  'test/acceptance/r19-offline-guard.test.mjs',
  'test/acceptance/r19-draft-queue-recovery.test.mjs',
  'test/web/quote-draft-recovery.test.mjs',
  'test/sync/local-queue.test.mjs',
  'test/web/command-center-interaction.test.mjs',
  'test/web/quotation-pricing-interaction.test.mjs',
  'test/web/account-mapping-review.test.mjs',
  'test/web/workshop-issue-interaction.test.mjs',
  'test/web/r19-visual-contract.test.mjs',
  'test/acceptance/control-discovery.test.mjs',
  'test/acceptance/r18-file-transfer-ui.test.mjs'
].map(path => fileURLToPath(new URL('../' + path, import.meta.url)));
const lines = [];
let failed = false;
for await (const event of run({ files, isolation: 'none', concurrency: 1 })) {
  if (event.type === 'test:pass' || event.type === 'test:fail') {
    const line = (event.type === 'test:pass' ? 'PASS ' : 'FAIL ') + event.data.name;
    lines.push(line);
    if (event.type === 'test:fail') { failed = true; lines.push(String(event.data.details?.error?.stack ?? '')); }
  }
  if (event.type === 'test:summary' && event.data.file == null) {
    lines.push('SUMMARY ' + JSON.stringify(event.data.counts));
    if (!event.data.success) failed = true;
  }
}
const log = lines.join('\n') + '\n';
process.stdout.write(log);
if (failed) process.exitCode = 1;
else await writeFile(new URL('../../.madar-development/completion/evidence/local-r20-offline.log', import.meta.url), log);
