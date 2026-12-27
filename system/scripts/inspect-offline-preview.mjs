import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
const root = resolve('.artifacts',process.env.MADAR_PREVIEW_NAME || 'vercel-preview');
const origin = 'https://preview.invalid';
const browser = await chromium.launch({headless:true,channel:'msedge',
  args:['--disable-background-networking','--disable-component-update','--disable-sync','--disable-breakpad','--host-resolver-rules=MAP * ~NOTFOUND']});
try {
  const context = await browser.newContext();
  const failures = [];
  await context.route('**/*',async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname.startsWith('/api/')) { failures.push('blocked '+url.pathname); return route.abort(); }
    const file = resolve(root,'.'+(extname(url.pathname) ? url.pathname : '/index.html'));
    if (!file.startsWith(root+sep)) return route.abort();
    try {
      const body = await readFile(file);
      const contentType = ({'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'})[extname(file)] || 'application/octet-stream';
      await route.fulfill({status:200,body,contentType});
    } catch { failures.push('missing '+url.pathname); await route.fulfill({status:404,body:'Not found'}); }
  });
  const page = await context.newPage();
  page.on('pageerror',e => failures.push('pageerror '+e.message));
  page.on('console',m => { if (m.type()==='error') failures.push('console '+m.text()); });
  const response = await page.goto(origin,{waitUntil:'load',timeout:15000});
  await page.waitForTimeout(3000);
  console.log(JSON.stringify({status:response?.status(),url:page.url(),banner:await page.locator('#preview-banner').count(),
    title:await page.title(),app:(await page.locator('#app').innerText()).slice(0,300),
    body:(await page.locator('body').innerText()).slice(0,250),failures}));
} finally { await browser.close(); }
