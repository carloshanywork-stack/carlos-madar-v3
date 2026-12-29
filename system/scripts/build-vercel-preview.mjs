import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = resolve(root, 'apps/web');
const src = resolve(root, 'src');
const previewName = process.env.MADAR_PREVIEW_NAME;
if (previewName && !/^[a-z0-9-]+$/.test(previewName)) throw new Error('Invalid local preview name');
const output = resolve(root, '.artifacts', previewName || 'vercel-preview');

// Named verification outputs are created separately and never replace existing work.
if (previewName) {
  await mkdir(resolve(root, '.artifacts'), { recursive: true });
  await mkdir(output);
} else {
  await rm(output, { recursive: true, force: true });
}
await mkdir(resolve(output, 'assets/fonts'), { recursive: true });
await mkdir(resolve(output, 'assets/policy/core'), { recursive: true });
await mkdir(resolve(output, 'assets/policy/workshop'), { recursive: true });
await mkdir(resolve(output, 'assets/policy/finance'), { recursive: true });

// 1. Copy every web asset (including navigation.mjs and preview-mode.css)
const webAssets = [
  'index.html',
  'assets/app.css',
  'assets/app.mjs',
  'assets/navigation.mjs',
  'assets/gps-track-presentation.mjs',
  'assets/command-source-status.mjs',
  'assets/supervisor-map.mjs',
  'assets/v2-screens.mjs',
  'assets/erp-panels.mjs',
  'assets/v5-workflows.mjs',
  'assets/quote-draft-recovery.mjs',
  'assets/preview-contracts.mjs',
  'assets/preview-workshop.mjs',
  'assets/preview-mode.css',
  'assets/favicon.svg'
];
for (const file of webAssets) {
  await copyFile(resolve(web, file), resolve(output, file));
}
await copyFile(resolve(web, 'assets/favicon.svg'), resolve(output, 'favicon.ico'));
for (const font of await readdir(resolve(web, 'assets/fonts'))) {
  if (font.endsWith('.woff2')) {
    await copyFile(resolve(web, 'assets/fonts', font), resolve(output, 'assets/fonts', font));
  }
}

// 2. Copy REAL pure calculation engines (zero duplication, browser-safe ES modules)
await copyFile(resolve(src, 'core/api-errors.mjs'), resolve(output, 'assets/policy/core/api-errors.mjs'));
await copyFile(resolve(src, 'finance/account-mapping-policy.mjs'), resolve(output, 'assets/policy/finance/account-mapping-policy.mjs'));
// The KPI module imports the same browser-safe API error definition.
await mkdir(resolve(output, 'assets/policy/dashboard'), { recursive: true });
await copyFile(resolve(src, 'dashboard/workshop-target-kpi.mjs'), resolve(output, 'assets/policy/dashboard/workshop-target-kpi.mjs'));
await copyFile(resolve(src, 'workshop/owner-policy-v2.mjs'), resolve(output, 'assets/policy/workshop/owner-policy-v2.mjs'));
await copyFile(resolve(src, 'workshop/mixed-sheet-allocation.mjs'), resolve(output, 'assets/policy/workshop/mixed-sheet-allocation.mjs'));
await copyFile(resolve(src, 'workshop/rectangular-remainders.mjs'), resolve(output, 'assets/policy/workshop/rectangular-remainders.mjs'));
await copyFile(resolve(src, 'workshop/packaging-calculator.mjs'), resolve(output, 'assets/policy/workshop/packaging-calculator.mjs'));
await copyFile(resolve(src, 'workshop/unified-pricing-engine.mjs'), resolve(output, 'assets/policy/workshop/unified-pricing-engine.mjs'));
await copyFile(resolve(src, 'workshop/sheet-quote-pricing.mjs'), resolve(output, 'assets/policy/workshop/sheet-quote-pricing.mjs'));

// 3. Inject Preview Mode stylesheet + banner + localStorage-backed shim into index.html
const htmlPath = resolve(output, 'index.html');
let html = await readFile(htmlPath, 'utf8');
html = html.replace('<meta charset="utf-8">', `<meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="connect-src 'none'; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'">`);
html = html.replace(
  '<link rel="stylesheet" href="/assets/app.css">',
  '<link rel="stylesheet" href="/assets/app.css">\n    <link rel="stylesheet" href="/assets/preview-mode.css">'
);
html = html.replace(
  '<body>',
  '<body class="has-preview-banner">'
);
const previewHeader = `    <aside id="preview-banner" role="status" dir="rtl" aria-label="وضع المعاينة التجريبية">
      <div class="preview-meta">
        <span class="preview-pill">● وضع المعاينة التجريبية (Preview Mode)</span>
        <span class="preview-desc">بيانات صناعية محفوظة بالمتصفح فقط. بعض العمليات والملفات غير متاحة ويظهر تنبيه قبل تنفيذها.</span>
      </div>
      <div class="preview-controls">
        <label class="preview-role-label" for="preview-role-switch">الدور التجريبي:</label>
        <select id="preview-role-switch" class="preview-role-select" aria-label="اختيار الدور التجريبي">
          <option value="admin">مالك (Administrator)</option>
          <option value="operations">مسؤول ورشة (Workshop Supervisor)</option>
          <option value="rep">مندوب ميداني (Representative)</option>
        </select>
        <button id="preview-reset-btn" class="preview-reset-btn" type="button">إعادة البيانات الأصلية</button>
      </div>
    </aside>`;
const updatedHtml = html.replace(
  '    <script type="module" src="/assets/app.mjs"></script>',
  `    <script type="module" src="/assets/preview-shim.mjs"></script>\n    <script type="module" src="/assets/app.mjs"></script>`
).replace(
  '<body class="has-preview-banner">',
  `<body class="has-preview-banner">\n${previewHeader}`
);
if (updatedHtml === html) throw new Error('Could not inject preview banner and shim into index.html.');
await writeFile(htmlPath, updatedHtml);

await writeFile(resolve(output, 'README.txt'), [
  'MADAR V3 — Isolated Preview Mode (Vercel Preview)',
  'This deployment is a 100% browser-local synthetic preview.',
  'It reuses the real web shell (system/apps/web) and the real owner-policy-v2.mjs calculation engine.',
  'There is NO connection to any backend API, Ubuntu server, database, MADAR V2, or production environment.',
  'All interactive changes persist strictly in your browser localStorage and can be reset at any time.',
  ''
].join('\n'));

const previewShim = await readFile(resolve(web, 'assets/preview-shim.mjs'), 'utf8');

await writeFile(resolve(output, 'assets/preview-shim.mjs'), previewShim);
console.log(`Built isolated MADAR V3 Preview Mode at ${output}`);
