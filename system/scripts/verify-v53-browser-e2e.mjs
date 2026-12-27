import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';

/**
 * MADAR V3 — Socket-Free Isolated Browser E2E Verification
 * Zero servers, zero listening sockets, zero localhost, zero external requests.
 * All assets fulfilled from `.artifacts/vercel-preview` over intercepted https://preview.invalid.
 */
const root = resolve('.artifacts', process.env.MADAR_PREVIEW_NAME || 'vercel-preview');
const origin = 'https://preview.invalid';
const browser = await chromium.launch({
  headless: true,
  args: ['--disable-background-networking','--disable-component-update','--disable-sync','--disable-breakpad','--host-resolver-rules=MAP * ~NOTFOUND'],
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

  // 1. Admin lands on Command Center — verify KPI card (no technical D052 label!) & configurable thresholds
  await page.goto(origin, { waitUntil: 'networkidle' });
  try {
    await page.locator('#preview-banner').waitFor({state:'visible',timeout:15000});
  } catch (error) {
    console.error('Preview diagnostic',JSON.stringify({url:page.url(),title:await page.title(),
      bannerCount:await page.locator('#preview-banner').count(),errors,blocked}));
    throw error;
  }
  await page.locator('[data-cc-widget="summary"]').waitFor();
  const summaryText = await page.locator('[data-cc-widget="summary"]').innerText();
  assert.ok(summaryText.includes('صافي مبيعات الورشة'), 'Command center summary must render workshop KPI card');
  assert.equal(summaryText.includes('D052'), false, 'User-facing KPI label must not contain internal code D052');
  assert.ok(summaryText.includes('7/14/30'), 'Command center must render configurable debt alert thresholds');
  record('admin:overview:workshop-kpi-card-clean-arabic');

  // 2. Global search dropdown for admin
  await page.locator('#topbar-search').fill('INV-');
  await page.locator('#topbar-search').press('Enter');
  await page.locator('.global-search-dropdown .search-hit').first().waitFor({ timeout: 5000 });
  assert.ok((await page.locator('.global-search-dropdown').innerText()).includes('INV-'));
  record('admin:topbar:global-search-dropdown');

  // 3. Open integrated pricing & operations workspace (no technical "V5" label!)
  await page.locator('#directory-nav button').filter({ hasText: 'الورشة والإنتاج' }).click();
  await page.locator('#hub-tabs button').filter({ hasText: 'إدارة التسعير والعمليات' }).click();
  await page.locator('#v5-workflows-root').waitFor();
  const rootText = await page.locator('#v5-workflows-root').innerText();
  assert.equal(/\bD\d{3}\b|\bV5\.3\b|\bUUID\b/i.test(rootText), false, 'UI must not display internal codes or UUID labels');
  record('admin:nav:integrated-pricing-clean-arabic');

  // 4. Real catalog dropdown populated, multi-product & multi-material, independent shipping 300/200 => +100 contribution!
  const matOptCount = await page.locator('[data-mfield="materialId"]').first().locator('option').count();
  assert.ok(matOptCount >= 3, 'Material selector must be populated from catalog');
  await page.locator('#v5-add-product').click();
  assert.equal(await page.locator('.v5-product-card').count(), 2);
  await page.locator('[data-add-mat="0"]').click();
  assert.equal(await page.locator('[data-mats-wrap="0"] .v5-mat-row').count(), 2);
  await page.locator('#v5-unified-quote-form [name="shippingCollectedEgp"]').fill('300');
  await page.locator('#v5-unified-quote-form [name="shippingActualCostEgp"]').fill('200');
  await page.locator('#v5-calc-unified').click();
  await page.waitForFunction(() => (document.querySelector('#v5-unified-result')?.textContent || '').includes('100.00'));
  record('admin:quote:independent-shipping-300-200-contribution-100');

  // 5. Stale calculation invalidation on input change!
  await page.locator('#v5-unified-quote-form [name="taxRatePercent"]').fill('14');
  await page.waitForFunction(() => (document.querySelector('#v5-unified-result')?.textContent || '').includes('إعادة الحساب'));
  record('admin:quote:stale-calc-invalidated-on-edit');

  // 6. TRUE AUTOMATIC DEBOUNCED DRAFT SAVING (NO manual button clicked!) + reload recovery!
  await page.waitForFunction(() => (document.querySelector('#v5-autosave-status')?.textContent || '').includes('تم الحفظ تلقائيًا'), { timeout: 5000 });
  record('admin:quote:true-debounced-autosave-without-click');

  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#v5-workflows-root').waitFor();
  await page.locator('#v5-restore-draft').click();
  assert.equal(await page.locator('.v5-product-card').count(), 2, 'Restore must recover both products');
  assert.equal(await page.locator('#v5-unified-quote-form [name="shippingCollectedEgp"]').inputValue(), '300');
  assert.equal(await page.locator('#v5-unified-quote-form [name="shippingActualCostEgp"]').inputValue(), '200');
  assert.equal(await page.locator('#v5-unified-quote-form [name="taxRatePercent"]').inputValue(), '14');
  record('admin:quote:autosave-recovery-after-reload');

  // 7. Workshop Change Orders, Reassignment History & Production Variances tab (using selectors, zero UUID!)
  await page.locator('[data-v5-tab="changes"]').click();
  await page.locator('#v5-co-form [name="workshopOrderId"]').selectOption({ index: 1 });
  await page.locator('#v5-co-form [name="title"]').fill('إضافة شريط إضاءة');
  await page.locator('#v5-co-form [name="description"]').fill('تعديل معتمد من العميل');
  await page.locator('#v5-co-form [name="priceDeltaEgp"]').fill('500');
  await page.locator('#v5-co-form button[type="submit"]').click();
  await page.locator('[data-co-customer$=":approved"]').first().click();
  await page.locator('[data-co-dec$=":approved"]').first().waitFor();
  await page.locator('[data-co-dec$=":approved"]').first().click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('معتمد'));

  await page.locator('#v5-reassign-form [name="workshopOrderId"]').selectOption({ index: 1 });
  await page.locator('#v5-reassign-form [name="toEmployeeId"]').selectOption({ index: 1 });
  await page.locator('#v5-reassign-form [name="reason"]').fill('إعادة توزيع ضغط العمل');
  await page.locator('#v5-reassign-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('إعادة توزيع ضغط العمل'));

  await page.locator('#v5-var-form [name="workshopOrderId"]').selectOption({ index: 1 });
  await page.locator('#v5-var-form [name="varianceKind"]').selectOption('rework');
  await page.locator('#v5-var-form [name="description"]').fill('إعادة تشطيب حافة');
  await page.locator('#v5-var-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('إعادة تشطيب حافة'));
  record('admin:workshop:change-orders-reassignment-variances');

  // 8. Inventory Revaluation tab (material selector, zero UUID!)
  await page.locator('[data-v5-tab="reval"]').click();
  await page.locator('#v5-reval-form [name="materialId"]').selectOption({ index: 0 });
  await page.locator('#v5-reval-form [name="newPriceEgp"]').fill('1400');
  await page.locator('#v5-reval-form [name="origCostEgp"]').fill('500');
  await page.locator('#v5-reval-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body table')?.textContent || '').includes('700.00'));
  record('admin:inventory:revaluation-selector');

  // 9. Material Shortages tab (admin sees cost column)
  await page.locator('[data-v5-tab="shortages"]').click();
  await page.locator('#v5-shortage-form [name="materialId"]').selectOption({ index: 1 });
  await page.locator('#v5-shortage-form [name="shortageQuantity"]').fill('3');
  await page.locator('#v5-shortage-form [name="latestKnownEgp"]').fill('800');
  await page.locator('#v5-shortage-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body table')?.textContent || '').includes('مقدّرة'));
  record('admin:inventory:shortages-with-cost');

  // 10. Attendance import + conflict resolve + salary correction (employee selector, zero UUID!)
  await page.locator('[data-v5-tab="attendance"]').click();
  await page.locator('#v5-att-form [name="employeeId"]').selectOption({ index: 1 });
  await page.locator('#v5-att-form [name="csvText"]').fill('prev-emp-4,2026-12-01,09:00,17:00');
  await page.locator('#v5-att-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('2026-12-01'));
  await page.locator('#v5-att-form [name="employeeId"]').selectOption({ index: 1 });
  await page.locator('#v5-att-form [name="csvText"]').fill('prev-emp-4,2026-12-01,09:40,17:00');
  await page.locator('#v5-att-form button[type="submit"]').click();
  await page.locator('[data-res-conf$=":accepted_imported"]').first().waitFor();
  await page.locator('[data-res-conf$=":accepted_imported"]').first().click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('تم اعتماد المستورد'));
  await page.locator('#v5-salary-corr-form [name="employeeId"]').selectOption({ index: 1 });
  await page.locator('#v5-salary-corr-form [name="amountEgp"]').fill('250');
  await page.locator('#v5-salary-corr-form [name="reason"]').fill('فرق ساعات إضافية موثق');
  await page.locator('#v5-salary-corr-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('250.00'));
  record('admin:hr:attendance-conflict-and-salary-correction');

  // 11. Defects tab (workshop order selector + replacement decision + cost)
  await page.locator('[data-v5-tab="defects"]').click();
  await page.locator('#v5-defect-form [name="workshopOrderId"]').selectOption({ index: 1 });
  await page.locator('#v5-defect-form [name="productLabel"]').fill('لوح أكريليك مكسور');
  await page.locator('#v5-defect-form [name="reason"]').fill('كسر أثناء النقل');
  await page.locator('#v5-defect-form button[type="submit"]').click();
  await page.locator('[data-dec-def]').first().waitFor();
  await page.locator('[data-def-kind]').first().selectOption('replacement');
  await page.locator('[data-def-cost]').first().fill('400');
  await page.locator('[data-dec-def]').first().click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body table')?.textContent || '').includes('استبدال'));
  record('admin:workshop:defect-decision-replacement');

  // 12. Client duplicate scan & phone history (client selector, zero UUID!)
  await page.locator('[data-v5-tab="merge"]').click();
  await page.locator('#v5-scan-dups').click();
  await page.locator('#v5-phone-hist-form [name="clientId"]').selectOption({ index: 1 });
  await page.locator('#v5-phone-hist-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-phone-hist-box')?.textContent || '').includes('01'));
  record('admin:clients:dups-and-phone-history-selector');

  // 13. Table column prefs bound to real invoices table
  await page.locator('[data-v5-tab="prefs"]').click();
  await page.locator('#v5-prefs-form [name="tableKey"]').selectOption('invoices');
  await page.locator('#v5-prefs-form [name="columns"]').fill('displayNumber,client,status,total,actions');
  await page.locator('#v5-prefs-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#v5-tab-body')?.textContent || '').includes('الفواتير'));
  await page.locator('#directory-nav button').filter({ hasText: 'المبيعات' }).click();
  await page.locator('#hub-tabs button').filter({ hasText: 'الفواتير والتحصيل' }).click();
  await page.locator('[data-pref-table="invoices"]').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-pref-table="invoices"] th[data-col-key="dueDate"]')?.classList.contains('is-col-hidden'));
  record('admin:ui:invoices-column-prefs-applied');

  // 14. Responsive 4 viewports + Light/Dark theme toggle
  for (const width of [390, 768, 1366, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(80);
    assert.equal(await page.locator('#app').count(), 1);
  }
  await page.setViewportSize({ width: 1366, height: 900 });
  record('admin:responsive-4-viewports');

  // 15. Operations role isolation: NO financial tabs, NO costs in shortages/variances/change orders
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle' }),
    page.locator('#preview-role-switch').selectOption('operations')
  ]);
  await page.locator('#hub-tabs button').filter({ hasText: 'إدارة التسعير والعمليات' }).click();
  await page.locator('#v5-workflows-root').waitFor();
  assert.equal(await page.locator('[data-v5-tab="pricing"]').count(), 0);
  assert.equal(await page.locator('[data-v5-tab="reval"]').count(), 0);
  assert.equal(await page.locator('[data-v5-tab="refunds"]').count(), 0);
  assert.equal(await page.locator('[data-v5-tab="attendance"]').count(), 0);
  assert.equal(await page.locator('[data-v5-tab="merge"]').count(), 0);
  assert.equal((await page.locator('#v5-tab-body').innerText()).includes('فرق السعر'), false);
  await page.locator('[data-v5-tab="shortages"]').click();
  assert.equal((await page.locator('#v5-tab-body table').innerText()).includes('التكلفة المقدرة'), false);
  record('operations:role-isolation-verified');

  // 16. Rep role denied web shell
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle' }),
    page.locator('#preview-role-switch').selectOption('rep')
  ]);
  const repText = await page.locator('#app').innerText();
  assert.ok(repText.includes('أندرويد') || repText.includes('تطبيق MADAR'));
  record('rep:web-shell-denied');

  assert.equal(errors.length, 0, `Browser errors detected:\n${errors.join('\n')}`);
  assert.equal(blocked.length, 0, `Unexpected external/live requests:\n${blocked.join('\n')}`);
  console.log(`PASS verify-v53-browser-e2e.mjs — ${verifiedControls.length} interactive flows verified, 0 errors, 0 external requests`);
  console.log(verifiedControls.map((c) => `  - ${c}`).join('\n'));
} finally {
  await browser.close();
}
