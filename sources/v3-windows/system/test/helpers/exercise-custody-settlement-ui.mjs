import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

export async function exerciseCustodySettlementUi(action,account,record,values,submit) {
  const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
  const moneyStart=source.indexOf('function currencyToPiasters('),moneyEnd=source.indexOf('function splitOrderReference(',moneyStart);
  const branch=source.indexOf(action==='create'?"  } else if (action === 'custody-settlement')":"  } else if (action === 'post-settlement')");
  const start=source.indexOf('    onSubmit = ',branch),end=source.indexOf('\n  } else if (action === ',start);
  assert.ok(moneyStart>=0&&moneyEnd>moneyStart&&branch>=0&&start>branch&&end>start);
  const ctx={overview:{custodyAccounts:[account]},record,lineRows:[],values,result:null,pushInventoryOperation:submit};
  runInNewContext(source.slice(moneyStart,moneyEnd)+'\nlet onSubmit;'+source.slice(start,end)+'\nresult=onSubmit(values);',ctx);
  return await ctx.result;
}
