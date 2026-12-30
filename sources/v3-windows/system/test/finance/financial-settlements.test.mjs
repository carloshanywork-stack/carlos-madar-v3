import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import { createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';
import { createOperationDispatcher } from '../../src/sync/operation-dispatcher.mjs';
import { returnSalesInvoice } from '../../src/finance/financial-settlement-service.mjs';
import { cancelSalesInvoice } from '../../src/finance/sales-invoice-service.mjs';
import { getV5WorkflowsOverview } from '../../src/finance/v5-persistence-service.mjs';
import { exerciseRefundUi } from '../helpers/exercise-refund-ui.mjs';

test('financial settlements preserve balances, reject unauthorized and roll back interrupted posting',async()=>{
  const {pg,adapter,meta}=await createSyntheticDemoDatabase();
  try {
    const uid=meta.adminUserId, did=meta.adminDeviceId, sid=randomUUID();
    await pg.query('INSERT INTO sessions (id,user_id,device_id,token_hash,issued_at,expires_at) VALUES ($1,$2,$3,$4,NOW(),NOW()+INTERVAL \'1 hour\')',
      [sid,uid,did,'b'.repeat(64)]);
    const principal={userId:uid,deviceId:did,sessionId:sid,appCode:'web',role:'admin',permissionCodes:['finance.manage','workshop.production']};
    const dispatch=createV3OperationDispatcher(adapter);
    const makeOp=(command,entityType,entityId,payload)=>JSON.parse(JSON.stringify({command,payload,envelope:{
      operationId:randomUUID(),entityType,entityId,schemaVersion:1,baseVersion:null,occurredAt:new Date().toISOString()}}));
    const send=async(op,handler=dispatch,who=principal)=>{
      const r=(await handler(who,[op])).results[0];
      return r.response??{status:'error',errorCode:r.error?.code};
    };
    const applied=async(op)=>{const r=await send(op);assert.equal(r.status,'applied',JSON.stringify(r));return r;};
    const map=async(key,type)=>{
      const acct=randomUUID();
      await pg.query('INSERT INTO accounts (id,code,name,account_type,active,created_at) VALUES ($1,$2,$2,$3,TRUE,NOW())',[acct,key,type]);
      await pg.query('INSERT INTO account_mappings (id,mapping_key,account_id,approved,updated_at) VALUES ($1,$2,$3,TRUE,NOW())',[randomUUID(),key,acct]);
    };
    for (const [k,t] of [['treasury_cash','asset'],['accounts_receivable','asset'],['sales_revenue','revenue'],
      ['customer_refunds_payable','liability'],['cash_count_gain','revenue'],['cash_count_loss','expense']]) await map(k,t);
    const client=(await pg.query('SELECT id FROM clients ORDER BY client_code LIMIT 1')).rows[0].id;
    const a=randomUUID(),b=randomUUID();
    for (const [iid,num] of [[a,'R5-A'],[b,'R5-B']]) await pg.query(`INSERT INTO invoices
      (id,document_number,kind,client_id,status,subtotal_piasters,discount_piasters,tax_piasters,total_piasters,created_at,created_by,issued_at)
      VALUES ($1,$2,'sales',$3,'issued',100000,0,0,100000,NOW(),$4,NOW())`,[iid,num,client,uid]);
    const cash=async()=>BigInt((await pg.query("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries WHERE status='posted'")).rows[0].n);
    const balance=async(i)=>BigInt((await pg.query(`SELECT COALESCE(SUM(a.amount_piasters),0)::text AS n FROM effective_payment_allocations a
      JOIN payments p ON p.id=a.payment_id AND p.status='posted' WHERE a.invoice_id=$1`,[i])).rows[0].n);
    const initial=await cash(),p=randomUUID(),day=new Date().toISOString().slice(0,10);
    const collect=makeOp('sales.payment.collect','payment',p,{clientId:client,receivedDate:day,amountPiasters:80000,
      allocations:[{invoiceId:a,amountPiasters:80000}]});
    await applied(collect); assert.equal((await send(collect)).duplicate,true);
    const periodId=(await pg.query('SELECT id FROM accounting_periods ORDER BY created_at DESC LIMIT 1')).rows[0].id;
    const ar=(await pg.query("SELECT account_id FROM account_mappings WHERE mapping_key='accounts_receivable'")).rows[0].account_id;
    const revenue=(await pg.query("SELECT account_id FROM account_mappings WHERE mapping_key='sales_revenue'")).rows[0].account_id;
    const postInvoice=async(iid,total)=>{
      const j=randomUUID();
      await pg.query(`INSERT INTO journal_entries (id,period_id,source_type,source_id,event_id,status,occurred_at,posted_at,posted_by)
        VALUES ($1,$2,'sales_invoice',$3,$4,'posted',NOW(),NOW(),$5)`,[j,periodId,iid,randomUUID(),uid]);
      for (const [acct,d,cr] of [[ar,total,0],[revenue,0,total]]) await pg.query(`INSERT INTO journal_lines
        (id,journal_entry_id,account_id,debit_piasters,credit_piasters) VALUES ($1,$2,$3,$4,$5)`,[randomUUID(),j,acct,d,cr]);
    };
    await postInvoice(a,100000);await postInvoice(b,100000);
    const move=makeOp('finance.settlement.reallocate','financial_settlement',randomUUID(),{
      paymentId:p,fromInvoiceId:a,toInvoiceId:b,amountPiasters:30000,reason:'Synthetic correction'});
    await applied(move); await applied(move);
    assert.equal(await cash(),initial+80000n);assert.equal(await balance(a),50000n);assert.equal(await balance(b),30000n);
    const excess=makeOp('finance.settlement.reallocate','financial_settlement',randomUUID(),{
      paymentId:p,fromInvoiceId:a,toInvoiceId:b,amountPiasters:60000,reason:'Synthetic excess'});
    assert.equal((await send(excess)).errorCode,'ALLOCATION_EXCEEDS_BALANCE');
    const reverse=makeOp('finance.settlement.reverse','financial_settlement',randomUUID(),{paymentId:p,reason:'Wrong receipt'});
    await applied(reverse);await applied(reverse);
    assert.equal(await cash(),initial);assert.equal(await balance(a),0n);assert.equal(await balance(b),0n);
    assert.equal((await send(makeOp('finance.settlement.reverse','financial_settlement',randomUUID(),{paymentId:p,reason:'Repeat'}))).errorCode,'PAYMENT_UNAVAILABLE');
    assert.equal((await send(makeOp('finance.treasury-count.record','treasury_count',randomUUID(),{countedPiasters:1,reason:'Denied'}),dispatch,
      {...principal,role:'operations',permissionCodes:[]})).errorCode,'FORBIDDEN');
    const p2=randomUUID();
    await applied(makeOp('sales.payment.collect','payment',p2,{clientId:client,receivedDate:day,amountPiasters:80000,allocations:[{invoiceId:a,amountPiasters:80000}]}));
    const retId=randomUUID(),ret=makeOp('finance.settlement.return','financial_settlement',retId,{
      invoiceId:a,netPiasters:50000,taxPiasters:0,reason:'Synthetic return'});
    let interrupt=true;
    const faultDispatch=createOperationDispatcher(adapter,{'finance.settlement.return':{requiredPermission:'finance.manage',handle:async(tx,actor,payload)=>{
      const wrapped={query:async(sql,params)=>{if(interrupt && sql.includes('INSERT INTO journal_lines')) {interrupt=false;throw new Error('synthetic interruption');}return tx.query(sql,params);}};
      return returnSalesInvoice(wrapped,actor,payload);
    }}});
    assert.equal((await send(ret,faultDispatch)).errorCode,'INTERNAL_ERROR');
    assert.equal((await pg.query('SELECT 1 FROM sales_return_notes WHERE id=$1',[retId])).rows.length,0);
    assert.equal(await balance(a),80000n);
    const r=await send(ret,faultDispatch);assert.equal(r.status,'applied',JSON.stringify(r));
    assert.equal((await send(ret,faultDispatch)).duplicate,true);
    assert.equal(await balance(a),50000n);
    assert.equal((await pg.query('SELECT total_piasters::text AS n FROM invoices WHERE id=$1',[a])).rows[0].n,'50000');
    assert.equal(await cash(),initial+80000n);
    const obligation=(await pg.query('SELECT id,amount_piasters::text AS n FROM refund_obligations WHERE return_note_id=$1',[retId])).rows[0];
    assert.equal(obligation.n,'30000');
    const drain=async(direction,n)=>pg.query(`INSERT INTO treasury_entries
      (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,posted_by,status)
      VALUES ($1,$2,'synthetic',$3,'synthetic',$4,$5,NOW(),$6,'posted')`,[randomUUID(),direction,n,randomUUID(),randomUUID(),uid]);
    const refundOverview=()=>getV5WorkflowsOverview(adapter,principal);
    const refundRow={id:obligation.id,amount_piasters:obligation.n,paid_piasters:'0'};
    let refundOp,refundResult;
    const refundSubmit=async(command,type,id,payload)=>{
      refundOp=makeOp(command,type,id,JSON.parse(JSON.stringify(payload)));refundResult=await send(refundOp);
      if(refundResult.status!=='applied') throw new Error(refundResult.errorCode);
    };
    await drain('out',(initial+80000n).toString());
    await exerciseRefundUi(await refundOverview(),refundRow,refundSubmit,true);
    assert.equal(refundResult.errorCode,'TREASURY_INSUFFICIENT');
    await drain('in',(initial+80000n).toString());
    await exerciseRefundUi(await refundOverview(),refundRow,refundSubmit);
    await applied(refundOp);assert.equal(await cash(),initial+50000n);
    const countId=randomUUID(),book=await cash();
    await applied(makeOp('finance.treasury-count.record','treasury_count',countId,{countedPiasters:Number(book-1000n),reason:'Synthetic count'}));
    assert.equal(await cash(),book);
    await applied(makeOp('finance.treasury-count.approve','treasury_count',countId,{reason:'Approved count difference'}));
    assert.equal(await cash(),book-1000n);
    // Cancellation with an approved pending refund posts a liability, then pays it once.
    const c=randomUUID();
    await pg.query(`INSERT INTO invoices (id,document_number,kind,client_id,status,subtotal_piasters,discount_piasters,tax_piasters,total_piasters,created_at,created_by,issued_at)
      VALUES ($1,'R5-C','sales',$2,'issued',20000,0,0,20000,NOW(),$3,NOW())`,[c,client,uid]);
    await applied(makeOp('sales.payment.collect','payment',randomUUID(),{clientId:client,receivedDate:day,amountPiasters:15000,allocations:[{invoiceId:c,amountPiasters:15000}]}));
    await postInvoice(c,20000);
    const beforeCancel=await cash();
    await adapter.transaction(tx=>cancelSalesInvoice(tx,{...principal,entityType:'invoice',entityId:c,operationId:randomUUID(),requiredPermission:'finance.manage'},
      {cancellationDate:day,refundedPiasters:0,reason:'Synthetic pending refund'},{pendingRefundPiasters:15000}));
    assert.equal(await cash(),beforeCancel);
    const pending=(await pg.query('SELECT id FROM refund_obligations WHERE invoice_id=$1 AND liability_journal_id IS NOT NULL',[c])).rows[0];
    assert.ok(pending);
    await applied(makeOp('finance.refund-obligation.settle','refund_obligation',pending.id,{obligationId:pending.id}));
    assert.equal(await cash(),beforeCancel-15000n);
    const unbalanced=await pg.query(`SELECT j.id FROM journal_entries j JOIN journal_lines l ON l.journal_entry_id=j.id
      WHERE j.source_type IN ('payment_reversal','sales_return','refund_obligation_payout','treasury_count_adjustment')
      GROUP BY j.id HAVING SUM(l.debit_piasters)<>SUM(l.credit_piasters)`);
    assert.equal(unbalanced.rows.length,0);
    await map('inventory_materials','asset');await map('inventory_disposal_loss','expense');
    const order=(await pg.query('SELECT id,approved_quote_version_id FROM workshop_orders ORDER BY display_number LIMIT 1')).rows[0];
    const mat=randomUUID(),off=randomUUID(),review=randomUUID();
    await pg.query("INSERT INTO materials (id,code,name,unit,status,created_at,updated_at) VALUES ($1,'R5-M','Synthetic sheet','sheet','active',NOW(),NOW())",[mat]);
    await pg.query(`INSERT INTO offcuts (id,material_id,origin_type,origin_id,width,length,remaining_area,book_value_piasters,quality,status,created_at,operation_id)
      VALUES ($1,$2,'workshop_order',$3,100,200,20000,7000,'usable','available',NOW(),$4)`,[off,mat,order.id,randomUUID()]);
    const report=makeOp('inventory.quality.report','material_quality_review',review,{
      offcutId:off,widthMm:'100',lengthMm:'200',condition:'Broken',reason:'Synthetic damage'});
    await applied(report);
    const missing=makeOp('inventory.quality.decide','material_quality_review',review,{reviewId:review,decision:'scrapped',reason:'Manufacturing error'});
    assert.equal((await send(missing)).errorCode,'QUALITY_CAUSE_REQUIRED');
    const decide=makeOp('inventory.quality.decide','material_quality_review',review,{
      reviewId:review,decision:'scrapped',reason:'Manufacturing error',cause:'manufacturing_error'});
    await applied(decide);await applied(decide);
    assert.equal((await pg.query('SELECT company_cost_piasters::text AS n FROM workshop_production_variances WHERE quality_review_id=$1',[review])).rows[0].n,'7000');
    assert.equal((await pg.query('SELECT status FROM offcuts WHERE id=$1',[off])).rows[0].status,'scrapped');
    assert.equal((await pg.query('SELECT approved_quote_version_id FROM workshop_orders WHERE id=$1',[order.id])).rows[0].approved_quote_version_id,order.approved_quote_version_id);
    const d=randomUUID(),e=randomUUID(),p3=randomUUID();
    for (const [iid,num] of [[d,'R5-D'],[e,'R5-E']]) await pg.query(`INSERT INTO invoices
      (id,document_number,kind,client_id,status,subtotal_piasters,discount_piasters,tax_piasters,total_piasters,created_at,created_by,issued_at)
      VALUES ($1,$2,'sales',$3,'issued',100000,0,0,100000,NOW(),$4,NOW())`,[iid,num,client,uid]);
    await postInvoice(d,100000);await postInvoice(e,100000);
    await applied(makeOp('sales.payment.collect','payment',p3,{clientId:client,receivedDate:day,amountPiasters:20000,allocations:[{invoiceId:d,amountPiasters:20000}]}));
    const overview=await getV5WorkflowsOverview(adapter,principal);
    assert.ok(overview.settlementPayments.some(p=>p.id===p3));
    assert.ok(overview.treasuryCounts.length>0);
    // Exercise the shipped settlement form's event handler with a synthetic DOM.
    const source=await readFile(new URL('../../apps/web/assets/v5-workflows.mjs',import.meta.url),'utf8');
    const start=source.indexOf('  function renderSettlementsTab()'),end=source.indexOf('  function renderAttendanceTab()',start);
    assert.ok(start>=0 && end>start);
    const forms={},notices=[];
    const bodyEl={querySelector(key){return forms[key]??=( {addEventListener(type,fn){this[type]=fn;}} );},querySelectorAll(){return [];}};
    let loseResponse=true;
    const context={bodyEl,profile:{userId:uid},pendingFinancialActions:new Map(),cachedOverview:overview,
      esc:String,fmtEgp:String,egpToPiasters:v=>Math.round(Number(v)*100),makeUuid:randomUUID,
      notify:m=>notices.push(m),loadOverview:async()=>{},submitOp:async(command,type,id,payload,base,retry)=>{
        const op=makeOp(command,type,id,payload);op.envelope.operationId=retry.operationId;op.envelope.occurredAt=retry.occurredAt;
        const response=await send(op);if(response.status!=='applied') throw new Error(response.errorCode);
        if (loseResponse) {loseResponse=false;throw new Error('Synthetic lost response');}
      }};
    const recoveryStart=source.indexOf('  const financialSubmit='),recoveryEnd=source.indexOf('  const notify =',recoveryStart);
    assert.ok(recoveryStart>=0 && recoveryEnd>recoveryStart);
    runInNewContext(source.slice(recoveryStart,recoveryEnd)+'globalThis.financialSubmit=financialSubmit;',context);
    runInNewContext(source.slice(start,end)+'\nrenderSettlementsTab();',context);
    await forms['#count-form'].submit({preventDefault(){},currentTarget:{value:{value:String((book-1000n)/100n)},reason:{value:'UI count'}}});
    await forms['#count-form'].submit({preventDefault(){},currentTarget:{value:{value:String((book-1000n)/100n)},reason:{value:'UI count'}}});
    assert.ok(notices.includes('تم حفظ العملية.'),JSON.stringify(notices));
    assert.equal((await pg.query("SELECT COUNT(*)::int AS n FROM treasury_counts WHERE reason='UI count'")).rows[0].n,1);
    const form=values=>({preventDefault(){},currentTarget:Object.fromEntries(Object.entries(values).map(([k,value])=>[k,{value}]))});
    const beforeMove=await cash();
    await forms['#settle-form'].submit(form({kind:'reallocate',payment:p3,from:d,to:e,value:'100',tax:'0',reason:'UI allocation'}));
    assert.equal(await cash(),beforeMove);assert.equal(await balance(d),10000n);assert.equal(await balance(e),10000n);
    await forms['#settle-form'].submit(form({kind:'reverse',payment:p3,from:d,to:e,value:'0',tax:'0',reason:'UI reversal'}));
    assert.equal(await cash(),beforeMove-20000n);assert.equal(await balance(d),0n);assert.equal(await balance(e),0n);
    await forms['#settle-form'].submit(form({kind:'return',payment:p3,from:e,to:d,value:'50',tax:'0',reason:'UI return'}));
    assert.equal((await pg.query('SELECT total_piasters::text AS n FROM invoices WHERE id=$1',[e])).rows[0].n,'95000');
    assert.equal(await cash(),beforeMove-20000n);
  } finally {await pg.close();}
});
