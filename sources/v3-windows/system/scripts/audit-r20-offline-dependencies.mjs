import { readFile, writeFile, stat } from 'node:fs/promises';
import { dirname, resolve, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const roots = [
  'test/acceptance/r20-pricing-guards.test.mjs',
  'test/workshop/pricing-calculator.test.mjs', 'test/workshop/quote-pricing-service.test.mjs',
  'test/acceptance/r19-offline-guard.test.mjs', 'test/acceptance/r19-draft-queue-recovery.test.mjs',
  'test/web/quote-draft-recovery.test.mjs', 'test/sync/local-queue.test.mjs',
  'test/web/command-center-interaction.test.mjs', 'test/web/quotation-pricing-interaction.test.mjs',
  'test/web/account-mapping-review.test.mjs',
  'test/web/workshop-issue-interaction.test.mjs', 'test/acceptance/control-discovery.test.mjs',
  'test/web/r19-visual-contract.test.mjs',
  'test/acceptance/r18-file-transfer-ui.test.mjs'
];
const intentional = new Set(['scripts/offline-test-guard.cjs','test/acceptance/r19-offline-guard.test.mjs']);
const visited = new Set(), packages = new Set(), forbidden = [], unresolved = [], guardedRuntimeImports = [];
const startupOnly = new Set(['../../src/db/local-runtime-database.mjs','../../src/db/postgres-transaction-adapter.mjs',
  '../../src/files/windows-dpapi-file-key-provider.mjs','../../src/files/windows-defender-amsi-scanner.mjs',
  '../../src/files/encrypted-local-file-store.mjs','../../src/files/encrypted-transfer-staging-store.mjs']);
async function visit(path) {
  const name = relative(root, path).replaceAll('\\', '/');
  if (visited.has(name)) return;
  if (name.startsWith('..')) { unresolved.push(name); return; }
  visited.add(name);
  const source = await readFile(path, 'utf8');
  const re = /(?:\b(?:import|export)\s+(?:[^;'"]*?\sfrom\s*)?|\bimport\s*\(\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(re)) {
    const spec = match[1];
    const dynamic = /^import\s*\(/.test(match[0]);
    if (name === 'apps/api/server.mjs' && dynamic && startupOnly.has(spec)) {
      guardedRuntimeImports.push({ file: name, spec, reason: 'Explicit server startup path, unused by in-process handlers' });
      continue;
    }
    if (/^(?:node:)?(?:child_process|cluster|worker_threads|net|tls|http|https|http2|dgram|dns)(?:\/|$)/.test(spec)) {
      if (name === 'apps/api/server.mjs' && ['node:http','node:net'].includes(spec)) {
        guardedRuntimeImports.push({ file: name, spec, reason: 'createServer and isIP imports; listen and connections blocked by guard' });
      } else if (!intentional.has(name)) forbidden.push({ file: name, spec });
    }
    if (!spec.startsWith('.')) {
      if (!spec.startsWith('node:')) packages.add(spec);
      continue;
    }
    const target = resolve(dirname(path), spec);
    if (!['.mjs','.cjs','.js'].includes(extname(target))) continue;
    try { if ((await stat(target)).isFile()) await visit(target); }
    catch (error) { if (error.code === 'ENOENT') unresolved.push({ file: name, spec }); else throw error; }
  }
}
for (const path of roots) await visit(resolve(root, path));
const report = { method: 'Static literal imports in project files; package internals and computed imports require separate review.',
  roots, projectModules: visited.size, packages: [...packages].sort(), guardedRuntimeImports, forbidden, unresolved };
console.log(JSON.stringify(report, null, 2));
if (forbidden.length || unresolved.length) process.exitCode = 1;
else await writeFile(new URL('../../.madar-development/completion/evidence/r20-dependency-audit.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
