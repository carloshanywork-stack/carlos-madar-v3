import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Run the actual cash advance/return submit handler with synthetic form values.
export async function exerciseCustodyCashUi(action,values,submit) {
  assert.ok(['cash-advance','cash-return'].includes(action));
  const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
  const moneyStart=source.indexOf('function currencyToPiasters('),moneyEnd=source.indexOf('function splitOrderReference(',moneyStart);
  const start=source.indexOf('    onSubmit = (values) => pushInventoryOperation(advancing ?'),end=source.indexOf('\n  } else if (action === \'custody-settlement\')',start);
  assert.ok(moneyStart>=0&&moneyEnd>moneyStart&&start>=0&&end>start);
  const advancing=action==='cash-advance',ctx={advancing,dateName:advancing?'issueDate':'returnDate',values,result:null,pushInventoryOperation:submit};
  runInNewContext(source.slice(moneyStart,moneyEnd)+'\nlet onSubmit;'+source.slice(start,end)+'\nresult=onSubmit(values);',ctx);
  return await ctx.result;
}
