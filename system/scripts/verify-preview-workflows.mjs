import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';

// Run after build-vercel-preview.mjs. All requests are fulfilled from local files.
const root = resolve('.artifacts', process.env.MADAR_PREVIEW_NAME || 'vercel-preview');
const origin = 'https://preview.invalid';
const browser = await chromium.launch({ headless: true,
  args: ['--disable-background-networking','--disable-component-update','--disable-sync','--disable-breakpad','--host-resolver-rules=MAP * ~NOTFOUND'],
  ...(process.env.PREVIEW_BROWSER_CHANNEL ? { channel: process.env.PREVIEW_BROWSER_CHANNEL } : {}) });
const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const errors = [];
const blocked = [];
await context.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  if (url.origin !== origin || url.pathname.startsWith('/api/')) {
    blocked.push(url.origin + url.pathname);
    return route.abort();
  }
  const file = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(root + sep)) return route.abort();
  try {
    const body = await readFile(file);
    const contentType = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[extname(file)] || 'application/octet-stream';
    return route.fulfill({ status: 200, body, contentType });
  } catch { return route.fulfill({ status: 404, body: 'Not found' }); }
});
try {
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(origin, { waitUntil: 'networkidle' });
  await page.locator('#preview-banner').waitFor();
  const nav = (text) => page.locator('#directory-nav button').filter({ hasText: text }).click();
  await nav('المبيعات');
  await page.locator('[data-qt-approve]').first().click();
  await page.locator('.modal-card [name=depositEgp]').fill('2000');
  await page.locator('.modal-card button[type=submit]').click();
  await page.locator('.modal-card').waitFor({ state: 'hidden' });
  await page.locator('#hub-tabs button').filter({ hasText: 'الفواتير والتحصيل' }).click();
  await page.locator('[data-inv-pay]').first().waitFor();
  assert.ok((await page.locator('#main-content').innerText()).includes('عرض QT-2026-101'));
  await page.locator('[data-inv-pay]').first().click();
  await page.locator('.modal-card [name=amountEgp]').fill('1000');
  assert.equal(await page.locator('.modal-card [name=allocation-0]').inputValue(), '0');
  await page.locator('.modal-card [name=allocation-0]').fill('1000');
  await page.locator('.modal-card button[type=submit]').click();
  await page.locator('.modal-card').waitFor({ state: 'hidden' });
  await page.locator('#main-content').getByText('3,500.00 ج.م', { exact: true }).first().waitFor();
  await nav('الورشة والإنتاج');
  await page.locator('#main-content').getByText('WO-2026-105', { exact: true }).first().waitFor();
  await nav('الصيانة الميدانية');
  await page.locator('#cycle-month').fill('2027-01');
  await page.locator('#cycle-create').click();
  await page.locator('[data-cycle-publish]').first().click();
  await page.locator('[data-trip-order]').first().waitFor();
  await nav('المبيعات');
  await page.locator('#qt-new').click();
  await page.locator('#qt-sheet-toggle').click();
  await page.locator('[data-sheet-material]').first().selectOption('mat-acr-5');
  await page.locator('#qt-sheet-add').click();
  await page.locator('[data-sheet-material]').nth(1).selectOption('mat-mdf-18');
  for (const row of await page.locator('[data-sheet-row]').all()) {
    await row.locator('[data-sheet-field=partWidthMm]').fill('610');
    await row.locator('[data-sheet-field=partLengthMm]').fill('610');
  }
  await page.locator('.modal-card [name=displayNumber]').fill('QT-MULTI-TEST');
  await page.locator('#qt-sheet-tax').fill('14');
  await page.locator('[data-qt-row] [data-field=desc]').fill('برواز متعدد الخامات');
  await page.locator('[data-qt-row] [data-field=qty]').fill('5');
  await page.locator('#qt-sheet-calculate').click();
  await page.locator('#qt-sheet-result').getByText('قطعة/لوح', { exact: false }).first().waitFor();
  await page.locator('#qt-sheet-result').getByText('تطبيق معامل المستهدف وإعادة الحساب').click();
  await page.locator('#qt-sheet-result').getByText('قطعة/لوح', { exact: false }).first().waitFor();
  assert.equal(await page.locator('#qt-sheet-mult').inputValue(), '1.5');
  assert.ok(Number(await page.locator('[data-qt-row] [data-field=price]').inputValue()) > 0);
  await page.locator('.modal-card button[type=submit]').click();
  await page.locator('.modal-card').waitFor({ state: 'hidden' });
  await page.locator('#main-content').getByText('QT-MULTI-TEST', { exact: true }).first().waitFor();
  await page.locator('[data-qt-sheet-view]').first().click();
  await page.locator('.modal-card').getByText('تفاصيل حساب QT-MULTI-TEST').waitFor();
  await page.locator('.modal-card [data-close]').click();
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
  console.log('Preview workflows passed: deposit, invoice source, order numbering, manual allocation, maintenance cycle, multi-material quote.');
} finally {
  await browser.close();
}
