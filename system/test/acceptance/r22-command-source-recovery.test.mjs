import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { getCommandCenterSummary } from '../../src/dashboard/command-center-service.mjs';
import { createCommandSourceStatus, formatCommandSourceTime } from '../../apps/web/assets/command-source-status.mjs';

test('R22 command center isolates a failed source, renders last success per user and recovers', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  const principal = { userId:meta.adminUserId, role:'admin', permissionCodes:['finance.manage','users.manage','approvals.manage','conflicts.manage','maintenance.manage'] };
  let fail = false;
  const db = { ...adapter, query(sql, params) {
    if (fail && sql.includes('WITH latest_snap AS')) throw new Error('synthetic private database detail');
    return adapter.query(sql,params);
  } };
  try {
    const ok = await getCommandCenterSummary(db,principal);
    assert.equal(ok.sources.finance.status,'ok');
    fail = true;
    const missing = await getCommandCenterSummary(db,principal);
    assert.equal(missing.sources.finance.status,'unavailable');
    assert.equal(missing.sources.finance.data,null);
    assert.ok(!missing.sources.finance.error.includes('private'));
    assert.equal(missing.sources.workshop.status,'ok');
    fail = false;
    const recovered = await getCommandCenterSummary(db,principal);
    assert.equal(recovered.sources.finance.status,'ok');

    const source = await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
    const start=source.indexOf('async function renderOverviewConsole()'), end=source.indexOf('async function renderInvoicesConsole(',start);
    assert.ok(start>=0 && end>start);
    const content={innerHTML:'',querySelectorAll:()=>[]};
    const context={state:{profile:{userId:principal.userId}}, document:{querySelector:s=>s==='.content'?content:null},
      commandSourceStatus:createCommandSourceStatus(),formatCommandSourceTime,ccFmtTime:formatCommandSourceTime,
      escapeHtmlSafe:v=>String(v??''),fmtEgp:v=>String(v),getInstallationId:()=> 'desktop',updateBreadcrumb:()=>{},
      setTopbarDecisionCount:()=>{},readCcWorkshopOpen:()=>true,apiRequest:async()=>response};
    let response;
    runInNewContext(source.slice(start,end),context);
    const layout={widgets:[{id:'summary',order:1},{id:'workshop',order:2},{id:'attention',order:3}]};
    const show=async data=>{response={...data,layouts:[],defaultLayout:layout}; await context.renderOverviewConsole(); return content.innerHTML;};
    await show(ok);
    const html=await show(missing);
    assert.match(html,/بيانات غير متاحة \(المالية\)/);
    assert.ok(html.includes(formatCommandSourceTime(ok.sources.finance.checkedAt)));
    assert.ok(!html.includes('إجمالي المبيعات (الفواتير النشطة)'));
    context.state.profile.userId='another-user';
    assert.ok((await show(missing)).includes('لم تنجح القراءة بعد'));
    assert.ok((await show(recovered)).includes('إجمالي المبيعات (الفواتير النشطة)'));
  } finally { await pg.close(); }
});
