import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import JSZip from 'jszip';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import {createSandbox,loadApp} from './integrated-bootstrap-14.mjs';
import {issueOwnerActivation} from '../server/update-runtime/auth.mjs';

const sandbox=createSandbox(),{db}=sandbox, origin='https://update.example.invalid';
const app=await loadApp(db,{origin,nativeSigningKey:randomBytes(48).toString('hex')});
const server=createServer((req,res)=>{
  if(req.headers['x-synthetic-drop-response']==='1') {
    const end=res.end.bind(res);
    res.end=(...args)=>{if(res.statusCode===201) {req.socket.destroy();return res;}return end(...args);};
  }
  app(req,res);
});
server.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const base='http://127.0.0.1:'+server.address().port;
let cookie='',requests=0;
async function call(method,path,body,{status=200,auth=cookie,key=randomUUID(),native=false}={}) {
  const headers={'Content-Type':'application/json','Idempotency-Key':key};
  if(native) {headers['x-madar-native-client']='android';if(auth) headers.Authorization='Bearer '+auth;}
  else {headers.Origin=origin;if(auth) headers.Cookie=auth;}
  const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  const data=await r.json();requests++;
  assert.equal(r.status,status,method+' '+path+' '+JSON.stringify(data));
  return {data,headers:r.headers};
}
try {
  const password='Synthetic-14-password-123!';
  await call('POST','/api/v3/setup/admin',{login:'owner14',password,passwordConfirmation:password,activationToken:issueOwnerActivation(db)});
  cookie=(await call('POST','/api/v3/auth/sessions',{login:'owner14',password})).headers.get('set-cookie').split(';')[0];
  const account={fullName:'Synthetic workshop',role:'workshop',regions:[],password,passwordConfirmation:password};
  for(const role of ['operations','supervisor','sales','purchasing','finance','accountant','technician'])
    await call('POST','/api/v3/admin/accounts',{...account,login:'bad-'+role,role},{status:400});
  await call('POST','/api/staff',{classification:'system',role:'finance'},{status:403});
  const worker=(await call('POST','/api/v3/admin/accounts',{...account,login:'worker14'},{status:201})).data;
  assert.equal(worker.role,'workshop');
  const workshop=(await call('POST','/api/v3/auth/sessions',{login:'worker14',password})).headers.get('set-cookie').split(';')[0];
  const rep=(await call('POST','/api/v3/admin/accounts',{...account,login:'rep14',role:'rep',regions:['East']},{status:201})).data;
  const native=(await call('POST','/api/rep/login',{username:'rep14',password,deviceId:'synthetic-14'},{native:true,auth:''})).data.token;
  await call('GET','/api/finance/invoices',undefined,{auth:workshop,status:403});
  const analysis=(await call('GET','/api/v3/update/maintenance-analysis?month=2026-01')).data;
  assert(Array.isArray(analysis.analysis.areas));assert(Array.isArray(analysis.records.records));
  await call('GET','/api/v3/update/maintenance-analysis',undefined,{auth:workshop,status:403});
  await call('GET','/api/workshop/orders',undefined,{auth:native,native:true,status:403});
  await call('POST','/api/clients',{name:'Denied'},{auth:workshop,status:403});
  await call('POST','/api/workshop/quotations',{}, {auth:workshop,status:403});
  await call('POST','/api/warehouse/materials',{}, {auth:workshop,status:403});
  await call('GET','/api/workshop/costing-rates',undefined,{auth:workshop,status:403});
  const historical=db.prepare("INSERT INTO users(username,password_hash,full_name,role) VALUES('historical14','!','Historical','operations')").run().lastInsertRowid;
  const owner=db.prepare("SELECT user_id FROM update_role_grants WHERE role='admin'").get().user_id;
  db.prepare('INSERT INTO update_credentials SELECT ?,password_hash FROM update_credentials WHERE user_id=?').run(historical,owner);
  await call('POST','/api/v3/auth/sessions',{login:'historical14',password},{status:401});
  await call('POST','/api/v3/admin/accounts/'+historical+'/credential',{role:'finance',password,passwordConfirmation:password},{status:403});
  await call('POST','/api/v3/admin/accounts/'+historical+'/credential',{role:'workshop',password,passwordConfirmation:password});
  await call('POST','/api/v3/auth/sessions',{login:'historical14',password});
  const client=(await call('POST','/api/clients',{name:'Synthetic client 14'},{status:201})).data;
  const mats=[];
  for(const [code,cost] of [['S14',100000],['T14',50000]]) {
    mats.push((await call('POST','/api/warehouse/materials',{code,name:code,family:'acrylic',type:'sheet',unit:'sheet',
      minStock:0,initialStock:10,unitCostCents:cost,dimensions:{widthMm:2000,heightMm:1000,thicknessMm:3}},{status:201})).data);
  }
  const unified={products:[
    {description:'Panel',quantity:2,materials:[{materialId:mats[0].id,partWidthMm:500,partLengthMm:500,partsPerProduct:1}]},
    {description:'Letters',quantity:3,materials:[{materialId:mats[1].id,units:3}]}
  ],shippingCollectedPiasters:12000,shippingTaxable:true,salesTaxRateBps:1400,quoteDiscount:{ratePercent:'2'}};
  const key=randomUUID(),body={clientId:client.id,title:'Synthetic multi',unified};
  const quote=(await call('POST','/api/workshop/quotations',body,{status:201,key})).data;
  const replay=(await call('POST','/api/workshop/quotations',body,{status:201,key})).data;
  assert.equal(quote.id,replay.id);
  await call('POST','/api/workshop/quotations',{...body,title:'Changed'},{status:409,key});
  assert.equal(quote.specifications.__unifiedQuote.products.length,2);
  const employee=(await call('POST','/api/employees',{name:'Synthetic worker',department:'Workshop'},{status:201})).data;
  await call('POST','/api/workshop/quotations/'+quote.id+'/approve',{technicianIds:[employee.id]},{status:409});
  const taxAccount=db.prepare('INSERT INTO accounts(code,name,account_type) VALUES(?,?,?)')
    .run('SYN-tax','Synthetic tax payable','liability').lastInsertRowid;
  db.prepare('INSERT OR REPLACE INTO account_mappings(mapping_key,account_id,approved) VALUES(?,?,1)').run('tax_payable',taxAccount);
  const approved=(await call('POST','/api/workshop/quotations/'+quote.id+'/approve',{technicianIds:[employee.id]})).data;
  const order=approved.documents.order.id, invoice=approved.documents.invoice.id;
  const invoiceData=(await call('GET','/api/finance/invoices/'+invoice)).data;
  const lines=approved.documents.invoice.salesLines;
  assert.equal(lines.reduce((s,l)=>s+l.line_total_cents,0),invoiceData.subtotal_cents);
  assert.equal(invoiceData.total_cents,quote.net_sale_price_cents+quote.tax_cents);
  assert(invoiceData.tax_cents>0);
  await call('POST','/api/workshop/quotations/'+quote.id+'/approve',{});
  await call('POST','/api/finance/invoices/'+invoice+'/receipt',{amountCents:3000},{status:201});
  await call('POST','/api/workshop/orders/'+order+'/ready',{}, {status:409});
  await call('POST','/api/workshop/orders/'+order+'/start-production',{}, {status:409});
  const form=new FormData();form.append('file',new Blob(['%PDF-1.4\nsynthetic\n%%EOF'],{type:'application/pdf'}),'design.pdf');
  const designResponse=await fetch(base+'/api/workshop/orders/'+order+'/designs',{method:'POST',
    headers:{Origin:origin,Cookie:cookie,'Idempotency-Key':randomUUID()},body:form});
  const design=await designResponse.json();assert.equal(designResponse.status,201,JSON.stringify(design));
  const requirements=quote.specifications.__materialRequirements;
  await call('PUT','/api/workshop/orders/'+order+'/production-preparation',{designFileId:design.id,materialsMode:'none',materials:[]},{status:409});
  await call('PUT','/api/workshop/orders/'+order+'/production-preparation',{designFileId:design.id,materialsMode:'required',materials:requirements});
  const reservations=[];
  for(const item of requirements) reservations.push((await call('POST','/api/warehouse/reservations',{workshopOrderId:order,materialId:item.materialId,
    quantity:item.quantity,operationId:randomUUID()},{status:201})).data);
  await call('POST','/api/workshop/orders/'+order+'/start-production',{});
  const materialId=requirements[0].materialId;
  const issue={workshopOrderId:order,sourceWarehouse:'main',materialId,quantity:1,
    reservationId:reservations[0].id,operationId:randomUUID()};
  await call('POST','/api/warehouse/issue',issue,{status:201});
  await call('POST','/api/warehouse/issue',issue,{status:201});
  const returnBody={workshopOrderId:order,targetWarehouse:'main',materialId,quantity:1,notes:'Synthetic return'};
  const returnKey=randomUUID();
  await call('POST','/api/warehouse/return',returnBody,{status:201,key:returnKey});
  await call('POST','/api/warehouse/return',returnBody,{status:201,key:returnKey});
  await call('POST','/api/warehouse/return',returnBody,{status:409});
  assert.equal(db.prepare('SELECT stock FROM materials WHERE id=?').get(materialId).stock,10);
  await call('POST','/api/workshop/orders/'+order+'/qa-review',{decision:'rework_required',notes:'Synthetic rework'},{auth:workshop});
  await call('POST','/api/workshop/orders/'+order+'/deliver',{}, {status:409});
  await call('POST','/api/workshop/orders/'+order+'/qa-review',{decision:'approved'},{status:409});
  const image=await sharp({create:{width:12,height:12,channels:3,background:'#478abc'}}).webp().toBuffer();
  const qualityForm=new FormData();qualityForm.append('file',new Blob([image],{type:'image/webp'}),'quality.webp');
  const qualityResponse=await fetch(base+'/api/workshop/orders/'+order+'/quality-photos',{method:'POST',
    headers:{Origin:origin,Cookie:cookie,'Idempotency-Key':randomUUID()},body:qualityForm});
  const quality=await qualityResponse.json();assert.equal(qualityResponse.status,201,JSON.stringify(quality));
  const readPhoto=await fetch(base+'/api/v3/update/quality-photos/'+quality.id,{headers:{Cookie:cookie}});
  assert(Buffer.from(await readPhoto.arrayBuffer()).equals(image));
  await call('POST','/api/workshop/orders/'+order+'/qa-review',{decision:'approved',photoIds:[quality.id]},{auth:workshop});
  await call('POST','/api/workshop/orders/'+order+'/deliver',{});
  await call('POST','/api/workshop/orders/'+order+'/qa-review',{decision:'rework_required'},{status:409});
  const credit=(await call('POST','/api/v3/update/invoices/'+invoice+'/credits',{netCents:10000,reason:'Synthetic return'},{status:201})).data;
  assert.equal(db.prepare('SELECT remaining_cents FROM invoices WHERE id=?').get(invoice).remaining_cents,
    invoiceData.total_cents-3000-credit.netCents-credit.taxCents);
  await call('POST','/api/v3/update/credits/'+credit.id+'/reverse',{reason:'Synthetic correction'});
  assert.equal(db.prepare('SELECT remaining_cents FROM invoices WHERE id=?').get(invoice).remaining_cents,invoiceData.total_cents-3000);
  const returned={invoiceId:invoice,lineId:lines[0].id,quantity:1,reason:'Synthetic physical return',received:true};
  await call('POST','/api/v3/update/finished-returns',returned,{auth:workshop,status:403});
  const unpaidReturn=(await call('POST','/api/v3/update/finished-returns',returned,{status:201})).data;
  assert.equal(unpaidReturn.payableCents,0);
  await call('POST','/api/v3/update/finished-returns/'+unpaidReturn.id+'/reverse',{reason:'Synthetic reversal'});
  assert.equal(db.prepare('SELECT remaining_cents FROM invoices WHERE id=?').get(invoice).remaining_cents,invoiceData.total_cents-3000);
  await call('POST','/api/finance/invoices/'+invoice+'/receipt',{amountCents:invoiceData.total_cents-3000},{status:201});
  await call('POST','/api/finance/invoices/'+invoice+'/receipt',{amountCents:1},{status:409});
  await call('POST','/api/v3/update/invoices/'+invoice+'/credits',{netCents:1,reason:'Too late'},{status:409});
  const refundAccount=db.prepare('INSERT INTO accounts(code,name,account_type) VALUES(?,?,?)')
    .run('SYN-refund','Synthetic refund liability','liability').lastInsertRowid;
  db.prepare('INSERT OR REPLACE INTO account_mappings(mapping_key,account_id,approved) VALUES(?,?,1)').run('refund_payable',refundAccount);
  const finishedKey=randomUUID();
  await assert.rejects(()=>fetch(base+'/api/v3/update/finished-returns',{method:'POST',headers:{
    Origin:origin,Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':finishedKey,
    'x-synthetic-drop-response':'1'},body:JSON.stringify(returned)}));
  const paidReturn=(await call('POST','/api/v3/update/finished-returns',returned,{status:201,key:finishedKey})).data;
  assert.equal(db.prepare('SELECT COUNT(*) n FROM update_finished_returns WHERE invoice_id=? AND reversed_at IS NULL').get(invoice).n,1);
  assert.equal((await call('POST','/api/v3/update/finished-returns',returned,{status:201,key:finishedKey})).data.id,paidReturn.id);
  assert.equal(paidReturn.receivableCents,0);assert(paidReturn.payableCents>0);
  assert(paidReturn.taxCents>0);assert.equal(paidReturn.payableCents,paidReturn.netCents+paidReturn.taxCents);
  await call('POST','/api/v3/update/finished-returns', {...returned,quantity:999},{status:409});
  const treasury=(await call('GET','/api/finance/treasury')).data;
  await call('POST','/api/finance/treasury/entries',{kind:'expense',category:'Synthetic drain',amountCents:treasury.cashBalanceCents},{status:201});
  await call('POST','/api/v3/update/finished-returns/'+paidReturn.id+'/refund',{reason:'Insufficient cash'},{status:409});
  assert.equal(db.prepare('SELECT paid_at FROM update_finished_returns WHERE id=?').get(paidReturn.id).paid_at,null);
  await call('POST','/api/finance/treasury/entries',{kind:'income',category:'Synthetic funding',amountCents:paidReturn.payableCents},{status:201});
  const refundKey=randomUUID();
  const refund=(await call('POST','/api/v3/update/finished-returns/'+paidReturn.id+'/refund',{reason:'Synthetic payment'},{key:refundKey})).data;
  assert.equal((await call('POST','/api/v3/update/finished-returns/'+paidReturn.id+'/refund',{reason:'Synthetic payment'},{key:refundKey})).data.treasuryEntryId,refund.treasuryEntryId);
  await call('POST','/api/v3/update/finished-returns/'+paidReturn.id+'/reverse',{reason:'Already paid'},{status:409});
  assert.equal(db.prepare('SELECT amount_cents FROM treasury_entries WHERE id=?').get(refund.treasuryEntryId).amount_cents,paidReturn.payableCents);
  const target=(await call('POST','/api/clients',{name:'Synthetic target'},{status:201})).data;
  const merge=(await call('POST','/api/v3/update/client-merges',{sourceId:client.id,targetId:target.id,reason:'Synthetic duplicate'},{status:201})).data;
  assert.equal(db.prepare('SELECT client_id FROM invoices WHERE id=?').get(invoice).client_id,target.id);
  await call('POST','/api/v3/update/client-merges/'+merge.id+'/reverse',{});
  assert.equal(db.prepare('SELECT client_id FROM invoices WHERE id=?').get(invoice).client_id,client.id);
  const third=(await call('POST','/api/warehouse/materials',{code:'V14',name:'Valuation',unit:'piece',minStock:0,initialStock:5,unitCostCents:1000},{status:201})).data;
  for(const [key,type] of [['inventory','asset'],['inventory_revaluation','revenue']]) {
    const account=db.prepare('INSERT INTO accounts(code,name,account_type) VALUES(?,?,?)').run('SYN-'+key,key,type).lastInsertRowid;
    db.prepare('INSERT OR REPLACE INTO account_mappings(mapping_key,account_id,approved) VALUES(?,?,1)').run(key,account);
  }
  const valuation=(await call('POST','/api/v3/update/inventory/revaluations',{materialId:third.id,unitCostCents:1200,reason:'Synthetic valuation'},{status:201})).data;
  assert.equal(valuation.deltaCents,1000);
  assert.deepEqual(db.prepare('SELECT stock,weighted_average_cost_cents FROM materials WHERE id=?').get(third.id),{stock:5,weighted_average_cost_cents:1200});
  await call('POST','/api/v3/update/inventory/revaluations/'+valuation.id+'/reverse',{reason:'Synthetic reversal'});
  assert.deepEqual(db.prepare('SELECT stock,weighted_average_cost_cents FROM materials WHERE id=?').get(third.id),{stock:5,weighted_average_cost_cents:1000});
  await call('POST','/api/v3/update/inventory/revaluations/'+valuation.id+'/reverse',{reason:'Duplicate reversal'},{status:409});
  const monthCode=Number(new Date().toISOString().slice(0,7).replace('-',''));
  for(const [entity,id] of [['quote',quote.id],['order',order],['invoice',invoice],['maintenance',monthCode],['finance',monthCode]]) for(const format of ['pdf','pptx','docx']) {
    const r=await fetch(base+'/api/v3/update/exports/'+entity+'/'+id+'/'+format,{headers:{Cookie:cookie}});
    const b=Buffer.from(await r.arrayBuffer());assert.equal(r.status,200,format+' '+b.toString().slice(0,120));
    assert(b.length>500);assert.equal(b.subarray(0,format==='pdf'?4:2).toString(),format==='pdf'?'%PDF':'PK');
    if(format==='pdf') assert.match(execFileSync('pdfinfo',['-'],{input:b,encoding:'utf8'}),/Pages:\s+[1-9]/);
    else {
      const zip=await JSZip.loadAsync(b);
      assert(zip.file(format==='docx'?'word/document.xml':'ppt/slides/slide1.xml'));
      assert(zip.file('[Content_Types].xml'));
    }
    const denied=await fetch(base+'/api/v3/update/exports/invoice/'+invoice+'/'+format,{headers:{Cookie:workshop}});
    assert.equal(denied.status,403);
  }
  const pending=randomUUID(),fingerprint='synthetic-fingerprint';
  db.prepare("INSERT INTO update_business_operations(actor_id,operation_id,fingerprint,state) VALUES(?,?,?,'pending')").run(owner,pending,fingerprint);
  const review={outcome:'committed',evidence:'Synthetic record 1',reason:'Synthetic review',confirmed:true};
  await call('POST','/api/v3/update/operations-pending/'+owner+'/'+pending+'/reconcile',review);
  await call('POST','/api/v3/update/operations-pending/'+owner+'/'+pending+'/reconcile',review);
  const notCommitted=randomUUID();
  db.prepare("INSERT INTO update_business_operations(actor_id,operation_id,fingerprint,state) VALUES(?,?,?,'pending')").run(owner,notCommitted,fingerprint);
  await call('POST','/api/v3/update/operations-pending/'+owner+'/'+notCommitted+'/reconcile',{...review,outcome:'not_committed'});
  assert(!db.prepare('SELECT 1 FROM update_business_operations WHERE operation_id=?').get(notCommitted));
  console.log('PASS roles, multi-product quote, invoice lines, production gate, reservations, quality rework/approval, delivery and receipts; requests='+requests);
  const reopened=new Database(sandbox.databasePath,{readonly:true});
  assert.equal(reopened.prepare('SELECT paid_total_cents FROM invoices WHERE id=?').get(invoice).paid_total_cents,invoiceData.total_cents);
  const journals=reopened.prepare(`SELECT e.source_type,e.total_debit_cents debit,e.total_credit_cents credit,
    SUM(l.debit_cents) line_debit,SUM(l.credit_cents) line_credit FROM journal_entries e
    JOIN journal_lines l ON l.journal_entry_id=e.id WHERE e.source_type LIKE 'finished_%' GROUP BY e.id`).all();
  assert.equal(journals.length,4);
  for(const j of journals) {assert.equal(j.debit,j.credit);assert.equal(j.debit,j.line_debit);assert.equal(j.credit,j.line_credit);}
  assert.equal(reopened.pragma('integrity_check',{simple:true}),'ok');reopened.close();
} finally {await new Promise(r=>server.close(r));sandbox.close();}
