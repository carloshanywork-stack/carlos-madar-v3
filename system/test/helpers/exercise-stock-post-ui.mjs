import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

export async function exerciseStockPostUi(row,submit,expectFailure=false) {
  const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
  const start=source.indexOf('    for (const row of overview.stockValuations ?? [])'),end=source.indexOf('    if (overview.truncated.stockBalances)',start);
  assert.ok(start>=0&&end>start);
  const buttons=[],errors=[];
  const document={createElement(){return {events:{},addEventListener(name,fn){this.events[name]=fn;}};}};
  const host={append:b=>buttons.push(b)};
  runInNewContext(source.slice(start,end),{overview:{stockValuations:[row]},document,host,
    submitV3SyncOperation:submit,loadInventoryOverview:async()=>{},showToast:m=>errors.push(m)});
  assert.equal(buttons.length,1);await buttons[0].events.click();
  if(expectFailure) assert.equal(errors.length,1);else assert.deepEqual(errors,[]);
}
