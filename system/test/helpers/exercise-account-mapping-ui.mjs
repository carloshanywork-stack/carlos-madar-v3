import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Exercise the shipped mapping form and its filtering in an offline DOM adapter.
export async function exerciseAccountMappingUi(overview,submit,{key,accountId,reviewed=true,approved=true,reason='Synthetic review'}) {
  const src=await readFile(new URL('../../apps/web/assets/v5-workflows.mjs',import.meta.url),'utf8');
  const start=src.indexOf('  function renderAccountsTab()'),end=src.indexOf('  function renderMaterialQualityTab()',start);
  assert.ok(start>=0&&end>start);
  class Element {
    constructor(){this.value='';this.checked=false;this.innerHTML='';this.textContent='';this.events={};}
    addEventListener(k,fn){this.events[k]=fn;}
    async trigger(k){await this.events[k]?.({preventDefault(){},currentTarget:this});}
  }
  const form=keys=>Object.assign(new Element(),Object.fromEntries(keys.map(k=>[k,new Element()])));
  const af=form(['accountId','code','entryName','accountType','parentId','active','fixedClass']);
  const cf=form(['categoryId','code','entryName','accountId','active','fixedClass']);
  const mf=form(['mappingKey','accountId','reviewed','approved','reason']);
  const nodes=new Map([['#account-save',af],['#category-save',cf],['#mapping-save',mf]]);
  const bodyEl={innerHTML:'',querySelector(s){if(!nodes.has(s))nodes.set(s,new Element());return nodes.get(s);}};
  let notice;
  const context={bodyEl,cachedOverview:overview,selectedMapping:key,esc:String,makeUuid:()=>accountId,
    submitOp:(c,t,id,p)=>submit(c,t,id,JSON.parse(JSON.stringify(p))),notify:m=>{notice=m;},loadOverview:async()=>{}};
  runInNewContext(src.slice(start,end)+'\nrenderAccountsTab();',context);
  const mapping=overview.accountMappings.find(m=>m.mapping_key===key);
  assert.ok(mapping);assert.equal(mf.mappingKey.value,key);
  const allowed=overview.accountCatalog.filter(a=>a.active&&a.account_type===mapping.requiredType);
  for(const a of allowed) assert.ok(mf.accountId.innerHTML.includes(a.id));
  for(const a of overview.accountCatalog.filter(a=>!a.active||a.account_type!==mapping.requiredType))
    assert.ok(!mf.accountId.innerHTML.includes(a.id));
  mf.accountId.value=accountId;await mf.accountId.trigger('change');
  mf.reviewed.checked=reviewed;mf.approved.checked=approved;mf.reason.value=reason;
  await mf.trigger('submit');
  return notice;
}
