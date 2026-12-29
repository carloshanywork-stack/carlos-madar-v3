import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { createPreviewContracts } from '../../apps/web/assets/preview-contracts.mjs';
import { calculateExactSheetGrid, calculateWorkshopPriceV2, compareCuttingPlansV2 } from '../../src/workshop/owner-policy-v2.mjs';
import { calculateSheetQuote } from '../../src/workshop/sheet-quote-pricing.mjs';
import { calculateUnifiedQuote } from '../../src/workshop/unified-pricing-engine.mjs';
import { ACCOUNT_MAPPING_POLICY } from '../../src/finance/account-mapping-policy.mjs';
import { computeWorkshopTargetKpi, cairoBusinessMonth } from '../../src/dashboard/workshop-target-kpi.mjs';

// Run the actual preview router in a synthetic browser. No browser, socket or transport is created.
function browser(initialState) {
  const storage = new Map();
  if (initialState) storage.set('madar-v3-preview-state-v1',JSON.stringify(initialState));
  const localStorage = { getItem:k=>storage.get(k)??null, setItem:(k,v)=>storage.set(k,String(v)), removeItem:k=>storage.delete(k) };
  const location = { href:'https://preview.invalid/', origin:'https://preview.invalid' };
  const window = { fetch:()=>{ throw Error('Unexpected native fetch'); } };
  const document = { readyState:'loading', addEventListener(){}, documentElement:{} };
  const source = readFileSync(new URL('../../apps/web/assets/preview-shim.mjs',import.meta.url),'utf8')
    .replace(/^import[\s\S]*?;\r?\n/gm,'');
  runInNewContext(source,{ window, document, localStorage, location, URL, Response, structuredClone,
    crypto:{randomUUID}, MutationObserver:class { observe(){} }, queueMicrotask,
    createPreviewContracts, calculateExactSheetGrid, calculateWorkshopPriceV2, compareCuttingPlansV2,
    calculateSheetQuote, calculateUnifiedQuote, ACCOUNT_MAPPING_POLICY, computeWorkshopTargetKpi, cairoBusinessMonth, console });
  const request = async (path, method='GET', body) => {
    const r=await window.fetch(path,{method,...(body===undefined?{}:{body:JSON.stringify(body)})});
    return {status:r.status, body:await r.json()};
  };
  const send = async (command, entityType, entityId, payload={}, baseVersion=null, operationId=randomUUID()) => {
    const r=await request('/api/v3/sync/push','POST',{operations:[{command,envelope:{operationId,entityType,entityId,
      schemaVersion:1,baseVersion,occurredAt:'2026-12-01T10:00:00Z'},payload}]});
    return r.body.results[0].response;
  };
  return {window,storage,request,send,state:()=>JSON.parse(storage.get('madar-v3-preview-state-v1')),
    role:r=>storage.set('madar-v3-preview-role',r)};
}

test('R23 blocks native transport, unsupported writes and role leaks before changes',async()=>{
  const b=browser(), initial=JSON.stringify(b.state());
  for(const path of ['https://other.invalid/api/v3/health','/outside','//other.invalid/api/v3/health'])
    assert.equal((await b.request(path)).status,503);
  assert.equal((await b.request('/api/v3/clients/c-1001/merge','POST',{sourceClientId:'c-1002',reason:'test'})).status,409);
  assert.throws(()=>b.window.madarPreviewCheck('quotation.clone',{priceMode:'current'}),/غير متاحة/);
  assert.throws(()=>b.window.madarPreviewCheck('payroll.payment.create',{}),/غير متاحة/);
  b.role('operations');
  assert.equal((await b.request('/api/v3/sales/invoices')).status,403);
  assert.equal((await b.request('/api/v3/dashboard/command-center')).status,403);
  const orders=(await b.request('/api/v3/workshop/orders/admin')).body.orders;
  assert.ok(orders.every(o=>!('invoice_id' in o)&&!('unified_pricing' in o)));
  const inv=(await b.request('/api/v3/inventory/overview')).body;
  assert.equal(inv.lastActualPrices.length,0);
  assert.ok(inv.offcuts.every(o=>!('bookValuePiasters' in o)));
  assert.equal((await b.send('quotation.create','quotation','x',{})).errorCode,'FORBIDDEN');
  b.role('rep');
  assert.equal((await b.request('/api/v3/payroll/overview')).status,403);
  const machines=(await b.request('/api/v3/maintenance/directory?entity=machines')).body.items;
  assert.deepEqual(Array.from(machines,m=>m.id),['mc-1','mc-2']);
  assert.equal((await b.request('/api/v3/clients/c-1001/profile')).status,403);
  assert.equal(JSON.stringify(b.state()),initial);
});

test('R23 merge requires confirmation, preserves linked records and rejects collisions atomically',async()=>{
  const b=browser(), before=b.state();
  const merged=await b.request('/api/v3/clients/c-1001/merge','POST',{sourceClientId:'c-1002',reason:'Synthetic merge',confirmed:true});
  assert.equal(merged.body.status,'merged');
  const after=b.state(), target=after.clients.find(c=>c.id==='c-1001');
  assert.equal(target.branches.length,3);
  assert.equal(after.clients.find(c=>c.id==='c-1002').status,'inactive');
  assert.equal(after.quotations.find(q=>q.id==='qt-101').client_id,'c-1001');
  assert.equal(after.invoices.find(i=>i.id==='inv-103').client_id,'c-1001');
  assert.equal(after.machines.find(m=>m.id==='mc-5').clientId,'c-1001');
  const collision=structuredClone(before);
  collision.areas.push({id:'collision',clientId:'c-1002',name:'القاهرة الجديدة',status:'active'});
  const c=browser(collision);
  const rejected=await c.request('/api/v3/clients/c-1001/merge','POST',{sourceClientId:'c-1002',reason:'Synthetic merge',confirmed:true});
  assert.equal(rejected.body.error.code,'CLIENT_MERGE_CONFLICT');
  assert.equal(JSON.stringify(c.state()),JSON.stringify(collision));
});

test('R23 previous quote version needs acknowledgement and keeps its original price',async()=>{
  const b=browser(), id='version-r23';
  const data={clientId:'c-1001',items:[{description:'Frame',quantity:2,unitPricePiasters:10000}]};
  await b.send('quotation.create','quotation',id,data);
  await b.send('quotation.present','quotation',id,{quotationId:id});
  const version=b.state().quotations.find(q=>q.id===id).versions[0].id;
  await b.send('quotation.revise','quotation',id,{quotationId:id});
  await b.send('quotation.draft.save','quotation',id,{...data,quotationId:id,items:[{...data.items[0],unitPricePiasters:15000}]});
  assert.equal((await b.send('quotation.approve','quotation',id,{quoteVersionId:version,depositAmountPiasters:0,depositExemptionReason:'Synthetic credit'})).errorCode,'QUOTE_VERSION_REVIEW_REQUIRED');
  const approved=await b.send('quotation.approve','quotation',id,{quoteVersionId:version,acknowledgePreviousVersion:true,
    depositAmountPiasters:0,depositExemptionReason:'Synthetic credit'});
  assert.equal(approved.status,'applied');
  assert.equal(b.state().invoices.find(i=>i.id===approved.invoiceId).total_piasters,20000);
});

test('R23 old and current copies retain distinct prices and reject missing material prices',async()=>{
  const b=browser(), q='priced-r23';
  const pricing={products:[{id:'p',description:'Frame',quantity:1,materials:[{
    materialId:'mat-acr-5',referenceUnitPricePiasters:100000,actualUnitCostPiasters:100000}]}]};
  const calc=calculateUnifiedQuote(pricing);
  const items=[{description:'Frame',quantity:1,unitPricePiasters:Number(calc.products[0].finalNetSalePiasters)}];
  await b.send('quotation.create','quotation',q,{clientId:'c-1001',items,unifiedPricing:pricing});
  assert.equal((await b.send('quotation.clone','quotation','old-r23',{sourceQuotationId:q,priceMode:'old'})).status,'applied');
  assert.equal((await b.send('quotation.clone','quotation','current-r23',{sourceQuotationId:q,priceMode:'current'})).status,'applied');
  const rows=b.state().quotations;
  assert.equal(rows.find(r=>r.id==='old-r23').unified_pricing.products[0].materials[0].referenceUnitPricePiasters,100000);
  assert.equal(rows.find(r=>r.id==='current-r23').unified_pricing.products[0].materials[0].referenceUnitPricePiasters,120000);
  assert.equal(rows.find(r=>r.id===q).unified_pricing.products[0].materials[0].referenceUnitPricePiasters,100000);
  const invalid=structuredClone(pricing); invalid.products[0].materials[0].referenceUnitPricePiasters=0;
  assert.equal((await b.send('quotation.create','quotation','invalid-r23',{clientId:'c-1001',items,unifiedPricing:invalid})).errorCode,'MATERIAL_PRICE_MISSING');
});

test('R23 sheet quote uses the shared rounded total and rejects stale inputs',async()=>{
  const b=browser(), pricing={quantity:5,materials:[{materialId:'mat-acr-5',sheetWidthMm:1220,sheetLengthMm:2440,
    partWidthMm:500,partLengthMm:500,referenceUnitPricePiasters:120000,actualUnitCostPiasters:120000}],
    shippingCollectedPiasters:30000,taxRatePercent:'14'};
  const calc=calculateSheetQuote(pricing);
  const payload={clientId:'c-1001',sheetPricing:pricing,items:[{description:'Sheet',quantity:5,unitPricePiasters:calc.unitPricePiasters}]};
  assert.equal((await b.send('quotation.create','quotation','sheet-bad',{...payload,items:[{...payload.items[0],unitPricePiasters:1}]})).errorCode,'QUOTE_CALC_MISMATCH');
  assert.equal((await b.send('quotation.create','quotation','sheet-ok',payload)).status,'applied');
  const row=b.state().quotations.find(q=>q.id==='sheet-ok');
  assert.equal(row.total_piasters,Number(calc.totalPiasters));
  assert.equal(row.line_total_piasters,Number(calc.netPiasters)-30000);
});

test('R23 unified quote, deposit, final collection and monthly KPI reconcile after reload',async()=>{
  const b=browser();
  const pricing={products:[{id:'p1',description:'Frame',quantity:2,materials:[],serviceCostPiasters:100000},
    {id:'p2',description:'Stand',quantity:1,materials:[],serviceCostPiasters:200000}],
    shippingCollectedPiasters:30000,shippingActualCostPiasters:20000,taxRatePercent:'14',shippingTaxable:false};
  const calc=calculateUnifiedQuote(pricing);
  const items=calc.products.map(p=>({description:p.description,quantity:p.quantity,
    unitPricePiasters:Math.round(Number(p.finalNetSalePiasters)/Number(p.quantity))}));
  const q='quote-r23', payload={clientId:'c-1001',items,unifiedPricing:pricing,expectedTotals:{
    grandTotalWithTaxPiasters:calc.grandTotalWithTaxPiasters,workshopSalesKpiPiasters:calc.workshopSalesKpiPiasters}};
  const bad=await b.send('quotation.create','quotation',q,{...payload,expectedTotals:{grandTotalWithTaxPiasters:'1'}});
  assert.equal(bad.status,'rejected');
  assert.equal((await b.send('quotation.create','quotation',q,payload)).status,'applied');
  assert.equal((await b.send('quotation.present','quotation',q,{quotationId:q})).status,'applied');
  const approved=await b.send('quotation.approve','quotation',q,{quotationId:q,depositAmountPiasters:300000});
  assert.equal(approved.status,'applied');
  const total=Number(calc.grandTotalWithTaxPiasters), id=approved.invoiceId;
  let state=b.state(), invoice=state.invoices.find(i=>i.id===id);
  assert.equal(invoice.total_piasters,total);
  assert.equal(invoice.remaining_piasters,total-300000);
  assert.equal(invoice.tax_piasters,Number(calc.taxPiasters));
  assert.equal(invoice.shipping_piasters,30000);
  const opId=randomUUID(), collect={amountPiasters:total-300000,allocations:[{invoiceId:id,amountPiasters:total-300000}]};
  const first=await b.send('sales.payment.collect','payment','pay-r23',collect,null,opId);
  assert.equal(first.status,'applied');
  assert.equal((await b.send('sales.payment.collect','payment','pay-r23',collect,null,opId)).paymentId,first.paymentId);
  assert.equal((await b.send('sales.payment.collect','payment','pay-r23',{...collect,amountPiasters:1},null,opId)).errorCode,'SYNC_OPERATION_CONFLICT');
  assert.equal((await b.send('sales.payment.collect','payment','over',collect)).errorCode,'SALES_OVERPAYMENT_FORBIDDEN');
  state=b.state(); invoice=state.invoices.find(i=>i.id===id);
  assert.equal(invoice.remaining_piasters,0);
  assert.equal(state.previewPayments.filter(p=>p.id===first.paymentId).length,1);
  const center=(await b.request('/api/v3/dashboard/command-center')).body;
  assert.equal(Number(center.sources.finance.data.workshopTargetKpi.netWorkshopSalesPiasters),
    1000000+520000+Number(calc.workshopSalesKpiPiasters));
});

test('R23 draft and archive preserve references and reject active stock and missing exit',async()=>{
  const b=browser(), q='draft-r23';
  assert.equal((await b.send('quotation.draft.save','quotation',q,{items:[{description:'Draft',quantity:1,unitPricePiasters:10000}]})).status,'applied');
  assert.equal((await b.send('quotation.present','quotation',q,{quotationId:q})).status,'rejected');
  assert.equal((await b.send('quotation.client.change','quotation',q,{clientId:'c-1002'})).status,'applied');
  assert.equal((await b.send('directory.client.archive','client','c-1002',{reason:'Synthetic archive'},1)).status,'applied');
  assert.ok(b.state().quotations.some(x=>x.client_id==='c-1002'));
  assert.equal((await b.send('quotation.present','quotation',q,{quotationId:q})).errorCode,'CLIENT_ARCHIVED');
  assert.ok(!(await b.request('/api/v3/sales/clients')).body.clients.some(c=>c.id==='c-1002'));
  assert.equal((await b.send('inventory.material.archive','material','mat-acr-5',{reason:'Synthetic archive'})).errorCode,'MATERIAL_IN_USE');
  assert.equal((await b.send('payroll.employee.archive','employee','prev-emp-4',{reason:'Synthetic archive'})).errorCode,'EMPLOYEE_EXIT_REQUIRED');
});

test('R23 delivery and carrier settlements require approved mappings and never duplicate cash',async()=>{
  const b=browser();
  assert.equal((await b.send('workshop.delivery.confirm','workshop_order','wo-101',{deliveredQuantity:'2',customerAccepted:true})).errorCode,'DELIVERY_NOT_READY');
  const delivery={deliveredQuantity:'1',customerAccepted:true,shipment:{method:'carrier',carrierName:'Synthetic',
    costPiasters:20000,collectedPiasters:30000,trackingNumber:'TEST'}};
  assert.equal((await b.send('workshop.delivery.confirm','workshop_order','wo-102',{...delivery,deliveredQuantity:'0'})).status,'rejected');
  const cashBefore=b.state().treasuryEntries.length;
  const d=await b.send('workshop.delivery.confirm','workshop_order','wo-102',delivery,3);
  assert.equal(d.status,'applied'); assert.equal(b.state().treasuryEntries.length,cashBefore);
  const overview=(await b.request('/api/v3/v5/overview')).body;
  assert.equal(overview.shipmentFinance[0].delivery_id,d.deliveryId);
  assert.equal(overview.shipmentFinance[0].carrier_name,'Synthetic');
  const settle=(payload,id=randomUUID())=>b.send('workshop.shipment.finance','workshop_shipment',d.deliveryId,payload,null,id);
  const cost={kind:'cost_approve',amountPiasters:20000,reason:'Synthetic approval'};
  assert.equal((await settle(cost)).errorCode,'FINANCE_ACCOUNT_MAPPING_REQUIRED');
  assert.equal((await b.send('finance.catalog.initialize','account_catalog','catalog')).status,'applied');
  let accounts=b.state().previewAccounts;
  const map=async(key,type)=>b.send('finance.catalog.save','account_catalog',key,{kind:'mapping',mappingKey:key,
    accountId:accounts.find(a=>a.account_type===type).id,approved:true,reviewed:true,reason:'Synthetic review'});
  assert.equal((await map('carrier_shipping_expense','asset')).errorCode,'ACCOUNT_TYPE_MISMATCH');
  for(const [key,type] of [['carrier_shipping_expense','expense'],['carrier_payable','liability'],['treasury_cash','asset']])
    assert.equal((await map(key,type)).status,'applied');
  const approved=await settle(cost); assert.equal(approved.status,'applied');
  const payment={kind:'carrier_payment',parentId:approved.eventId,amountPiasters:12000,reason:'Synthetic payment'};
  const opId=randomUUID(), paid=await settle(payment,opId);
  assert.equal(paid.status,'applied'); assert.equal((await settle(payment,opId)).eventId,paid.eventId);
  assert.equal((await settle({...payment,amountPiasters:9000})).errorCode,'SHIPMENT_EXCEEDS_BALANCE');
  assert.equal((await settle({kind:'reversal',parentId:approved.eventId,reason:'Synthetic reversal'})).status,'rejected');
  assert.equal((await settle({kind:'reversal',parentId:paid.eventId,reason:'Synthetic reversal'})).status,'applied');
  assert.equal(b.state().treasuryEntries.length,cashBefore+2);
  assert.equal(b.state().previewJournals.length,3);
  b.role('operations');
  assert.equal((await settle(cost)).errorCode,'FORBIDDEN');
});

test('R23 quote totals and shipment receipt allocation preserve tax and cash separately',async()=>{
  let b=browser();
  const pricing={products:[{id:'p',description:'Synthetic frame',quantity:1,materials:[],serviceCostPiasters:300000,
    manualSaleOverridePiasters:1000000,manualOverrideReason:'Synthetic agreed price'}],
    shippingCollectedPiasters:30000,shippingActualCostPiasters:20000,shippingTaxable:false,taxRatePercent:'14'};
  const calc=calculateUnifiedQuote(pricing);
  assert.equal(Number(calc.grandTotalWithTaxPiasters),1170000);
  const q='quote-example', payload={clientId:'c-1001',unifiedPricing:pricing,
    items:[{description:'Synthetic frame',quantity:1,unitPricePiasters:1000000}]};
  assert.equal((await b.send('quotation.create','quotation',q,payload)).status,'applied');
  await b.send('quotation.present','quotation',q,{quotationId:q});
  const approved=await b.send('quotation.approve','quotation',q,{quotationId:q,depositAmountPiasters:300000});
  assert.equal(approved.status,'applied');
  const state=b.state(), order=state.workshopOrders.find(o=>o.id===approved.workOrderId);
  assert.equal(state.invoices.find(i=>i.id===approved.invoiceId).remaining_piasters,870000);
  // Synthetic prior quality approval represents a fixture, not an uploaded image.
  order.status='ready'; order.quality_approved=true; order.quality_photo_id='synthetic-photo';
  state.previewQualityEvidence.push({id:'synthetic-photo',orderId:order.id,accepted:true});
  b=browser(state);
  const item=order.production_items[0];
  const delivered=await b.send('workshop.delivery.confirm','workshop_order',order.id,{
    deliveredQuantity:'1',deliveredItems:[{quoteItemId:item.id,quantity:'1'}],customerAccepted:true,
    shipment:{method:'carrier',carrierName:'Synthetic',costPiasters:20000,collectedPiasters:30000}});
  assert.equal(delivered.status,'applied');
  const collection=await b.send('sales.payment.collect','payment','final-payment',{
    amountPiasters:870000,allocations:[{invoiceId:approved.invoiceId,amountPiasters:870000}]});
  const cashCount=b.state().treasuryEntries.length;
  const link={kind:'receipt_link',paymentId:collection.paymentId,invoiceId:approved.invoiceId,
    amountPiasters:30000,reason:'Synthetic allocation'};
  assert.equal((await b.send('workshop.shipment.finance','workshop_shipment',delivered.deliveryId,link)).status,'applied');
  assert.equal((await b.send('workshop.shipment.finance','workshop_shipment',delivered.deliveryId,link)).errorCode,'SHIPMENT_RECEIPT_EXCEEDS');
  assert.equal(b.state().treasuryEntries.length,cashCount);
  const center=(await b.request('/api/v3/dashboard/command-center')).body;
  assert.equal(Number(center.sources.finance.data.workshopTargetKpi.netWorkshopSalesPiasters),2520000);
});

test('R23 storage failure rolls back and unavailable files never render fake PDFs',async()=>{
  const b=browser(), before=JSON.stringify(b.state());
  const original=b.storage.set;
  b.storage.set=()=>{throw Error('Storage unavailable');};
  const r=await b.send('directory.client.archive','client','c-1004',{reason:'Synthetic archive'});
  assert.equal(r.status,'rejected');
  b.storage.set=original;
  assert.equal(JSON.stringify(b.state()),before);
  assert.equal((await b.request('/api/v3/sales/quotations/qt-101/pdf')).status,501);
  assert.equal((await b.request('/api/v3/files/transfers','POST',{})).status,501);
});

test('R23 static preview copy graph includes each browser module and no native fetch fallback',()=>{
  const root=new URL('../../',import.meta.url);
  const read=p=>readFileSync(new URL(p,root),'utf8');
  const build=read('scripts/build-vercel-preview.mjs');
  const shim=read('apps/web/assets/preview-shim.mjs');
  assert.ok(build.includes(" 'assets/preview-contracts.mjs'".trim()));
  assert.ok(build.includes("readFile(resolve(web, 'assets/preview-shim.mjs')"));
  assert.ok(!shim.includes('nativeFetch') && !shim.includes('return window.fetch('));
  for (const match of shim.matchAll(/from ['"](\.\/[^'"]+)['"]/g)) {
    const spec=match[1];
    if (spec.startsWith('./policy/')) {
      const src=spec.replace('./policy/','');
      assert.ok(build.includes("'"+src+"'"),'Missing copied source '+src);
      const source=read('src/'+src);
      for (const dep of source.matchAll(/from ['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const path=resolve('src',dirname(src),dep[1]).replaceAll('\\','/').replace(/^.*\/src\//,'');
        assert.ok(build.includes("'"+path+"'"),'Missing transitive copy '+path);
      }
    } else {
      assert.ok(build.includes("'assets/"+spec.slice(2)+"'"),'Missing web asset '+spec);
      read('apps/web/assets/'+spec.slice(2));
    }
  }
});
