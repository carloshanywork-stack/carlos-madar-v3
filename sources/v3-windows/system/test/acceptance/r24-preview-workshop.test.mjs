import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { previewBrowser } from '../helpers/preview-browser.mjs';
import { createWorkshopUiDriver } from '../helpers/exercise-workshop-ui.mjs';
import { exerciseQuotationUi } from '../helpers/exercise-quotation-ui.mjs';
import { calculateUnifiedQuote } from '../../src/workshop/unified-pricing-engine.mjs';

test('R24 shipped quote and workshop handlers complete a multi-product preview journey',async()=>{
  const b=previewBrowser(),quoteId='r24-quote';
  const initialCenter=await b.request('/api/v3/dashboard/command-center');
  const initialCash=await b.request('/api/v3/treasury/overview');
  await exerciseQuotationUi({materialId:'mat-acr-5',secondMaterialId:'mat-mdf-18',clientId:'c-1001',quoteId,
    apiRequest:b.request,submitOperation:b.submit,scenarioR15:true,sheetDimensions:[1220,2440],referencePrice:'1200',actualPrice:'1200',secondPrice:'900'});
  let q=b.state().quotations.find(x=>x.id===quoteId);
  assert.equal(q.total_piasters,1170000);assert.equal(q.tax_piasters,140000);assert.equal(q.shipping_piasters,30000);
  const request=async(path,options)=>b.request(path,options);
  const ui=await createWorkshopUiDriver(request,b.state().employees,b.window.fetch,'preview-owner',true);
  await ui.quoteAction('present',q);
  q=b.state().quotations.find(x=>x.id===quoteId);
  await ui.quote(quoteId,{depositEgp:'3000'});
  q=b.state().quotations.find(x=>x.id===quoteId);
  let o=b.state().workshopOrders.find(x=>x.id===q.work_order_id);
  const invoiceId=q.invoice_id;
  assert.equal(b.state().invoices.find(i=>i.id===invoiceId).remaining_piasters,870000);
  const version=()=>b.state().workshopOrders.find(x=>x.id===o.id).version;
  await ui.order('assign',o.id,version(),{employeeId:'prev-emp-2'});
  b.role('operations');
  assert.equal((await b.send('workshop.order.assign','workshop_order',o.id,{workOrderId:o.id,employeeId:'prev-emp-4'})).errorCode,'FORBIDDEN');
  const safe=(await b.request('/api/v3/workshop/orders/admin')).orders.find(x=>x.id===o.id);
  assert.ok(!('previewProducts' in safe)&&!('previewEstimatedCostPiasters' in safe)&&!('invoice_id' in safe));
  await ui.order('accept',o.id,version());await ui.order('start',o.id,version());
  o=b.state().workshopOrders.find(x=>x.id===o.id);
  assert.equal(o.status,'in_progress');assert.equal(o.material_issues.length,2);
  assert.equal((await b.send('workshop.order.start','workshop_order',o.id,{workOrderId:o.id})).status,'rejected');
  assert.equal((await b.request('/api/v3/inventory/overview')).stockBalances[0].quantity,'23');
  b.role('admin');
  for(const issue of o.material_issues) {
    await ui.order('issue-reconcile',issue.id,1,{consumed:'0.5',scrap:'0',returned:'0',offcutIds:'',
      offcutWidth:'1220',offcutLength:'1220',offcutX:'0',offcutY:'1220',reason:'باقي مستطيل تجريبي'});
  }
  assert.equal(b.state().offcuts.filter(x=>x.sourceIssueId).length,2);
  assert.ok(b.state().previewMaterialIssues.every(i=>i.status==='reconciled'));
  assert.equal((await b.send('workshop.material-issue.reconcile','workshop_material_issue',o.material_issues[0].id,
    {consumed:'1',scrap:'0',returned:'0',offcutIds:[],reason:'duplicate'})).errorCode,'WORKSHOP_ISSUE_NOT_OPEN');
  b.role('operations');
  for(const stage of o.accepted_scope.stageNames) {
    await ui.stage(o.id,version(),stage,'workshop.stage.start');
    await ui.stage(o.id,version(),stage,'workshop.stage.complete');
  }
  for(const item of o.production_items) await ui.production(o.id,version(),o.production_items,
    {quoteItemId:item.id,kind:'produced',quantity:String(item.required),reason:'إنتاج سليم'});
  await ui.order('complete',o.id,version());
  await ui.order('quality-photo',o.id,version());
  const photo=b.state().previewQualityEvidence.find(f=>f.orderId===o.id);
  assert.ok(b.window.madarPreviewQualityImage(photo.id,o.id).startsWith('data:image/svg+xml'));
  await ui.order('quality',o.id,version(),{decision:'approved',photoFileId:photo.id,reason:'فحص الجودة'});
  b.role('admin');
  await ui.delivery(o.id,version(),o.production_items,{deliveredItem0:'2',deliveredItem1:'2',customerAccepted:'true',shipmentMethod:'pickup'});
  await ui.order('preview-cost',o.id,version(),{otherCost:'200',reason:'تسوية التشغيل والشحن'});
  await ui.collect('c-1001','بنك تجريبي',invoiceId,'2026-12-01','8700');
  const state=b.state(),inv=state.invoices.find(i=>i.id===invoiceId),final=state.workshopOrders.find(x=>x.id===o.id);
  assert.equal(inv.status,'paid');assert.equal(inv.remaining_piasters,0);assert.equal(final.status,'delivered');
  assert.equal(final.previewFinalCost.materialPiasters,105000);assert.equal(final.previewFinalCost.piasters,125000);
  assert.equal(state.previewPayments.filter(p=>p.allocations.some(a=>a.invoiceId===invoiceId)).length,2);
  const center=await b.request('/api/v3/dashboard/command-center');
  assert.equal(Number(center.sources.finance.data.workshopTargetKpi.netWorkshopSalesPiasters)-
    Number(initialCenter.sources.finance.data.workshopTargetKpi.netWorkshopSalesPiasters),1000000);
  const cash=await b.request('/api/v3/treasury/overview');
  assert.equal(Number(cash.totals.totalInPiasters)-Number(initialCash.totals.totalInPiasters),1170000);
  const statement=await b.request('/api/v3/sales/customers/c-1001/statement');
  assert.equal(statement.invoices.find(i=>i.id===invoiceId).paid_piasters,1170000);
  const profit=await b.request('/api/v3/finance/profitability');
  assert.equal(profit.orderProfitability.find(x=>x.displayNumber===final.display_number).directProfitPiasters,905000);
  const reopened=previewBrowser(state);
  assert.equal((await reopened.request('/api/v3/sales/invoices')).invoices.find(i=>i.id===invoiceId).remaining_piasters,0);
  const retryId=randomUUID(),payload={amountPiasters:1,allocations:[{invoiceId,amountPiasters:1}]};
  assert.equal((await reopened.send('sales.payment.collect','payment','retry',payload,null,retryId)).status,'rejected');
  assert.equal((await reopened.send('workshop.delivery.confirm','workshop_order',o.id,{})).status,'rejected');
  reopened.role('operations');
  assert.equal((await reopened.send('sales.payment.collect','payment','x',payload)).errorCode,'FORBIDDEN');
  assert.throws(()=>reopened.window.madarPreviewQualityImage('wrong',o.id));
});

test('R24 rejects invalid stock, overlap, unauthorized actions and duplicate effects atomically',async()=>{
  const b=previewBrowser(),qid='r24-guards';
  const pricing={products:[{id:'p',description:'Guard frame',quantity:2,materials:[{materialId:'mat-acr-5',
    sheetWidthMm:1220,sheetLengthMm:2440,partWidthMm:500,partLengthMm:500,referenceUnitPricePiasters:120000,
    actualUnitCostPiasters:120000}]}]};
  const calc=calculateUnifiedQuote(pricing),items=calc.products.map(p=>({description:p.description,quantity:p.quantity,
    unitPricePiasters:Math.round(Number(p.finalNetSalePiasters)/Number(p.quantity))}));
  await b.submit('quotation.create','quotation',qid,{clientId:'c-1001',items,unifiedPricing:pricing});
  await b.submit('quotation.present','quotation',qid,{quotationId:qid});
  const approved=await b.submit('quotation.approve','quotation',qid,{quotationId:qid,depositAmountPiasters:100});
  const id=approved.workOrderId;
  await b.submit('workshop.order.assign','workshop_order',id,{workOrderId:id,employeeId:'prev-emp-4'},1);
  b.role('operations');
  assert.equal((await b.send('workshop.order.accept','workshop_order',id,{workOrderId:id},2)).errorCode,'FORBIDDEN');
  b.role('admin');await b.submit('workshop.order.accept','workshop_order',id,{workOrderId:id},2);
  const noStock=b.state();noStock.stockBalances[0].quantity='0';
  const c=previewBrowser(noStock),before=JSON.stringify(c.state());
  assert.equal((await c.send('workshop.order.start','workshop_order',id,{workOrderId:id},3)).errorCode,'WORKSHOP_STOCK_INSUFFICIENT');
  assert.equal(JSON.stringify(c.state()),before);
  const operationId=randomUUID(),start={workOrderId:id};
  const started=await b.send('workshop.order.start','workshop_order',id,start,3,operationId);
  assert.equal(started.status,'applied');
  assert.deepEqual(await b.send('workshop.order.start','workshop_order',id,start,3,operationId),started);
  assert.equal((await b.send('workshop.order.start','workshop_order',id,{workOrderId:'different'},3,operationId)).errorCode,'SYNC_OPERATION_CONFLICT');
  const issue=b.state().previewMaterialIssues[0],snapshot=JSON.stringify(b.state());
  const invalid={consumed:'0.5',scrap:'0',returned:'0',offcutIds:[],reason:'اختبار التداخل',
    previewOffcut:{x:0,y:0,width:1220,length:1220}};
  assert.equal((await b.send('workshop.material-issue.reconcile','workshop_material_issue',issue.id,invalid,1)).errorCode,'PREVIEW_OFFCUT_OVERLAP');
  assert.equal(JSON.stringify(b.state()),snapshot);
  b.role('operations');
  assert.equal((await b.send('workshop.material-issue.reconcile','workshop_material_issue',issue.id,invalid,1)).errorCode,'FORBIDDEN');
  assert.equal((await b.request('/api/v3/workshop/orders/admin')).orders.some(o=>o.id===id),false);
});

test('R24 local document preview prints the same amounts without external transport',()=>{
  const source=readFileSync(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
  const start=source.indexOf('function printSyntheticSection('),end=source.indexOf('async function renderInvoicesConsole(',start);
  assert.ok(start>=0&&end>start);
  class Element {
    constructor(){this.children=[];this.events={};this.classList=new Set();this.classList.add=this.classList.add.bind(this.classList);this.classList.remove=this.classList.delete.bind(this.classList);}
    append(...nodes){this.children.push(...nodes);}
    addEventListener(name,fn){this.events[name]=fn;}
    cloneNode(){const c=new Element();c.innerHTML=this.innerHTML;return c;}
    querySelectorAll(){return [];}
    remove(){this.removed=true;}
  }
  const body=new Element(),document={body,createElement:()=>new Element()};let printed;
  const window={madarPreviewMode:true,print(){printed=body.children.at(-1);}};
  const context={document,window,escapeHtmlSafe:String,fmtEgp:String};
  runInNewContext(source.slice(start,end),context);
  context.openSyntheticDocumentPreview({document_number:'INV',client_name:'Synthetic',items:[{description:'Frame',quantity:2,
    unit_price_piasters:300000,line_total_piasters:600000}],total_piasters:1170000,shipping_piasters:30000,
    tax_piasters:140000,paid_piasters:300000,remaining_piasters:870000},'invoice');
  const card=body.children[0].children[0];
  for(const amount of ['1170000','30000','140000','300000','870000']) assert.ok(card.innerHTML.includes(amount));
  card.children[0].events.click();assert.ok(printed);assert.ok(printed.removed);
  assert.equal(body.classList.has('preview-printing'),false);
});
