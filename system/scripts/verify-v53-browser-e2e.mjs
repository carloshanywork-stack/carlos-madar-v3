import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';

/**
 * MADAR V3 — V5.3 Socket-Free Isolated Browser E2E Verification
 * Zero servers, zero listening sockets, zero localhost, zero external requests.
 * All assets fulfilled from `.artifacts/vercel-preview` over intercepted https://preview.invalid.
 */
const root = resolve('.artifacts/vercel-preview');
const origin = 'https://preview.invalid';
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PREVIEW_BROWSER_CHANNEL ? { channel: process.env.PREVIEW_BROWSER_CHANNEL } : {})
});
const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const errors = [];
const blocked = [];

await context.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  if (url.origin !== origin || url.pathname.startsWith('/api/')) {
    blocked.push(url.origin + url.pathname);
    return route.abort();
  }
  const isAsset = Boolean(extname(url.pathname));
  const file = resolve(root, '.' + (!isAsset || url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(root + sep)) return route.abort();
  try {
    const body = await readFile(file);
    const contentType = {
      '.html': 'text/html; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.woff2': 'font/woff2'
    }[extname(file)] || 'application/octet-stream';
    return route.fulfill({ status: 200, body, contentType });
  } catch {
    return route.fulfill({ status: 404, body: 'Not found' });
  }
});

const verifiedControls = [];
const record = (name) => verifiedControls.push(name);

try {
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE: ${msg.text()}`); });

  // 1. Admin lands on Command Center — verify D052 KPI card & D018 thresholds
  await page.goto(origin, { waitUntil: 'networkidle' });
  await page.locator('#preview-banner').waitFor();
  await page.locator('[data-cc-widget="summary"]').waitFor();
  const summaryText = await page.locator('[data-cc-widget="summary"]').innerText();
  assert.ok(summaryText.includes('D052'), 'Command center summary must render D052 workshop KPI card');
  assert.ok(summaryText.includes('7/14/30'), 'Command center must render configurable debt alert thresholds');
  record('admin:overview:d052-kpi-card');

  // 2. Global search dropdown (D123) for admin
  await page.locator('#topbar-search').fill('INV-');
  await page.locator('#topbar-search').press('Enter');
  await page.locator('.global-search-dropdown .search-hit').first().waitFor({ timeout: 5000 });
  const hitsText = await page.locator('.global-search-dropdown').innerText();
  assert.ok(hitsText.includes('INV-'), 'Admin global search must return matching invoice');
  record('admin:topbar:global-search-dropdown');

  // 3. Open V5.3 integrated workflows panel inside Workshop hub
  await page.locator('#directory-nav button').filter({ hasText: 'الورشة والإنتاج' }).click();
  await page.locator('#hub-tabs button').filter({ hasText: 'مسارات V5 المتكاملة' }).click();
  await page.locator('#v5-workflows-root').waitFor();
  record('admin:nav:v5-workflows');

  // 4. Multi-product & multi-material unifiedPricing + D061 autosave + restore across reload
  await page.locator('#v5-add-product').click();
  assert.equal(await page.locator('.v5-product-card').count(), 2);
  await page.locator('[data-add-mat="0"]').click();
  assert.equal(await page.locator('[data-mats-wrap="0"] .v5-mat-row').count(), 2);
  await page.locator('#v5-calc-unified').click();
  await page.waitForFunction(() => (document.querySelector('#v5-unified-result')?.textContent || '').includes('صافي قبل الضريبة'));
  record('admin:v5:pricing-multi-product-multi-material-calc');

  await page.locator('#v5-autosave-draft').click();
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#v5-workflows-root').waitFor();
  await page.locator('#v5-restore-draft').click();
  assert.equal(await page.locator('.v5-product-card').count(), 2, 'D061 restore must bring back both products after reload');
  record('admin:v5:d061-autosave-restore-after-reload');

  // 5. Inventory Revaluation tab (D004/005/021)
  await page.locator('[data-v5-tab="reval"]').click();
  await page.locator('#v5-reval-form [name="materialId"]').fill('mat-acr-5');
  await page.locator('#v5-reval-form [name="newPriceEgp"]').fill('1400');
  await page.locator('#v5-reval-form [name="origCostEgp"]').fill('500');
  await page.locator('#v5-reval-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body table')?.textContent || '').includes('mat-acr-5'));
  record('admin:v5:inventory-revaluation');

  // 6. Material Shortages tab (D046/090) — admin sees cost column
  await page.locator('[data-v5-tab="shortages"]').click();
  await page.locator('#v5-shortage-form [name="materialId"]').fill('mat-mdf-18');
  await page.locator('#v5-shortage-form [name="shortageQuantity"]').fill('3');
  await page.locator('#v5-shortage-form [name="latestKnownEgp"]').fill('800');
  await page.locator('#v5-shortage-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body table')?.textContent || '').includes('estimated_last_known'));
  assert.ok((await page.locator('#v5-tab-body table').innerText()).includes('التكلفة المقدرة'));
  record('admin:v5:material-shortages-with-cost');

  // 7. Attendance CSV import, conflict creation & resolution, AND D006 salary correction
  await page.locator('[data-v5-tab="attendance"]').click();
  await page.locator('#v5-att-form [name="employeeId"]').fill('prev-emp-4');
  await page.locator('#v5-att-form [name="csvText"]').fill('prev-emp-4,2026-12-01,09:00,17:00');
  await page.locator('#v5-att-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('2026-12-01'));
  // Trigger conflict on same employee + date
  await page.locator('#v5-att-form [name="employeeId"]').fill('prev-emp-4');
  await page.locator('#v5-att-form [name="csvText"]').fill('prev-emp-4,2026-12-01,09:40,17:00');
  await page.locator('#v5-att-form button[type="submit"]').click();
  await page.locator('[data-res-conf$=":accepted_imported"]').first().waitFor();
  await page.locator('[data-res-conf$=":accepted_imported"]').first().click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('accepted_imported'));
  record('admin:v5:attendance-csv-conflict-resolve');

  await page.locator('#v5-salary-corr-form [name="employeeId"]').fill('prev-emp-4');
  await page.locator('#v5-salary-corr-form [name="direction"]').selectOption('credit');
  await page.locator('#v5-salary-corr-form [name="amountEgp"]').fill('250');
  await page.locator('#v5-salary-corr-form [name="reason"]').fill('فرق ساعات إضافية موثق');
  await page.locator('#v5-salary-corr-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('250.00'));
  record('admin:v5:d006-salary-correction');

  // 8. Defects tab (D017/D028/D097) — create & decide replacement with cost
  await page.locator('[data-v5-tab="defects"]').click();
  await page.locator('#v5-defect-form [name="workshopOrderId"]').fill('wo-101');
  await page.locator('#v5-defect-form [name="productLabel"]').fill('لوح أكريليك مكسور');
  await page.locator('#v5-defect-form [name="reason"]').fill('كسر أثناء النقل');
  await page.locator('#v5-defect-form button[type="submit"]').click();
  await page.locator('[data-dec-def]').first().waitFor();
  await page.locator('[data-def-kind]').first().selectOption('replacement');
  await page.locator('[data-def-cost]').first().fill('400');
  await page.locator('[data-dec-def]').first().click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body table')?.textContent || '').includes('replacement'));
  record('admin:v5:defect-case-decide-replacement');

  // 9. Merge tab — duplicate scan & phone history lookup (D063/D064)
  await page.locator('[data-v5-tab="merge"]').click();
  await page.locator('#v5-scan-dups').click();
  await page.locator('#v5-phone-hist-form [name="clientId"]').fill('c-1001');
  await page.locator('#v5-phone-hist-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-phone-hist-box')?.textContent || '').includes('01012345678'));
  record('admin:v5:client-dups-and-phone-history');

  // 10. Table column prefs (D122) — hide `dueDate` on `invoices`, verify real table hides it!
  await page.locator('[data-v5-tab="prefs"]').click();
  await page.locator('#v5-prefs-form [name="tableKey"]').selectOption('invoices');
  await page.locator('#v5-prefs-form [name="columns"]').fill('displayNumber,client,status,total,actions');
  await page.locator('#v5-prefs-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('invoices'));
  await page.locator('#directory-nav button').filter({ hasText: 'المبيعات' }).click();
  await page.locator('#hub-tabs button').filter({ hasText: 'الفواتير والتحصيل' }).click();
  await page.locator('[data-pref-table="invoices"]').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-pref-table="invoices"] th[data-col-key="dueDate"]')?.classList.contains('is-col-hidden'));
  assert.equal(await page.locator('[data-pref-table="invoices"] th[data-col-key="total"]').evaluate((el) => el.classList.contains('is-col-hidden')), false);
  record('admin:v5:d122-invoices-column-prefs-applied');

  // 11. Light & Dark theme + 4 viewports (390, 768, 1366, 1920)
  for (const width of [390, 768, 1366, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(100);
    const hasRoot = await page.locator('#app').count();
    assert.equal(hasRoot, 1, `App root missing at width ${width}`);
  }
  await page.setViewportSize({ width: 1366, height: 900 });
  const themeBtn = page.locator('#theme-toggle');
  if (await themeBtn.count()) {
    await themeBtn.click();
    await page.waitForTimeout(100);
    record('admin:theme-toggle');
  }
  record('admin:responsive-4-viewports');

  // 12. Role Isolation: switch to `operations` — forbidden tabs & cost columns MUST be hidden
  await page.locator('#preview-role-switch').selectOption('operations');
  await page.waitForLoadState('networkidle');
  await page.locator('#hub-tabs button').filter({ hasText: 'مسارات V5 المتكاملة' }).click();
  await page.locator('#v5-workflows-root').waitFor();
  assert.equal(await page.locator('[data-v5-tab="pricing"]').count(), 0);
  assert.equal(await page.locator('[data-v5-tab="reval"]').count(), 0);
  assert.equal(await page.locator('[data-v5-tab="refunds"]').count(), 0);
  assert.equal(await page.locator('[data-v5-tab="attendance"]').count(), 0);
  assert.equal(await page.locator('[data-v5-tab="merge"]').count(), 0);
  assert.equal((await page.locator('#v5-tab-body table').innerText()).includes('التكلفة المقدرة'), false, 'operations must NOT see shortage cost column');
  record('operations:role-isolation-verified');

  // 13. Role Isolation: switch to `rep` — web shell MUST be denied
  await page.locator('#preview-role-switch').selectOption('rep');
  await page.waitForLoadState('networkidle');
  const repText = await page.locator('#app').innerText();
  assert.ok(repText.includes('أندرويد') || repText.includes('تطبيق MADAR'), 'rep must be denied web shell');
  record('rep:web-shell-denied');

  assert.equal(errors.length, 0, `Browser errors detected:\n${errors.join('\n')}`);
  assert.equal(blocked.length, 0, `Unexpected external/live API requests:\n${blocked.join('\n')}`);
  console.log(`PASS verify-v53-browser-e2e.mjs — ${verifiedControls.length} interactive flows verified, 0 errors, 0 external requests`);
  console.log(verifiedControls.map((c) => `  - ${c}`).join('\n'));
} finally {
  await browser.close();
}
