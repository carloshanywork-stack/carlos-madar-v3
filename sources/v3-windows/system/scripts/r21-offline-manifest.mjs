import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, resolve, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
const startupOnly = new Set(['../../src/db/local-runtime-database.mjs','../../src/db/postgres-transaction-adapter.mjs',
  '../../src/files/windows-dpapi-file-key-provider.mjs','../../src/files/windows-defender-amsi-scanner.mjs',
  '../../src/files/encrypted-local-file-store.mjs','../../src/files/encrypted-transfer-staging-store.mjs']);
const intentional = new Set(['scripts/offline-test-guard.cjs','test/acceptance/r19-offline-guard.test.mjs']);
const excludedGroups = new Set(['db','diagnostics','files','safety','system','erp','migration']);
const excludedFiles = new Set(['test/api/live-demo-e2e.test.mjs','test/sync/loopback-sync-transport.test.mjs',
  'test/sync/cloud-buffer-drain.test.mjs','test/sync/emergency-coordinator.test.mjs',
  'test/sync/phase3-sync-and-health.test.mjs']);
// These two were inspected explicitly. One uses an in-memory PassThrough and
// the other calls the already patched guard, which throws before launching.
const reviewedGuardFixtures = new Set(['test/acceptance/in-process-api-v5.test.mjs','test/acceptance/r19-offline-guard.test.mjs']);
const scopedTests = new Map([
  ['test/api/slice-03-zero-price-and-lifecycle.test.mjs', { pattern: '^(?!R15 multi-product UI journey)', excluded: 'R15 full PDF endpoint requires native Chromium; HTML and totals are tested separately.' }],
  ['test/payroll/payroll-admin.test.mjs', { pattern: '^(R14 payroll mapping review|zero net is approved|attendance calendar|excess advance blocks|employee exit holds|dated salary changes)', excluded: 'Payroll run lifecycle test invokes native PDF rendering.' }],
  ['test/workshop/extra-cost-and-direct-sale.test.mjs', { pattern: '^direct sales invoice quick-issue', excluded: 'Extra cost test invokes native PDF rendering.' }]
]);
const riskyRoot = /\b(?:mkdtemp|writeFile|writeFileSync|mkdir|mkdirSync|rmSync|unlink|spawn|spawnSync|execFile|execSync|createServer|createConnection)\s*\(|\.listen\s*\(|\b(?:tmpdir|homedir)\s*\(/;
const mutationImport = /import\s*\{[^}]*\b(?:rm|unlink|rename|copyFile|writeFile|mkdir|mkdtemp|truncate|appendFile|chmod)\b[^}]*\}\s*from\s*['"](?:node:)?fs(?:\/promises)?['"]/;
const nativeRender = /\b(?:render\w*Pdf|render\w*PDF|chromium\.launch)\s*\(|\.toFile\s*\(/;
const networkImport = /^(?:node:)?(?:child_process|cluster|worker_threads|net|tls|http|https|http2|dgram|dns)(?:\/|$)/;
const cache = new Map();
async function moduleInfo(path) {
  const name = relative(root, path).replaceAll('\\', '/');
  if (cache.has(name)) return cache.get(name);
  const source = await readFile(path, 'utf8');
  const info = { name, imports: [], unsafe: [] };
  cache.set(name, info);
  if (name.startsWith('test/helpers/') && riskyRoot.test(source)) info.unsafe.push('helper performs system or filesystem mutation');
  const re = /(?:\b(?:import|export)\s+(?:[^;'"]*?\sfrom\s*)?|\bimport\s*\(\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(re)) {
    const spec = match[1], dynamic = /^import\s*\(/.test(match[0]);
    if (name === 'apps/api/server.mjs' && dynamic && startupOnly.has(spec)) continue;
    if (networkImport.test(spec) && !intentional.has(name)
      && !(name === 'apps/api/server.mjs' && ['node:http','node:net'].includes(spec))) info.unsafe.push(spec);
    if (!spec.startsWith('.')) continue;
    const target = resolve(dirname(path), spec);
    if (!['.mjs','.cjs','.js'].includes(extname(target))) continue;
    const rel = relative(root, target).replaceAll('\\', '/');
    if (rel.startsWith('..')) { info.unsafe.push(spec); continue; }
    try { if ((await stat(target)).isFile()) info.imports.push(target); }
    catch (e) { if (e.code === 'ENOENT') info.unsafe.push('missing: ' + spec); else throw e; }
  }
  return info;
}
async function inspect(path, seen = new Set()) {
  const info = await moduleInfo(path);
  if (seen.has(info.name)) return [];
  seen.add(info.name);
  const reasons = info.unsafe.map(s => info.name + ' imports ' + s);
  for (const dep of info.imports) reasons.push(...await inspect(dep, seen));
  return reasons;
}
export async function selectOfflineTests() {
  const selected = [], excluded = [], scoped = [];
  const dirs = (await readdir(resolve(root, 'test'), { withFileTypes: true })).filter(d => d.isDirectory());
  for (const dir of dirs.sort((a,b) => a.name.localeCompare(b.name))) {
    for (const entry of (await readdir(resolve(root, 'test', dir.name))).filter(n => n.endsWith('.test.mjs')).sort()) {
      const file = `test/${dir.name}/${entry}`, path = resolve(root, file);
      let reasons = [];
      if (excludedGroups.has(dir.name)) reasons.push('System, native, filesystem or migration environment tests excluded from this in-process run.');
      else if (excludedFiles.has(file)) reasons.push('Requires a server, transport or external runtime.');
      else {
        const source = await readFile(path, 'utf8');
        if (!reviewedGuardFixtures.has(file) && (riskyRoot.test(source) || mutationImport.test(source) || (nativeRender.test(source) && !scopedTests.has(file))))
          reasons.push('Direct system, socket, native rendering or filesystem mutation in test source.');
        if (!reasons.length) reasons = await inspect(path);
      }
      if (reasons.length) excluded.push({ file, reasons: [...new Set(reasons)] });
      else if (scopedTests.has(file)) scoped.push({ file, ...scopedTests.get(file) });
      else selected.push(file);
    }
  }
  return { selected, scoped, excluded, reviewedModules: cache.size,
    limitation: 'Literal project imports only. Package internals, computed imports and native code are not statically proven safe. R19 guard remains active.' };
}
