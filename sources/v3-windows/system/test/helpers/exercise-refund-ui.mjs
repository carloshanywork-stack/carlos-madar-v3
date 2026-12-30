import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

export async function exerciseRefundUi(overview,obligation,submit,expectFailure=false) {
  const source=await readFile(new URL('../../apps/web/assets/v5-workflows.mjs',import.meta.url),'utf8');
  const start=source.indexOf('  function renderRefundsTab()'),end=source.indexOf('  function renderSettlementsTab()',start);
  assert.ok(start>=0&&end>start);
  let click,notice;
  const button={dataset:{settleRefund:obligation.id,rem:String(obligation.amount_piasters-obligation.paid_piasters)},
    addEventListener(_,fn){click=fn;}};
  const ctx={bodyEl:{querySelectorAll:()=>[button]},cachedOverview:overview,esc:String,fmtEgp:String,
    financialSubmit:submit,notify:m=>{notice=m;},loadOverview:async()=>{}};
  runInNewContext(source.slice(start,end)+'\nrenderRefundsTab();',ctx);
  await click();
  if(expectFailure) assert.match(notice,/تعذر الصرف/);else assert.match(notice,/تم صرف/);
}
