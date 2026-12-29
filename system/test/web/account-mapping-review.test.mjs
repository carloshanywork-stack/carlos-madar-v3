import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('R14 mapping rejection opens the selected account settings for admin only',async()=>{
  const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
  const a=source.indexOf('function showAccountMappingReview('),b=source.indexOf('function renderCutSourceOutline(',a);
  assert.ok(a>=0&&b>a);
  class Element {
    constructor(){this.dataset={};this.children=[];this.events={};}
    setAttribute(k,v){this[k]=v;}
    append(...v){this.children.push(...v);}
    addEventListener(k,fn){this.events[k]=fn;}
    querySelector(){return null;}
    prepend(v){this.children.unshift(v);}
  }
  const host=new Element(),state={profile:{role:'admin'}},opened=[];
  const document={activeElement:{closest:s=>s==='form'?{parentElement:host}:null},
    createElement:()=>new Element(),querySelector:()=>host};
  const context={state,document,crypto:{randomUUID:()=> 'synthetic'},
    apiRequest:async()=>({results:[{response:{status:'rejected',errorCode:'FINANCE_ACCOUNT_MAPPING_REQUIRED',
      mappingKey:'carrier_payable',mappingLabel:'مستحقات شركة الشحن'}}]}),
    openResolvedSection:section=>opened.push(section)};
  runInNewContext(source.slice(a,b),context);
  await assert.rejects(()=>context.submitV3SyncOperation('workshop.shipment.finance','workshop_shipment','synthetic',{}),
    e=>e.definitiveRejection&&e.mappingKey==='carrier_payable');
  const banner=host.children[0];assert.equal(banner.role,'alert');
  assert.match(banner.children[0].textContent,/مستحقات شركة الشحن/);
  banner.children[1].events.click();
  assert.equal(state.v5InitialTab,'accounts');assert.equal(state.v5MappingKey,'carrier_payable');
  assert.deepEqual(opened,['v5-workflows']);
  const rowHost=new Element(),placed=[];
  const anchor={parentElement:rowHost,before:element=>placed.push(element)};
  await assert.rejects(()=>context.submitV3SyncOperation('inventory.valuation.post','stock_valuation','synthetic',{},null,null,anchor));
  assert.equal(placed[0].role,'alert');
  state.profile.role='operations';context.showAccountMappingReview('carrier_payable','مستحقات شركة الشحن');
  assert.equal(host.children.length,1);
});
