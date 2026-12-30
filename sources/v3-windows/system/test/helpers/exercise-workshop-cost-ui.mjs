import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Execute the shipped submit handlers with synthetic form values.
export async function allocateCostFromUi(submit,purchaseId,values) {
  const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
  const start=source.indexOf('    onSubmit = (values) => pushInventoryOperation(\'workshop.material-cost.allocate\'');
  const end=source.indexOf('\n  } else {',start);
  assert.ok(start>=0&&end>start);
  const ctx={record:{id:purchaseId},pushInventoryOperation:(command,type,payload)=>submit(command,type,payload)};
  runInNewContext('let onSubmit;'+source.slice(start,end)+'\nresult=onSubmit(values);',Object.assign(ctx,{values,result:null}));
  return await ctx.result;
}

export async function decideCostFromUi(submit,values) {
  const source=await readFile(new URL('../../apps/web/assets/v5-workflows.mjs',import.meta.url),'utf8');
  const start=source.indexOf("      costForm.addEventListener('submit'");
  const end=source.indexOf('\n    }\n    const changeForm',start);
  assert.ok(start>=0&&end>start);
  let handler,notice;
  const costForm=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,{value:String(v)}]));
  costForm.addEventListener=(_,fn)=>{handler=fn;};
  runInNewContext(source.slice(start,end),{costForm,submitOp:submit,notify:m=>{notice=m;},loadOverview:async()=>{},renderChangesTab:()=>{}});
  await handler({preventDefault(){}});
  assert.equal(notice,'تم تسجيل قرار تسوية التكلفة.');
}
