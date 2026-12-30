import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSandbox, loadApp } from './integrated-bootstrap-14.mjs';
import { issueOwnerActivation } from '../server/update-runtime/auth.mjs';

const sandbox=createSandbox(), {db}=sandbox, origin='https://update.example.invalid';
const app=await loadApp(db,{origin,nativeSigningKey:randomBytes(48).toString('hex')});
const server=app.listen(0,'127.0.0.1');
await new Promise(resolve=>server.once('listening',resolve));
const base='http://127.0.0.1:'+server.address().port;
let cookie='', requests=0;
async function call(method,path,body,{status=200,key=randomUUID()}={}) {
  const headers={Origin:origin,'Idempotency-Key':key};
  if (cookie) headers.Cookie=cookie;
  if (body!==undefined) headers['Content-Type']='application/json';
  const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  const data=await response.json(); requests++;
  if (response.status!==status) throw Error(method+' '+path+' expected '+status+' got '+response.status+' '+JSON.stringify(data));
  return {data,response};
}
try {
  const password='Synthetic-finance-password-123!';
  await call('POST','/api/v3/setup/admin',{login:'finance-test',password,passwordConfirmation:password,activationToken:issueOwnerActivation(db)});
  const login=await call('POST','/api/v3/auth/sessions',{login:'finance-test',password});
  cookie=login.response.headers.get('set-cookie').split(';')[0];
  const client=(await call('POST','/api/clients',{name:'Synthetic finance client'},{status:201})).data;
  const logo=await sharp({create:{width:12,height:12,channels:3,background:'#678abc'}}).webp().toBuffer();
  const logoKey=randomUUID();
  async function upload(bytes,type='image/webp') {
    const form=new FormData();form.append('logo',new Blob([bytes],{type}),'synthetic.webp');
    return fetch(base+'/api/clients/'+client.id+'/logo',{method:'POST',headers:{Origin:origin,Cookie:cookie,'Idempotency-Key':logoKey},body:form});
  }
  assert.equal((await upload(logo)).status,201);
  assert.equal((await upload(logo)).status,201);
  assert.equal((await upload(logo,'image/jpeg')).status,400);
  const logoPath=db.prepare('SELECT logo_path FROM clients WHERE id=?').get(client.id).logo_path;
  assert(readFileSync(join(sandbox.storageRoot,logoPath)).equals(logo));
  const material=(await call('POST','/api/warehouse/materials',{code:'ACR-G1',name:'Synthetic sheet',
    family:'acrylic',type:'sheet',unit:'sheet',minStock:0,initialStock:10,unitCostCents:100000,
    dimensions:{widthMm:2000,heightMm:1000,thicknessMm:3}},{status:201})).data;
  await call('PUT','/api/workshop/costing-rates',{laborCentsPerHour:10000,machineCentsPerHour:20000,
    powerIncludedInMachineRate:true,monthlyOverheadCents:0,monthlyCapacityHours:160,defaultTransportCents:0});
  const quote=(await call('POST','/api/workshop/quotations',{clientId:client.id,title:'Synthetic quote',
    productType:'piece_calculator',pricingMode:'manual',manualNetSalePriceCents:1170000,targetMargin:0.25,salesTaxRateBps:0,
    calculator:{productCount:1,cutComponents:[{name:'face',materialCode:'ACR-G1',dimensionUnit:'cm',width:50,height:50,quantityPerProduct:1}],
      transport:{mode:'none'}}},{status:201})).data;
  const approved=(await call('POST','/api/workshop/quotations/'+quote.id+'/approve',{})).data;
  assert(approved.documents.order.id);const invoiceId=approved.documents.invoice.id;
  const receiptKey=randomUUID(), receipt={amountCents:300000,notes:'Synthetic receipt'};
  await call('POST','/api/finance/invoices/'+invoiceId+'/receipt',receipt,{status:201,key:receiptKey});
  await call('POST','/api/finance/invoices/'+invoiceId+'/receipt',receipt,{status:201,key:receiptKey});
  await call('POST','/api/finance/invoices/'+invoiceId+'/receipt',{...receipt,amountCents:1},{status:409,key:receiptKey});
  const invoice=(await call('GET','/api/finance/invoices/'+invoiceId)).data;
  assert.equal(invoice.total_cents,1170000);assert.equal(invoice.paid_total_cents,300000);assert.equal(invoice.remaining_cents,870000);
  const count=(await call('POST','/api/warehouse/stock-counts/start',{notes:'Synthetic count'},{status:201})).data;
  const counts={main:count.lines.main.map(r=>({materialId:r.material_id,countedQuantity:r.snapshot_quantity-(r.material_id===material.id?1:0)})),
    offcuts:count.lines.offcuts.map(r=>({offcutId:r.offcut_id,countedQuantity:r.snapshot_quantity}))};
  await call('POST','/api/warehouse/stock-counts/'+count.id+'/reconcile',{...counts,main:[]},{status:400});
  const countKey=randomUUID();
  await call('POST','/api/warehouse/stock-counts/'+count.id+'/reconcile',counts,{key:countKey});
  const request=(await call('POST','/api/workshop/procurement/requests',{materialId:material.id,requestedQuantity:2},{status:201})).data;
  const po=(await call('POST','/api/workshop/procurement/orders',{supplier:'Synthetic supplier',
    items:[{materialId:material.id,quantity:2,unitCostCents:100000,purchaseRequestId:request.id}]},{status:201})).data;
  await call('POST','/api/workshop/procurement/orders/'+po.id+'/approve',{});
  const receiptInput={purchaseOrderId:po.id,items:[{poItemId:po.items[0].id,quantityReceived:2}]};
  const goodsKey=randomUUID();
  const goods=(await call('POST','/api/workshop/procurement/receipts',receiptInput,{status:201,key:goodsKey})).data;
  await call('POST','/api/workshop/procurement/receipts',receiptInput,{status:201,key:goodsKey});
  const purchase=(await call('POST','/api/finance/invoices/purchase/matched',{purchaseOrderId:po.id,goodsReceiptId:goods.id},{status:201})).data;
  assert.equal(purchase.total_cents,200000);
  await call('POST','/api/finance/invoices/'+purchase.id+'/payment',{amountCents:200000},{status:201});
  await call('POST','/api/warehouse/stock-counts/'+count.id+'/reconcile',counts,{key:countKey});
  const employee=(await call('POST','/api/employees',{name:'Synthetic employee',department:'Workshop',
    monthlySalaryCents:500000},{status:201})).data;
  const month='2026-01';
  await call('POST','/api/employees/attendance/monthly',{month,records:[{employeeId:employee.id,date:month+'-05',status:'present'}]});
  const funding=(await call('POST','/api/finance/treasury/entries',{kind:'income',category:'Synthetic funding',amountCents:600000},{status:201})).data;
  await call('POST','/api/finance/treasury/entries',{kind:'expense',category:'Synthetic excess',amountCents:funding.cashBalanceCents+1},{status:409});
  const advance=(await call('POST','/api/employees/'+employee.id+'/advances',{month,amountCents:10000,notes:'Synthetic'},{status:201})).data;
  await call('GET','/api/employees/payroll?month='+month);
  const payroll=(await call('POST','/api/employees/payroll/finalize',{month})).data;
  await call('POST','/api/employees/payroll/finalize',{month},{status:409});
  // Simulate an older accrued run with no advance bindings in this test database only.
  db.prepare('DELETE FROM payroll_line_advances WHERE payroll_run_id=?').run(payroll.run.id);
  await call('POST','/api/employees/payroll/disburse',{month},{status:409});
  db.prepare('UPDATE employee_salary_advances SET amount_cents=9999 WHERE id=?').run(advance.id);
  await call('POST','/api/employees/payroll/reconcile',{month,reason:'Synthetic mismatch'},{status:409});
  assert.equal(db.prepare('SELECT COUNT(*) n FROM payroll_line_advances WHERE payroll_run_id=?').get(payroll.run.id).n,0);
  db.prepare('UPDATE employee_salary_advances SET amount_cents=10000 WHERE id=?').run(advance.id);
  const reconciliationKey=randomUUID();
  await call('POST','/api/employees/payroll/reconcile',{month,reason:'Synthetic historical run'},{key:reconciliationKey});
  await call('POST','/api/employees/payroll/reconcile',{month,reason:'Synthetic historical run'},{key:reconciliationKey});
  await call('POST','/api/employees/payroll/reconcile',{month,reason:'Duplicate'},{status:409});
  await call('POST','/api/employees/payroll/disburse',{month});
  await call('GET','/api/finance/ledger/reconciliation');
  const reopened=new Database(sandbox.databasePath,{readonly:true});
  assert.equal(reopened.prepare('SELECT paid_total_cents FROM invoices WHERE id=?').get(invoiceId).paid_total_cents,300000);
  assert.equal(reopened.prepare('SELECT stock FROM materials WHERE id=?').get(material.id).stock,11);
  const run=reopened.prepare('SELECT status,disbursed_at FROM payroll_runs WHERE month_year=?').get(month);
  assert.equal(run.status,'finalized');assert(run.disbursed_at);
  assert(reopened.prepare('SELECT settled_at FROM employee_salary_advances WHERE id=?').get(advance.id).settled_at);
  const journals=reopened.prepare(`SELECT e.id,e.total_debit_cents,e.total_credit_cents,
    SUM(l.debit_cents) debit,SUM(l.credit_cents) credit FROM journal_entries e
    JOIN journal_lines l ON l.journal_entry_id=e.id GROUP BY e.id`).all();
  assert(journals.length>0);
  for (const j of journals) {
    assert.equal(j.debit,j.credit);assert.equal(j.debit,j.total_debit_cents);assert.equal(j.credit,j.total_credit_cents);
  }
  assert.equal(reopened.pragma('integrity_check',{simple:true}),'ok');
  reopened.close();
  console.log('PASS synthetic quote, order, invoice, receipts, procurement, matched purchase, payment, stock, attendance, payroll accrual/disbursement, balanced journals and SQLite reopen; requests='+requests);
} finally {await new Promise(resolve=>server.close(resolve));sandbox.close();}
