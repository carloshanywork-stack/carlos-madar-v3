import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
test('material reconciliation button submits the issue id and entered quantities',async()=>{
  const start=source.indexOf("content.querySelectorAll('[data-wk-action]').forEach");
  const end=source.indexOf("        if (action === 'quality-photo')",start);
  assert.ok(start>=0 && end>start);
  let click,dialog,operation,refreshed=false;
  const button={dataset:{wkMaterial:'Acrylic'},getAttribute:key=>({
    'data-wk-action':'issue-reconcile','data-wk-id':'issue-1','data-wk-ver':'1'
  })[key],addEventListener:(_,fn)=>{click=fn;}};
  const context={content:{querySelectorAll:()=>[button]},statusFilter:'',
    openSimpleActionDialog:options=>{dialog=options;},
    submitV3SyncOperation:async(...args)=>{operation=args;},renderWorkshopConsole:async()=>{refreshed=true;}};
  runInNewContext(source.slice(start,end)+'\n});\n});',context);
  await click();
  assert.ok(dialog);
  await dialog.onSubmit({consumed:'0.5',scrap:'0.1',returned:'0',offcutIds:'a, b',reason:'Review'});
  assert.equal(operation[0],'workshop.material-issue.reconcile');
  assert.equal(operation[2],'issue-1');
  assert.equal(operation[3].consumed,'0.5');
  assert.deepEqual(Array.from(operation[3].offcutIds),['a','b']);
  assert.equal(refreshed,true);
});
test('timer button opens its own dialog without an unrelated action variable',async()=>{
  const start=source.indexOf("content.querySelectorAll('[data-wk-timer]').forEach");
  const end=source.indexOf("    content.querySelectorAll('[data-wk-stage]')",start);
  let click,dialog;
  const button={getAttribute:()=> 'order-1',addEventListener:(_,fn)=>{click=fn;}};
  runInNewContext(source.slice(start,end),{
    content:{querySelectorAll:()=>[button]},openSimpleActionDialog:options=>{dialog=options;}
  });
  click();
  assert.equal(dialog.fields[0].name,'op');
});
