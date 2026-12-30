import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Run the production click handler with a small synthetic DOM. No browser or sockets.
const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
const start=source.indexOf("form.querySelector('#qt-sheet-calculate').addEventListener");
const end=source.indexOf('const updateTotal =',start);
assert.ok(start>=0 && end>start);
const handlerSource=source.slice(start,end);
function fields(values) {
  return {querySelector(selector) {
    if (!(selector in values)) throw new Error('Unexpected selector '+selector);
    return values[selector];
  }};
}
const field=(value,checked=false)=>({value,checked,dataset:{}});
function mount(apiRequest) {
  let click;
  const calculate={addEventListener:(event,fn)=>{if(event==='click') click=fn;}};
  const form=fields({
    '#qt-sheet-calculate':calculate,'#qt-share-sheets':field('',true),'#qt-sheet-mult':field('3'),
    '#qt-sheet-tax':field('0'),'#qt-discount-kind':field('percent'),'#qt-discount-value':field('0'),
    '#qt-sheet-overhead-pass':field('',false),'#qt-monthly-cost':field('500000'),
    '#qt-monthly-target':field('1500000'),'#qt-monthly-profit':field('500000')
  });
  function product(key,description,service) {
    return {dataset:{productKey:key},...fields({
      '[data-field="desc"]':field(description),'[data-field="qty"]':field('2'),
      '[data-field="discount-kind"]':field('amount'),'[data-field="discount-value"]':field('0'),
      '[data-field="multiplier"]':field(''),'[data-field="service-cost"]':field(service),
      '[data-field="external-cost"]':field(''),'[data-field="external-charge"]':field(''),
      '[data-field="sale-override"]':field(''),'[data-field="sale-reason"]':field(''),
      '[data-field="pack-lengthMm"]':field('200'),'[data-field="pack-widthMm"]':field('100'),
      '[data-field="pack-heightMm"]':field('20'),
      '[data-field="price"]':field('')
    })};
  }
  const products=[product('a','Frame','0'),product('b','Service','25')];
  const material=fields({
    '[data-sheet-product]':field('a'),'[data-sheet-material]':field('acrylic'),
    '[data-sheet-owned]':field('',false),
    ...Object.fromEntries(Object.entries({sheetWidthMm:'1000',sheetLengthMm:'1000',partWidthMm:'500',
      partLengthMm:'500',partsPerProduct:'1',marginMm:'0',kerfMm:'0',reference:'1000',actual:'900'})
      .map(([k,v])=>['[data-sheet-field="'+k+'"]',field(v)]))
  });
  const sheetRows={querySelectorAll:()=>[material]};
  const sheetPanel={querySelectorAll:()=>[],querySelector:()=>field('')};
  const sheetResult={};
  const context={form,itemsHost:{querySelectorAll:()=>products},sheetRows,sheetPanel,sheetResult,
    sheetRevision:0,appliedSheetPricing:null,appliedSheetUnitPrice:null,appliedSheetTotals:null,
    apiRequest,updateTotal:()=>{},fmtEgp:v=>String(v),escapeHtmlSafe:v=>String(v),BigInt};
  runInNewContext(handlerSource,context);
  return {click:()=>click(),context,products,sheetResult};
}
test('quote calculation sends linked material and service-only product with monthly basis',async()=>{
  let sent;
  const ui=mount(async(url,options)=>{
    assert.equal(url,'/api/v3/pricing/calculate-unified');
    sent=JSON.parse(options.body);
    return {products:[{description:'Frame',finalNetSalePiasters:'10000',materialRefPiasters:'5000',overheadPiasters:'0'},
      {description:'Service',finalNetSalePiasters:'6000',materialRefPiasters:'0',overheadPiasters:'0'}],
      estimatedCostPiasters:'6000',estimatedProfitPiasters:'10000',marginPercent:'62.5',
      netSaleBeforeTaxPiasters:'16000',taxPiasters:'0',grandTotalWithTaxPiasters:'16000'};
  });
  await ui.click();
  assert.equal(sent.products[0].materials[0].materialId,'acrylic');
  assert.equal(sent.products[1].serviceCostPiasters,2500);
  assert.equal(sent.products[1].materials.length,0);
  assert.equal(sent.overheadBasis.monthlySalesTargetPiasters,150000000);
  assert.equal(ui.products[0].querySelector('[data-field="price"]').value,'50.00');
  assert.ok(ui.context.appliedSheetPricing);
});
test('an edit while calculation is pending discards the stale response',async()=>{
  let finish;
  const ui=mount(()=>new Promise(resolve=>{finish=resolve;}));
  const pending=ui.click();
  ui.context.sheetRevision++;
  finish({products:[]});
  await pending;
  assert.equal(ui.context.appliedSheetPricing,null);
  assert.match(ui.sheetResult.textContent,/تغيرت بيانات الحساب/);
});

test('supplier charges and a reasoned price override are submitted independently',async()=>{
  let sent;
  const ui=mount(async(_url,options)=>{
    sent=JSON.parse(options.body);
    return {products:[{description:'Frame',finalNetSalePiasters:'10000',materialRefPiasters:'5000',overheadPiasters:'0',
      proposedSalePiasters:'15000',grossSalePiasters:'10000',manualOverrideReason:'Customer agreement'},
      {description:'Service',finalNetSalePiasters:'6000',materialRefPiasters:'0',overheadPiasters:'0'}],
      estimatedCostPiasters:'6000',estimatedProfitPiasters:'10000',marginPercent:'62.5',
      netSaleBeforeTaxPiasters:'16000',taxPiasters:'0',grandTotalWithTaxPiasters:'16000'};
  });
  const row=ui.products[0];
  row.querySelector('[data-field="external-cost"]').value='20';
  row.querySelector('[data-field="external-charge"]').value='35';
  row.querySelector('[data-field="sale-override"]').value='100';
  await ui.click();
  assert.match(ui.sheetResult.textContent,/سبب تعديل السعر/);
  row.querySelector('[data-field="sale-reason"]').value='Customer agreement';
  await ui.click();
  assert.equal(sent.products[0].externalActualCostPiasters,2000);
  assert.equal(sent.products[0].externalChargePiasters,3500);
  assert.equal(sent.products[0].manualSaleOverridePiasters,10000);
  assert.equal(sent.products[0].manualOverrideReason,'Customer agreement');
  assert.match(ui.sheetResult.innerHTML,/فرق التعديل/);
});

test('automatic packaging submits actual roll settings and parcel limits',async()=>{
  let sent;
  const ui=mount(async(_url,options)=>{
    sent=JSON.parse(options.body);
    return {products:[{description:'Frame',finalNetSalePiasters:'10000',materialRefPiasters:'5000',overheadPiasters:'0'},
      {description:'Service',finalNetSalePiasters:'6000',materialRefPiasters:'0',overheadPiasters:'0'}],
      estimatedCostPiasters:'6000',estimatedProfitPiasters:'10000',marginPercent:'62.5',
      netSaleBeforeTaxPiasters:'16000',taxPiasters:'0',grandTotalWithTaxPiasters:'16000'};
  });
  const roll={dataset:{packRoll:'bubble'},...fields({'[data-roll-enabled]':field('',true),
    ...Object.fromEntries(Object.entries({price:'100',usableLengthMm:'10000',usableWidthMm:'300',overlapMm:'0',
      layers:'1',seamAllowanceMm:'0',endCoverageMm:'0'}).map(([k,v])=>['[data-roll-field="'+k+'"]',field(v)]))})};
  ui.context.sheetPanel={...fields({'#qt-auto-packaging':field('',true),
    '[data-parcel-max="lengthMm"]':field('300'),'[data-parcel-max="widthMm"]':field('150'),
    '[data-parcel-max="heightMm"]':field('60'),'[data-sheet-cost="overheadPiasters"]':field('')}),
    querySelectorAll:selector=>selector==='[data-pack-roll]'?[roll]:[]};
  await ui.click();
  assert.equal(sent.products[0].packagingPlan.rolls[0].rollPricePiasters,'10000');
  assert.equal(sent.products[1].packagingPlan.maxParcel.heightMm,60);
  assert.equal(sent.products[0].packagingPlan.unit.heightMm,20);
  assert.equal(sent.products[0].packagingPiasters,undefined);
});

test('sheet toggle loads active materials once and add buttons append their rows',async()=>{
  const begin=source.indexOf("form.querySelector('#qt-sheet-toggle').addEventListener");
  const end=source.indexOf('const onSheetInput =',begin);
  assert.ok(begin>=0 && end>begin);
  const events={}; let loads=0, invalidations=0; const added=[];
  const sheetPanel={hidden:true}, sheetRows={children:[]};
  const context={form:fields({
    '#qt-sheet-toggle':{addEventListener:(_,fn)=>events.toggle=fn},
    '#qt-sheet-add':{addEventListener:(_,fn)=>events.add=fn}
  }),sheetPanel,sheetRows,itemsHost:{querySelectorAll:()=>[]},sheetResult:{},
    state:{inventoryOverview:{references:{materials:[{id:'a',unit:'sheet',status:'active'},
      {id:'b',unit:'sheet',status:'inactive'},{id:'c',unit:'roll',status:'active'}]}}},
    ensureInventoryLoaded:async()=>{loads++;},addSheetRow:m=>{added.push(m);sheetRows.children.push({});},
    invalidateSheet:()=>{invalidations++;}};
  runInNewContext(source.slice(begin,end),context);
  await events.toggle();
  assert.equal(sheetPanel.hidden,false); assert.equal(loads,1);
  assert.equal(added[0].length,1); assert.equal(added[0][0].id,'a');
  events.add(); assert.equal(added.length,2); assert.equal(invalidations,1);
  await events.toggle(); await events.toggle(); assert.equal(loads,1);
  const line=source.match(/form\.querySelector\('#qt-add-item'\)\.addEventListener\('click', \(\) => addItemRow\(\{ quantity: '1' \}\)\);/);
  assert.ok(line); let add,quantity;
  runInNewContext(line[0],{form:fields({'#qt-add-item':{addEventListener:(_,fn)=>add=fn}}),
    addItemRow:row=>quantity=row.quantity});
  add(); assert.equal(quantity,'1');
});
