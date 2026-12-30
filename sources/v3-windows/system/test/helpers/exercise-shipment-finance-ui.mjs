import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Runs the shipped form handler against an offline DOM adapter. It does not test layout.
export async function exerciseShipmentFinanceUi(overview, submit, values) {
  const source=await readFile(new URL('../../apps/web/assets/v5-workflows.mjs',import.meta.url),'utf8');
  const start=source.indexOf('  function renderShipmentFinanceTab()'), end=source.indexOf('  function renderRecurringTab()',start);
  assert.ok(start>=0&&end>start);
  class Element {
    constructor(value=''){this.value=value;this.events={};this.innerHTML='';this.textContent='';}
    addEventListener(name,fn){this.events[name]=fn;}
    async trigger(name){await this.events[name]?.({preventDefault(){},currentTarget:this});}
  }
  const form=new Element();
  for(const key of ['shipment','kind','payment','parent','claim','amount','reason']) form[key]=new Element();
  const nodes=new Map([['#shipment-finance-form',form]]);
  const bodyEl={querySelector(s){if(!nodes.has(s)) nodes.set(s,new Element());return nodes.get(s);}};
  let notification;
  const context={bodyEl,cachedOverview:overview,esc:String,fmtEgp:String,
    egpToPiasters:v=>Math.round(Number(v)*100),financialSubmit:submit,
    notify:msg=>{notification=msg;},loadOverview:async()=>{},};
  runInNewContext(source.slice(start,end)+'\nrenderShipmentFinanceTab();',context);
  for(const [key,value] of Object.entries(values)) form[key].value=value;
  await form.shipment.trigger('change');
  // A change may default the amount for cost approval.
  if(values.amount!==undefined) form.amount.value=values.amount;
  await form.trigger('submit');
  return notification;
}
