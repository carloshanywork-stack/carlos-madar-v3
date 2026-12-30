import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFile } from 'node:fs/promises';

// Exercise the shipped calculation and submit handlers against an injected API.
// This is a DOM event harness, not browser rendering or visual acceptance.
export async function exerciseQuotationUi({materialId,secondMaterialId,clientId,quoteId,apiRequest,submitOperation,draft=null,clientBranchId=null,estimateApproved=true,expectFailure=false,referencePrice='1000',actualPrice='1000',scenarioR15=false,sheetDimensions=null,secondPrice=null}) {
  const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
  const clickStart=source.indexOf("form.querySelector('#qt-sheet-calculate').addEventListener");
  const clickEnd=source.indexOf('const updateTotal =',clickStart);
  const submitStart=source.indexOf("form.addEventListener('submit'",clickEnd);
  const submitEnd=source.indexOf('\n    };',submitStart);
  assert.ok(clickStart>=0 && clickEnd>clickStart && submitStart>clickEnd && submitEnd>submitStart);
  const field=(value='',checked=false)=>({value,checked,dataset:{}});
  const select=values=>({querySelector(selector) {
    if (!(selector in values)) throw new Error('Unexpected selector '+selector);
    return values[selector];
  }});
  const events={};
  const error={hidden:true};
  const form={...select({
    '#qt-sheet-calculate':{addEventListener:(name,fn)=>{events[name]=fn;}},
    '#qt-share-sheets':field('',true),'#qt-sheet-mult':field('3'),'#qt-sheet-tax':field('14'),
    '#qt-discount-kind':field('percent'),'#qt-discount-value':field('2'),
    '#qt-sheet-overhead-pass':field('',false),'#qt-monthly-cost':field('500000'),
    '#qt-monthly-target':field('1500000'),'#qt-monthly-profit':field('500000'),
    '#qt-margin-approval':field('',false),'#qt-margin-reason':field(''),
    '#qt-estimate-approval':field('',estimateApproved),'#qt-estimate-reason':field(estimateApproved?'Synthetic owner estimate approval':''),
    '[data-role="err"]':error
  }),addEventListener:(name,fn)=>{events[name]=fn;}};
    const products=[['a','Frame'],['b','Panel']].map(([key,description])=>({
    dataset:{productKey:key},...select({
      '[data-field="desc"]':field(description),'[data-field="qty"]':field('2'),
      '[data-field="price"]':field(''),'[data-field="discount-kind"]':field('amount'),
      '[data-field="discount-value"]':field(scenarioR15?'0':'1'),'[data-field="multiplier"]':field(''),
      '[data-field="service-cost"]':field('0'),
      '[data-field="pack-lengthMm"]':field('200'),'[data-field="pack-widthMm"]':field('100'),
      '[data-field="pack-heightMm"]':field('20'),
      '[data-field="external-cost"]':field(''),'[data-field="external-charge"]':field(''),
      '[data-field="sale-override"]':field(scenarioR15?(key==='a'?'6000':'4000'):''),'[data-field="sale-reason"]':field(scenarioR15?'Synthetic agreed price':'')
    })
  }));
  const materials=[['a','500','500'],['b','250','500']].map(([key,w,l])=>select({
    '[data-sheet-product]':field(key),'[data-sheet-material]':field(key==='a' ? materialId : secondMaterialId),'[data-sheet-owned]':field('',false),
    ...Object.fromEntries(Object.entries({sheetWidthMm:String(sheetDimensions?.[0]||1000),sheetLengthMm:String(sheetDimensions?.[1]||1000),partWidthMm:w,partLengthMm:l,
      partsPerProduct:'1',marginMm:'0',kerfMm:'0',reference:key==='b'&&secondPrice?secondPrice:referencePrice,actual:key==='b'&&secondPrice?secondPrice:actualPrice})
      .map(([key,value])=>['[data-sheet-field="'+key+'"]',field(value)]))
  }));
  const backdrop={removed:false,remove(){this.removed=true;}};
  const roll={dataset:{packRoll:'bubble'},...select({'[data-roll-enabled]':field('',true),
    ...Object.fromEntries(Object.entries({price:'100',usableLengthMm:'10000',usableWidthMm:'300',overlapMm:'0',
      layers:'1',seamAllowanceMm:'0',endCoverageMm:'0'}).map(([key,value])=>['[data-roll-field="'+key+'"]',field(value)]))})};
  const panel={hidden:false,...select({'#qt-auto-packaging':field('',!scenarioR15),
    '[data-parcel-max="lengthMm"]':field('300'),'[data-parcel-max="widthMm"]':field('150'),
    '[data-parcel-max="heightMm"]':field('60'),'[data-sheet-cost="overheadPiasters"]':field(scenarioR15?'0':''),
    '[data-sheet-cost="packagingPiasters"]':field('0')}),
    querySelectorAll:selector=>selector==='[data-pack-roll]' ? [roll] : selector==='[data-sheet-cost]'&&scenarioR15 ?
      [{dataset:{sheetCost:'shippingCollectedPiasters'},value:'300'},{dataset:{sheetCost:'shippingActualCostPiasters'},value:'200'},
       {dataset:{sheetCost:'overheadPiasters'},value:'0'}] : []};
  class FormData { get(key) { return {clientId,clientBranchId,displayNumber:'Q-UI-INTEGRATION',validUntil:''}[key]; } }
  if(scenarioR15) {form.querySelector('#qt-discount-value').value='0';}
  const context={draft,form,itemsHost:{querySelectorAll:()=>products},sheetRows:{querySelectorAll:()=>materials},
    sheetPanel:panel,sheetResult:{},
    sheetRevision:0,appliedSheetPricing:null,appliedSheetUnitPrice:null,appliedSheetTotals:null,
    apiRequest,submitV3SyncOperation:submitOperation,backdrop,FormData,crypto:{randomUUID:()=>quoteId},
    updateTotal:()=>{},renderQuotationsConsole:async()=>{},statusFilter:'',fmtEgp:String,escapeHtmlSafe:String};
  runInNewContext(source.slice(clickStart,clickEnd)+source.slice(submitStart,submitEnd),context);
  await events.click();
  assert.ok(context.appliedSheetPricing,context.sheetResult.textContent);
  await events.submit({preventDefault(){}});
  if(expectFailure){assert.equal(error.hidden,false);assert.ok(error.textContent);return error.textContent;}
  assert.equal(backdrop.removed,true,error.textContent);
}
