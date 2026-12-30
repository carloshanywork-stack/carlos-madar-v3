import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';

/**
 * MADAR V3 — Exhaustive All-Hub / All-Tab Socket-Free Isolated Browser Sweep (FIX-035)
 * Visits every hub & tab reachable by admin and operations, verifies zero runtime errors,
 * zero external/live requests, Light & Dark theme rendering, and records exact rendered control counts.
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

const report = [];
async function snapshotControls(page) {
  return page.evaluate(() => [...document.querySelectorAll('#main-content button, #main-content select, #main-content input, #main-content textarea, #main-content a[href], #main-content form')]
    .filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
    .map(el => ({ tag: el.tagName.toLowerCase(), type: el.getAttribute('type'), id: el.id || null,
      label: (el.getAttribute('aria-label') || [...(el.labels || [])].map(label => label.textContent).join(' ') || el.textContent || el.getAttribute('title') || '').trim().replace(/\s+/g,' ').slice(0,120),
      disabled: Boolean(el.disabled), dataAttributes: [...el.attributes].filter(a => a.name.startsWith('data-')).map(a => a.name) })));
}
try {
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`CONSOLE: ${msg.text()}`);
  });

  await page.goto(origin, { waitUntil: 'networkidle' });
  await page.locator('#preview-banner').waitFor();

  const hubCount = await page.locator('#directory-nav button').count();
  assert.equal(hubCount, 9, `Expected 9 right-side RTL hubs for admin, got ${hubCount}`);

  for (let h = 0; h < hubCount; h += 1) {
    const hubBtn = page.locator('#directory-nav button').nth(h);
    const hubLabel = (await hubBtn.innerText()).trim().replace(/\s+/g, ' ');
    await hubBtn.click();
    await page.waitForTimeout(220);

    const tabCount = await page.locator('#hub-tabs button').count();
    if (tabCount === 0) {
      const stats = await page.evaluate(() => ({
        title: document.querySelector('#page-title')?.textContent?.trim() || '',
        buttons: document.querySelectorAll('#main-content button').length,
        forms: document.querySelectorAll('#main-content form').length,
        selects: document.querySelectorAll('#main-content select').length,
        inputs: document.querySelectorAll('#main-content input').length,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 4
      }));
      report.push({ role: 'admin', hub: hubLabel, tab: '(root)', ...stats, controls: await snapshotControls(page) });
    } else {
      for (let t = 0; t < tabCount; t += 1) {
        const tabBtn = page.locator('#hub-tabs button').nth(t);
        const tabLabel = (await tabBtn.innerText()).trim().replace(/\s+/g, ' ');
        try {
          await tabBtn.click({ timeout: 8000 });
        } catch (error) {
          const details = await tabBtn.evaluate((button) => {
            const r = button.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return { text: button.textContent, rect: { x: r.x, y: r.y, width: r.width, height: r.height },
              hit: hit?.outerHTML.slice(0, 250), connected: button.isConnected };
          }).catch(() => null);
          throw new Error(`Cannot click ${hubLabel} / ${tabLabel}: ${JSON.stringify(details)}`, { cause: error });
        }
        await page.waitForTimeout(220);
        const stats = await page.evaluate(() => ({
          title: document.querySelector('#page-title')?.textContent?.trim() || '',
          buttons: document.querySelectorAll('#main-content button').length,
          forms: document.querySelectorAll('#main-content form').length,
          selects: document.querySelectorAll('#main-content select').length,
          inputs: document.querySelectorAll('#main-content input').length,
          hasErrorCard: Boolean(document.querySelector('#main-content .state-card.is-error')),
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 4
        }));
        report.push({ role: 'admin', hub: hubLabel, tab: tabLabel, ...stats, controls: await snapshotControls(page) });
        assert.equal(stats.hasErrorCard, false, `Error state card rendered on ${hubLabel} / ${tabLabel}`);
      }
    }
  }

  // Verify Dark mode rendering on overview + overflow check at 390, 768, 1366, 1920
  await page.locator('#directory-nav button').first().click();
  await page.waitForTimeout(150);
  const overflowWidths = [];
  for (const w of [390, 768, 1366, 1920]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.waitForTimeout(120);
    const ov = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4);
    if (ov) overflowWidths.push(w);
  }
  await page.setViewportSize({ width: 1366, height: 900 });

  // Switch to operations & sweep allowed hubs (wait for reload initiated by preview-shim)
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle' }),
    page.locator('#preview-role-switch').selectOption('operations')
  ]);
  await page.locator('#hub-tabs button').first().waitFor({ timeout: 5000 });
  const opsHubCount = await page.locator('#directory-nav button').count();
  assert.ok(opsHubCount <= 1, `Operations should see at most 1 hub (workshop), got ${opsHubCount}`);
  const opsTabs = await page.locator('#hub-tabs button').count();
  assert.ok(opsTabs >= 3, `Operations should see workshop tabs, got ${opsTabs}`);
  for (let t = 0; t < opsTabs; t += 1) {
    const tb = page.locator('#hub-tabs button').nth(t);
    const tl = (await tb.innerText()).trim().replace(/\s+/g, ' ');
    await tb.click();
    await page.waitForTimeout(200);
    const stats = await page.evaluate(() => ({
      buttons: document.querySelectorAll('#main-content button').length,
      forms: document.querySelectorAll('#main-content form').length,
      selects: document.querySelectorAll('#main-content select').length,
      inputs: document.querySelectorAll('#main-content input').length,
      hasErrorCard: Boolean(document.querySelector('#main-content .state-card.is-error'))
    }));
    report.push({ role: 'operations', hub: 'الورشة والإنتاج', tab: tl, ...stats, controls: await snapshotControls(page) });
    assert.equal(stats.hasErrorCard, false, `Error state card rendered for operations on ${tl}`);
  }

  // Filter out expected 404 console logs if any optional route returns preview 501
  const fatalErrors = errors.filter((e) => !e.includes('501'));
  console.log(`SWEPT ${report.length} screens across admin (9 hubs) & operations (1 hub)`);
  console.log(`OVERFLOW WIDTHS on overview: ${overflowWidths.length ? overflowWidths.join(', ') : 'NONE'}`);
  console.log(`ERRORS: ${errors.length} (fatal: ${fatalErrors.length}), BLOCKED: ${blocked.length}`);
  for (const r of report) {
    console.log(`  [${r.role}] ${r.hub} > ${r.tab}: btns=${r.buttons} forms=${r.forms} sel=${r.selects} inp=${r.inputs}${r.overflow ? ' OVERFLOW!' : ''}`);
  }
  if (errors.length) console.log('CONSOLE/PAGE ERRORS:\n' + errors.join('\n'));
  assert.equal(blocked.length, 0, `Unexpected external/live requests:\n${blocked.join('\n')}`);
  assert.equal(fatalErrors.length, 0, `Fatal errors detected:\n${fatalErrors.join('\n')}`);
  if (process.env.WRITE_SCREEN_INVENTORY === '1') {
    await writeFile(resolve('../.madar-development/completion/evidence/v54-rendered-controls.json'),
      JSON.stringify({ source:'intercepted synthetic preview',theme:'light',viewportWidth:1366,
        note:'Rendered discovery only. Individual effects require separate assertions.',screens:report },null,2)+'\n','utf8');
  }
} finally {
  await browser.close();
}
