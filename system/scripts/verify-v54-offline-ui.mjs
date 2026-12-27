// Browser-to-handler verification using only an in-memory database and intercepted requests.
// No HTTP server is constructed or started. Playwright communicates with Edge over a pipe.
import { chromium } from 'playwright';
import { PassThrough } from 'node:stream';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';
import { createApiHandler } from '../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../apps/api/integrations.mjs';
import { createSyntheticDemoDatabase } from '../test/helpers/synthetic-demo-db.mjs';
import { createPostgresTransactionAdapter } from '../src/db/postgres-transaction-adapter.mjs';
import { discoverControls } from './generate-control-matrix.mjs';

function invoke(handler, request) {
  return new Promise((resolveResult,reject) => {
    const req = new PassThrough();
    req.method=request.method(); req.url=new URL(request.url()).pathname+new URL(request.url()).search;
    req.headers=request.headers(); req.socket={remoteAddress:'192.0.2.1'};
    const chunks=[], headers={}; let status=200;
    const res={
      get statusCode(){return status;}, set statusCode(v){status=v;}, headersSent:false,
      setHeader(k,v){headers[String(k).toLowerCase()]=v;}, getHeader(k){return headers[String(k).toLowerCase()];},
      writeHead(code,h={}){status=code; Object.assign(headers,h); this.headersSent=true;},
      write(chunk){if(chunk) chunks.push(Buffer.from(chunk));},
      end(chunk){if(chunk) chunks.push(Buffer.from(chunk)); this.headersSent=true; resolveResult({status,headers,body:Buffer.concat(chunks)});}
    };
    try {
      Promise.resolve(handler(req,res)).catch(reject);
      const body=request.postDataBuffer(); if(body) req.write(body); req.end();
    } catch(e){reject(e);}
  });
}
const origin='https://preview.invalid';
const web=resolve('apps/web');
const {pg,adapter,meta}=await createSyntheticDemoDatabase();
const materialId=randomUUID(), purchaseId=randomUUID();
await pg.query("INSERT INTO materials (id,code,name,unit,status,created_at,updated_at) VALUES ($1,'UI-ACR','أكريليك اختبار','sheet','active',NOW(),NOW())",[materialId]);
const woodId=randomUUID();
await pg.query("INSERT INTO materials (id,code,name,unit,status,created_at,updated_at) VALUES ($1,'UI-WOOD','خشب اختبار','sheet','active',NOW(),NOW())",[woodId]);
await pg.query(`INSERT INTO workshop_material_purchases
  (id,material_id,quantity,unit,total_piasters,unit_cost_piasters,purchased_at,paid_from,status,operation_id,created_by,created_at)
  VALUES ($1,$2,10,'sheet',100000,10000,NOW(),'treasury','posted',$3,$4,NOW())`,
  [purchaseId,materialId,randomUUID(),meta.adminUserId]);
const token=randomBytes(32).toString('base64url');
await pg.query('INSERT INTO sessions (id,user_id,device_id,token_hash,issued_at,expires_at) VALUES ($1,$2,$3,$4,NOW(),NOW()+INTERVAL \'1 hour\')',
  [randomUUID(),meta.adminUserId,meta.adminDeviceId,createHash('sha256').update(token).digest('hex')]);
const transactionErrors=[];
const productionAdapter=createPostgresTransactionAdapter({query:(sql,params)=>pg.query(sql,params),
  connect:async()=>({query:(sql,params)=>pg.query(sql,params),release(){}})});
const diagnosticAdapter={...productionAdapter,transaction:async (callback) => {
  try { return await productionAdapter.transaction(callback); }
  catch (error) { transactionErrors.push(error.stack || String(error)); throw error; }
}};
const handler=createApiHandler({MADAR_V3_MODE:'local-test'},createV3ApiIntegrations(diagnosticAdapter));
let browser;
try {
  browser=await chromium.launch({headless:true,channel:process.env.PREVIEW_BROWSER_CHANNEL || 'msedge',
    args:['--disable-background-networking','--disable-component-update','--disable-sync','--disable-breakpad','--host-resolver-rules=MAP * ~NOTFOUND']});
  const context=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
  await context.addInitScript((value) => localStorage.setItem('madar-v3-web-token',value),token);
  // PDF windows are covered separately; keep this scenario in its single intercepted tab.
  await context.addInitScript(() => { window.open=()=>null; });
  const blocked=[], errors=[], failures=[];
  let queue=Promise.resolve();
  await context.route('**/*',async (route) => {
    const request=route.request(), url=new URL(request.url());
    if(url.origin!==origin){blocked.push(url.origin);return route.abort();}
    if(url.pathname.startsWith('/api/v3/')) {
      const work=queue.then(() => invoke(handler,request));
      queue=work.catch(()=>{});
      const result=await work;
      if(url.pathname.endsWith('/sync/push') && result.body.toString().includes('"error"')) failures.push({path:url.pathname,status:result.status,body:result.body.toString().slice(0,600)});
      if(result.status >= 400) failures.push({path:url.pathname,status:result.status,body:result.body.toString().slice(0,500)});
      return route.fulfill({status:result.status,headers:result.headers,body:result.body});
    }
    const pathname=url.pathname.startsWith('/assets/') ? url.pathname : '/index.html';
    const file=resolve(web,'.'+pathname);
    if(!file.startsWith(web+sep)) return route.abort();
    try {
      const body=await readFile(file);
      const contentType=({'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css',
        '.svg':'image/svg+xml','.woff2':'font/woff2'})[extname(file)] || 'application/octet-stream';
      return route.fulfill({status:200,body,contentType});
    } catch { return route.fulfill({status:404,body:'Not found'}); }
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.locator('#directory-nav button').filter({hasText:'الورشة والإنتاج'}).click({timeout:30000});
  await page.locator('#hub-tabs button').filter({hasText:'إدارة التسعير والعمليات'}).click();
  await page.locator('[data-v5-tab="accounts"]').click();
  await page.locator('#accounts-init').click();
  await page.waitForFunction(() => document.querySelector('#mapping-save select[name="mappingKey"]')?.options.length>5);
  const count=(await pg.query('SELECT COUNT(*)::int AS n FROM account_mappings WHERE approved=FALSE')).rows[0].n;
  assert.ok(count>5);
  await page.locator('#category-save [name="code"]').fill('UI-RENT');
  await page.locator('#category-save [name="entryName"]').fill('إيجار تجريبي');
  await page.locator('#category-save [name="accountId"]').selectOption({index:1});
  await page.locator('#category-save button').click();
  await page.waitForFunction(() => document.querySelector('#category-save [name="categoryId"]')?.options.length>1);
  assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM expense_categories WHERE code='UI-RENT'")).rows[0].n,1);
  await page.locator('[data-v5-tab="material-quality"]').click();
  await page.locator('#quality-report').waitFor();
  await page.locator('#quality-report [name="qualityTarget"]').selectOption('purchase:'+purchaseId);
  await page.locator('#quality-report [name="quantity"]').fill('2');
  await page.locator('#quality-report [name="reason"]').fill('فحص ألواح متضررة');
  assert.deepEqual(await page.locator('#quality-report').evaluate(f=>Array.from(f.elements).filter(e=>!e.validity.valid).map(e=>[e.name,e.validationMessage])),[]);
  await page.locator('#quality-report button').click();
  try { await page.locator('.quality-decision').waitFor({timeout:8000}); }
  catch (error) { throw new Error('Quality report failed: '+JSON.stringify({failures,transactionErrors,text:(await page.locator('body').innerText()).slice(-1800)}),{cause:error}); }
  await page.locator('.quality-decision [name="reason"]').fill('تم فحص الخامة');
  await page.locator('.quality-decision button').click();
  await page.waitForFunction(() => !document.querySelector('.quality-decision'));
  assert.equal((await pg.query("SELECT status FROM material_quality_reviews WHERE purchase_id=$1",[purchaseId])).rows[0].status,'released');
  await page.locator('[data-v5-tab="recurring"]').click();
  await page.locator('#rec-create [name="description"]').fill('إيجار شهري تجريبي');
  await page.locator('#rec-create [name="categoryId"]').selectOption({index:1});
  await page.locator('#rec-create [name="amount"]').fill('100');
  await page.locator('#rec-create button').click();
  await page.waitForFunction(() => document.querySelector('#rec-rate select[name="ruleId"]')?.options.length>1);
  assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM recurring_expense_rules WHERE description='إيجار شهري تجريبي'")).rows[0].n,1);
  await page.locator('[data-v5-tab="pricing-policy"]').click();
  await page.locator('#pricing-policy-save [name="multiplier"]').fill('4');
  await page.locator('#pricing-policy-save [name="reason"]').fill('تحديث تجريبي');
  await page.locator('#pricing-policy-save button[type="submit"], #pricing-policy-save button.button-primary').click();
  await page.waitForFunction(()=>document.querySelector('#pricing-policy-save h3')?.textContent.includes('إصدار 1'));
  assert.equal((await pg.query('SELECT config FROM pricing_policy_versions WHERE version=1')).rows[0].config.defaultMultiplier,'4');
  // Exercise the real quote builder and persistence, including multiple products and materials.
  await page.locator('[data-v5-tab="pricing"]').click();
  await page.locator('#v5-quote-client').selectOption({index:1});
  await page.locator('[data-pfield="description"][data-pi="0"]').fill('برواز اختبار متكامل');
  await page.locator('[data-pfield="quantity"][data-pi="0"]').fill('5');
  await page.locator('[data-add-mat="0"]').click();
  await page.locator('[data-mfield="materialId"][data-pi="0"][data-mi="1"]').selectOption(woodId);
  await page.locator('#v5-add-product').click();
  await page.locator('[data-pfield="description"][data-pi="1"]').fill('قطعة ثانية اختبار');
  for (const row of [[0,0,materialId],[0,1,woodId],[1,0,materialId]]) {
    const [pi,mi,id]=row;
    const field=(name)=>page.locator(`[data-mfield="${name}"][data-pi="${pi}"][data-mi="${mi}"]`);
    await field('materialId').selectOption(id);
    for (const [name,value] of Object.entries({sheetWidthMm:'1000',sheetLengthMm:'2000',partWidthMm:'400',partLengthMm:'400',
      referenceUnitPricePiasters:'100000',actualUnitCostPiasters:'90000'})) await field(name).fill(value);
  }
  await page.locator('#v5-calc-unified').click();
  await page.locator('#v5-unified-result .v5-calc-summary').waitFor();
  await page.locator('#v5-save-unified').click();
  try { await page.getByText('تم حفظ عرض السعر بعد التحقق من الإجماليات والربحية.',{exact:true}).waitFor({timeout:15000}); }
  catch (error) { throw new Error('Quote save failed: '+JSON.stringify({failures,transactionErrors,text:(await page.locator('body').innerText()).slice(-1500)}),{cause:error}); }
  const quote=(await pg.query(`SELECT q.id,cs.id AS snapshot_id,COUNT(DISTINCT i.id)::int AS items,COUNT(ic.id)::int AS components
    FROM quotations q JOIN quote_versions v ON v.quotation_id=q.id JOIN quote_items i ON i.quote_version_id=v.id
    JOIN item_components ic ON ic.quote_item_id=i.id LEFT JOIN cost_snapshots cs ON cs.id=v.selected_cost_snapshot_id
    WHERE i.description IN ('برواز اختبار متكامل','قطعة ثانية اختبار') GROUP BY q.id,cs.id`)).rows[0];
  assert.ok(quote?.snapshot_id); assert.equal(quote.items,2); assert.equal(quote.components,3);
  // Simulate the owner's approval of the synthetic account mappings for invoice posting.
  await pg.query('UPDATE account_mappings SET approved=TRUE');
  await page.locator('#directory-nav button').filter({hasText:'المبيعات'}).click();
  await page.locator(`[data-qt-present="${quote.id}"]`).click();
  await page.locator(`[data-qt-approve="${quote.id}"]`).click();
  await page.locator('.modal-card [name="depositEgp"]').fill('100');
  await page.locator('.modal-card button[type="submit"]').click();
  await page.locator('.modal-card').waitFor({state:'hidden',timeout:15000}).catch(async error => {
    throw new Error('Quote conversion failed: '+JSON.stringify({failures,transactionErrors,text:(await page.locator('.modal-card').innerText()).slice(-1200)}),{cause:error});
  });
  const converted=(await pg.query(`SELECT w.id,w.accepted_scope,i.id AS invoice_id,i.total_piasters::text AS total
    FROM quote_versions v JOIN workshop_orders w ON w.approved_quote_version_id=v.id
    JOIN invoice_versions iv ON COALESCE(iv.snapshot->'linkage'->>'quoteVersionId',iv.snapshot->>'quoteVersionId')=v.id::text
    JOIN invoices i ON i.id=iv.invoice_id WHERE v.quotation_id=$1`,[quote.id])).rows;
  assert.equal(converted.length,1); assert.equal(converted[0].accepted_scope.items.length,2);
  assert.equal(JSON.stringify(converted[0].accepted_scope).includes('Piasters'),false);
  const paid=(await pg.query(`SELECT COALESCE(SUM(amount_piasters),0)::text AS paid FROM payment_allocations WHERE invoice_id=$1`,[converted[0].invoice_id])).rows[0];
  assert.equal(paid.paid,'10000');
  for (const width of [390,768,1366,1920]) {
    await page.setViewportSize({width,height:900});
    const overflow=await page.evaluate(() => ({width:innerWidth,scroll:document.documentElement.scrollWidth,
      elements:[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,cls:e.className?.toString().slice(0,100),rect:e.getBoundingClientRect()}))
        .filter(x=>x.rect.width>0 && (x.rect.right>innerWidth+2 || x.rect.left< -2)).slice(0,12)
        .map(x=>({tag:x.tag,cls:x.cls,left:x.rect.left,right:x.rect.right}))}));
    assert.ok(overflow.scroll<=width,'horizontal overflow '+JSON.stringify(overflow));
  }
  assert.deepEqual(blocked,[]); assert.deepEqual(errors,[]);
  if (process.env.WRITE_CONTROL_EVIDENCE==='1') {
    const file='v5-workflows.mjs', source=await readFile(resolve(web,'assets',file),'utf8');
    const sourceHash=createHash('sha256').update(source).digest('hex'), controls=discoverControls(file,source);
    const checks=[['accounts-init','Initialize starter accounts','Unapproved account mappings exist in memory DB'],
      ['category-save','Save expense category','UI-RENT persisted in memory DB'],
      ['quality-report','Report material quality','Review persisted and was subsequently released'],
      ['rec-create','Create recurring expense','Recurring rule persisted in memory DB'],
      ['pricing-policy-save','Activate pricing policy','Version 1 persisted with multiplier 4']];
    const selected=checks.map(([id,expected,actual])=>{
      const matches=controls.filter(c=>c.domId===id);
      assert.equal(matches.length,1,'unique source control '+id);
      return {controlId:matches[0].controlId,sourceHash,role:'admin',theme:'light',viewportWidth:1366,
        expected,actual,state:'EFFECT_VERIFIED'};
    });
    const dir=resolve('../.madar-development/completion/evidence');
    const artifact='v54-offline-ui-observations.json';
    const bytes=JSON.stringify({method:'Playwright intercepted UI + real in-process API + disposable PGlite',checks:selected,
      workflowChecks:{multiProductQuote:{items:quote.items,components:quote.components,snapshotStored:Boolean(quote.snapshot_id),
        convertedOrders:converted.length,depositPiasters:paid.paid,workerScopeContainsPrices:false},
        horizontalOverflowWidths:[390,768,1366,1920],externalRequests:blocked.length,pageErrors:errors.length}},null,2)+'\n';
    await writeFile(resolve(dir,artifact),bytes,'utf8');
    const artifactSha256=createHash('sha256').update(bytes).digest('hex');
    await writeFile(resolve(dir,'control-interactions.json'),JSON.stringify(selected.map(r=>({...r,artifact,artifactSha256})),null,2)+'\n','utf8');
  }
  console.log('PASS offline real-handler UI: account initialization, category persistence, quality report/release, recurring expense, pricing policy, multi-product/material quote and deposit conversion, four widths; zero external requests');
} finally { if(browser) await browser.close(); await adapter.end(); }
