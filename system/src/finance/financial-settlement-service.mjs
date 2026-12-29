import { accountMappingRequired } from './account-mapping-policy.mjs';
import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { ensureOpenAccountingPeriod } from './open-period.mjs';

const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function fail(code,message,status=409) { throw new DomainError(code,status,message); }
function authorize(a,kind) {
  if (a?.role!=='admin' || a.requiredPermission!=='finance.manage' || ![a.userId,a.deviceId,a.operationId,a.entityId].every(v=>idPattern.test(v??'')) || a.entityType!==kind)
    fail('FINANCE_FORBIDDEN','التسوية المالية للأدمن المعتمد فقط.',403);
}
function id(v) { if (!idPattern.test(v??'')) fail('SETTLEMENT_INPUT_INVALID','معرّف المستند غير صالح.',400); return v; }
function why(v) { const s=String(v??'').trim(); if (s.length<3 || s.length>500) fail('REASON_REQUIRED','سجّل سبب التسوية.',400); return s; }
function amount(v,zero=false) {
  if (!Number.isSafeInteger(v) || v<(zero?0:1)) fail('SETTLEMENT_AMOUNT_INVALID','المبلغ غير صالح.',400);
  return BigInt(v);
}
async function lock(tx,key) { await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[key]); }
async function requireUnlinkedShipmentReceipt(tx, column, value) {
  if ((await tx.query(`SELECT 1 FROM active_workshop_shipment_events WHERE kind='receipt_link' AND ${column}=$1 LIMIT 1`,[value])).rows[0])
    fail('SHIPMENT_RECEIPT_LINKED','اعكس تخصيص الشحن المرتبط أولًا قبل تعديل التحصيل.');
}
async function account(tx,key,type) {
  const r=(await tx.query(`SELECT a.id FROM account_mappings m JOIN accounts a ON a.id=m.account_id
    WHERE m.mapping_key=$1 AND m.approved AND a.active AND a.account_type=$2 FOR SHARE OF m,a`,[key,type])).rows[0];
  if (!r) throw accountMappingRequired(key);
  return r.id;
}
async function period(tx,a) {
  const day=(await tx.query("SELECT to_char((NOW() AT TIME ZONE 'Africa/Cairo')::date,'YYYY-MM-DD') AS day")).rows[0].day;
  return ensureOpenAccountingPeriod(tx,day,a.userId);
}
async function audit(tx,a,action,data) {
  await tx.query(`INSERT INTO audit_log (id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),$8::jsonb)`,
  [randomUUID(),a.userId,a.deviceId,a.operationId,action,a.entityType,a.entityId,JSON.stringify(data)]);
}
async function event(tx,a,kind,source,reason,details) {
  await tx.query(`INSERT INTO financial_settlements (id,kind,source_id,reason,actor_id,operation_id,details)
    VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,[a.entityId,kind,source,reason,a.userId,a.operationId,JSON.stringify(details)]);
}
async function adjustment(tx,settlement,payment,invoice,delta) {
  await tx.query(`INSERT INTO payment_allocation_adjustments (id,settlement_id,payment_id,invoice_id,delta_piasters)
    VALUES ($1,$2,$3,$4,$5)`,[randomUUID(),settlement,payment,invoice,delta.toString()]);
}
async function journal(tx,a,periodId,kind,source,lines,reversal=null) {
  const debit=lines.reduce((s,l)=>s+BigInt(l[1]),0n), credit=lines.reduce((s,l)=>s+BigInt(l[2]),0n);
  if (debit<=0n || debit!==credit) fail('JOURNAL_NOT_BALANCED','القيد غير متوازن.');
  const jid=randomUUID();
  await tx.query(`INSERT INTO journal_entries (id,period_id,source_type,source_id,event_id,status,occurred_at,posted_at,posted_by,reversal_of,description)
    VALUES ($1,$2,$3,$4,$5,'posted',NOW(),NOW(),$6,$7,$8)`,
  [jid,periodId,kind,source,a.operationId,a.userId,reversal,kind]);
  for (const [acct,d,c] of lines) if (BigInt(d)||BigInt(c)) await tx.query(`INSERT INTO journal_lines
    (id,journal_entry_id,account_id,debit_piasters,credit_piasters,description) VALUES ($1,$2,$3,$4,$5,$6)`,
  [randomUUID(),jid,acct,String(d),String(c),kind]);
  return jid;
}
async function cashBalance(tx) {
  await lock(tx,'madar_v3_operating_treasury');
  return BigInt((await tx.query("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries WHERE status='posted'")).rows[0].n);
}
async function cashEntry(tx,a,direction,kind,source,n,reversal=null) {
  await tx.query(`INSERT INTO treasury_entries (id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,posted_by,status,reversal_of)
    VALUES ($1,$2,$3,$4,$9,$5,$6,NOW(),$7,'posted',$8)`,
  [randomUUID(),direction,kind,n.toString(),source,a.operationId,a.userId,reversal,
    kind==='payment_reversal'?'payment':kind==='refund_obligation_payout'?'refund_obligation':'treasury_count']);
}
async function lockInvoices(tx,ids) {
  return (await tx.query(`SELECT id,client_id,kind,status,subtotal_piasters::text AS subtotal,discount_piasters::text AS discount,
    tax_piasters::text AS tax,total_piasters::text AS total,version FROM invoices
    WHERE id=ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE`,[ids])).rows;
}
async function paid(tx,invoice) {
  return BigInt((await tx.query(`SELECT COALESCE(SUM(a.amount_piasters),0)::text AS n FROM effective_payment_allocations a
    JOIN payments p ON p.id=a.payment_id AND p.status='posted' WHERE a.invoice_id=$1`,[invoice])).rows[0].n);
}
async function refresh(tx,invoice) {
  const r=(await tx.query('SELECT total_piasters::text AS n FROM invoices WHERE id=$1',[invoice])).rows[0];
  const p=await paid(tx,invoice), total=BigInt(r.n);
  if (p>total) fail('SALES_OVERPAYMENT_FORBIDDEN','رصيد الفاتورة غير متزن.');
  await tx.query('UPDATE invoices SET status=$2,version=version+1 WHERE id=$1',[invoice,p===total?'paid':p?'partially_paid':'issued']);
}
async function payment(tx,pid) {
  const p=(await tx.query('SELECT * FROM payments WHERE id=$1 FOR UPDATE',[pid])).rows[0];
  if (!p || p.status!=='posted' || p.method!=='cash') fail('PAYMENT_UNAVAILABLE','التحصيل النقدي غير متاح للتسوية.');
  return p;
}
export async function reversePayment(tx,a,input) {
  authorize(a,'financial_settlement'); const pid=id(input?.paymentId), reason=why(input?.reason);
  await lock(tx,'madar_v3_financial_settlement');
  const p=await payment(tx,pid);
  await requireUnlinkedShipmentReceipt(tx,'payment_id',pid);
  if ((await tx.query(`SELECT 1 FROM payment_allocation_adjustments x JOIN financial_settlements s ON s.id=x.settlement_id
    WHERE x.payment_id=$1 AND s.kind='sales_return' LIMIT 1`,[pid])).rows[0])
    fail('PAYMENT_RETURN_REVIEW_REQUIRED','التحصيل مرتبط بمرتجع؛ راجع التسوية المرتبطة أولًا.');
  const allocations=(await tx.query('SELECT invoice_id FROM effective_payment_allocations WHERE payment_id=$1 ORDER BY invoice_id',[pid])).rows;
  const invoices=await lockInvoices(tx,allocations.map(r=>r.invoice_id));
  if (invoices.some(i=>!['issued','partially_paid','paid'].includes(i.status))) fail('PAYMENT_INVOICE_UNAVAILABLE','راجع حالة الفواتير المرتبطة.');
  const n=BigInt(p.amount_piasters);
  if (await cashBalance(tx)<n) fail('TREASURY_INSUFFICIENT','رصيد الخزنة لا يكفي لعكس التحصيل.');
  const periodId=await period(tx,a);
  const original=(await tx.query("SELECT id FROM journal_entries WHERE source_type='sales_payment' AND source_id=$1 AND status='posted'",[pid])).rows[0];
  const entry=(await tx.query("SELECT id FROM treasury_entries WHERE source_type='payment' AND source_id=$1 AND status='posted'",[pid])).rows[0];
  if (!original || !entry) fail('PAYMENT_SOURCE_MISSING','القيد أو سند الخزنة الأصلي غير موجود.');
  // Reverse the original lines, even if the approved mapping has since changed.
  const lines=(await tx.query('SELECT account_id,debit_piasters::text AS d,credit_piasters::text AS c FROM journal_lines WHERE journal_entry_id=$1',[original.id])).rows;
  if (!lines.length) fail('PAYMENT_SOURCE_MISSING','القيد الأصلي غير مكتمل.');
  await event(tx,a,'payment_reversal',pid,reason,{amountPiasters:n.toString(),invoiceIds:invoices.map(i=>i.id)});
  await cashEntry(tx,a,'out','payment_reversal',pid,n,entry.id);
  await journal(tx,a,periodId,'payment_reversal',pid,lines.map(l=>[l.account_id,l.c,l.d]),original.id);
  await tx.query("UPDATE payments SET status='reversed' WHERE id=$1",[pid]);
  for (const i of invoices) await refresh(tx,i.id);
  await audit(tx,a,'sales.payment.reversed',{paymentId:pid,reason});
  return {status:'applied',entityVersion:1};
}
export async function reallocatePayment(tx,a,input) {
  authorize(a,'financial_settlement'); const pid=id(input?.paymentId), from=id(input?.fromInvoiceId), to=id(input?.toInvoiceId);
  const n=amount(input?.amountPiasters), reason=why(input?.reason);
  if (from===to) fail('ALLOCATION_INVALID','اختار فاتورتين مختلفتين.',400);
  await lock(tx,'madar_v3_financial_settlement'); const p=await payment(tx,pid);
  await requireUnlinkedShipmentReceipt(tx,'payment_id',pid);
  const invoices=await lockInvoices(tx,[from,to]);
  if (invoices.length!==2 || invoices.some(i=>i.client_id!==p.client_id || i.kind!=='sales' || !['issued','partially_paid','paid'].includes(i.status)))
    fail('ALLOCATION_INVALID','الفاتورتان لازم يكونوا لنفس العميل ونشطتين.');
  const source=BigInt((await tx.query('SELECT COALESCE(SUM(amount_piasters),0)::text AS n FROM effective_payment_allocations WHERE payment_id=$1 AND invoice_id=$2',[pid,from])).rows[0].n);
  const target=invoices.find(i=>i.id===to), remaining=BigInt(target.total)-await paid(tx,to);
  if (n>source || n>remaining) fail('ALLOCATION_EXCEEDS_BALANCE','المبلغ يتجاوز التخصيص الأصلي أو المتبقي للفاتورة.');
  await event(tx,a,'payment_reallocation',pid,reason,{fromInvoiceId:from,toInvoiceId:to,amountPiasters:n.toString()});
  await adjustment(tx,a.entityId,pid,from,-n); await adjustment(tx,a.entityId,pid,to,n);
  await refresh(tx,from); await refresh(tx,to);
  await audit(tx,a,'sales.payment.reallocated',{paymentId:pid,fromInvoiceId:from,toInvoiceId:to,amountPiasters:n.toString(),reason});
  return {status:'applied',entityVersion:1};
}

// A credit note preserves the issued lines and records the monetary reduction separately.
export async function returnSalesInvoice(tx,a,input) {
  authorize(a,'financial_settlement'); const invoiceId=id(input?.invoiceId), reason=why(input?.reason);
  const net=amount(input?.netPiasters,true), tax=amount(input?.taxPiasters,true), total=net+tax;
  if (!total) fail('RETURN_AMOUNT_INVALID','قيمة المرتجع لازم تكون موجبة.',400);
  await lock(tx,'madar_v3_financial_settlement');
  const [inv]=await lockInvoices(tx,[invoiceId]);
  await requireUnlinkedShipmentReceipt(tx,'invoice_id',invoiceId);
  if (!inv || inv.kind!=='sales' || !['issued','partially_paid','paid'].includes(inv.status))
    fail('SALES_INVOICE_UNAVAILABLE','الفاتورة غير متاحة للمرتجع.');
  const original=(await tx.query("SELECT id FROM journal_entries WHERE source_type='sales_invoice' AND source_id=$1 AND status='posted' LIMIT 1",[invoiceId])).rows[0];
  if (!original)
    fail('SALES_INVOICE_JOURNAL_MISSING','قيد الفاتورة الأصلي غير موجود. راجعه قبل المرتجع.');
  if (net>BigInt(inv.subtotal)-BigInt(inv.discount) || tax>BigInt(inv.tax) || total>BigInt(inv.total))
    fail('RETURN_EXCEEDS_INVOICE','المرتجع يتجاوز قيمة الفاتورة المتبقية.');
  const collected=await paid(tx,invoiceId), unpaid=BigInt(inv.total)-collected;
  if (unpaid<0n) fail('SALES_OVERPAYMENT_FORBIDDEN','راجع رصيد الفاتورة أولًا.');
  const offset=total<unpaid?total:unpaid, refund=total-offset;
  const periodId=await period(tx,a);
  const revenue=net?await account(tx,'sales_revenue','revenue'):null;
  const taxAccount=tax?await account(tx,'sales_tax_payable','liability'):null;
  const ar=offset?await account(tx,'accounts_receivable','asset'):null;
  const payable=refund?await account(tx,'customer_refunds_payable','liability'):null;
  for (const acct of [revenue,taxAccount,ar].filter(Boolean)) {
    if (!(await tx.query('SELECT 1 FROM journal_lines WHERE journal_entry_id=$1 AND account_id=$2 LIMIT 1',[original.id,acct])).rows[0])
      fail('RETURN_ACCOUNT_MAPPING_CHANGED','تعيين الحساب مختلف عن قيد الفاتورة الأصلي. راجعه قبل المرتجع.');
  }
  await event(tx,a,'sales_return',invoiceId,reason,{netPiasters:net.toString(),taxPiasters:tax.toString(),debtOffsetPiasters:offset.toString(),refundPiasters:refund.toString()});
  await tx.query(`INSERT INTO sales_return_notes (id,invoice_id,net_piasters,tax_piasters,debt_offset_piasters,refund_piasters)
    VALUES ($1,$2,$3,$4,$5,$6)`,[a.entityId,invoiceId,net.toString(),tax.toString(),offset.toString(),refund.toString()]);
  let left=refund;
  const allocations=(await tx.query(`SELECT x.payment_id,x.amount_piasters::text AS n FROM effective_payment_allocations x
    JOIN payments p ON p.id=x.payment_id AND p.status='posted' WHERE x.invoice_id=$1 ORDER BY p.received_at DESC,p.id`,[invoiceId])).rows;
  for (const row of allocations) {
    if (!left) break;
    const n=BigInt(row.n)<left?BigInt(row.n):left;
    await adjustment(tx,a.entityId,row.payment_id,invoiceId,-n); left-=n;
  }
  if (left) fail('RETURN_ALLOCATION_MISMATCH','تعذر مطابقة التحصيلات مع المرتجع.');
  if (refund) await tx.query(`INSERT INTO refund_obligations
    (id,client_id,invoice_id,return_note_id,amount_piasters,paid_piasters,status,reason,created_by,created_at,operation_id)
    VALUES ($1,$2,$3,$4,$5,0,'pending',$6,$7,NOW(),$8)`,
  [randomUUID(),inv.client_id,invoiceId,a.entityId,refund.toString(),reason,a.userId,randomUUID()]);
  const lines=[];
  if (net) lines.push([revenue,net,0]); if (tax) lines.push([taxAccount,tax,0]);
  if (offset) lines.push([ar,0,offset]); if (refund) lines.push([payable,0,refund]);
  const liabilityJournal=await journal(tx,a,periodId,'sales_return',a.entityId,lines);
  if (refund) await tx.query('UPDATE refund_obligations SET liability_journal_id=$2 WHERE return_note_id=$1',[a.entityId,liabilityJournal]);
  const previous=(await tx.query('SELECT version,snapshot FROM invoice_versions WHERE invoice_id=$1 ORDER BY version DESC LIMIT 1',[invoiceId])).rows[0];
  const snapshot={...(previous?.snapshot??{}),returnNote:{id:a.entityId,reason,netPiasters:net.toString(),taxPiasters:tax.toString(),
    originalTotalPiasters:inv.total,remainingTotalPiasters:(BigInt(inv.total)-total).toString()}};
  await tx.query(`INSERT INTO invoice_versions (id,invoice_id,version,snapshot,changed_by,changed_at,reason)
    VALUES ($1,$2,$3,$4::jsonb,$5,NOW(),$6)`,[randomUUID(),invoiceId,Number(previous?.version??0)+1,JSON.stringify(snapshot),a.userId,reason]);
  await tx.query('UPDATE invoices SET subtotal_piasters=subtotal_piasters-$2,tax_piasters=tax_piasters-$3,total_piasters=total_piasters-$4 WHERE id=$1',
    [invoiceId,net.toString(),tax.toString(),total.toString()]);
  await refresh(tx,invoiceId);
  await audit(tx,a,'sales.return.approved',{invoiceId,reason,offsetPiasters:offset.toString(),refundPiasters:refund.toString()});
  return {status:'applied',entityVersion:1,refundPiasters:refund.toString()};
}

export async function payReturnRefund(tx,a,input) {
  authorize(a,'refund_obligation'); const oid=id(input?.obligationId);
  if (a.entityId!==oid) fail('REFUND_ID_MISMATCH','معرّف مستحق الرد غير مطابق.',400);
  await lock(tx,'madar_v3_financial_settlement');
  const r=(await tx.query('SELECT * FROM refund_obligations WHERE id=$1 FOR UPDATE',[oid])).rows[0];
  if (!r || !r.liability_journal_id || r.status!=='pending') fail('REFUND_ACCOUNTING_REVIEW_REQUIRED','راجع مستند الرد وقيده الأصلي قبل الصرف.');
  const n=BigInt(r.amount_piasters)-BigInt(r.paid_piasters);
  if (n<=0n || await cashBalance(tx)<n) fail('TREASURY_INSUFFICIENT','رصيد الخزنة لا يكفي لصرف الرد الآن.');
  const periodId=await period(tx,a), cash=await account(tx,'treasury_cash','asset'), payable=await account(tx,'customer_refunds_payable','liability');
  const original=(await tx.query(`SELECT COALESCE(SUM(l.credit_piasters-l.debit_piasters),0)::text AS balance
    FROM journal_entries j JOIN journal_lines l ON l.journal_entry_id=j.id
    WHERE j.id=$1 AND j.status='posted' AND l.account_id=$2`,[r.liability_journal_id,payable])).rows[0];
  if (BigInt(original.balance)!==BigInt(r.amount_piasters))
    fail('REFUND_ACCOUNT_MAPPING_CHANGED','حساب التزام الرد مختلف عن القيد الأصلي. راجعه قبل الصرف.');
  await cashEntry(tx,a,'out','refund_obligation_payout',oid,n);
  await journal(tx,a,periodId,'refund_obligation_payout',oid,[[payable,n,0],[cash,0,n]]);
  await tx.query("UPDATE refund_obligations SET paid_piasters=amount_piasters,status='settled',settled_at=NOW() WHERE id=$1",[oid]);
  await audit(tx,a,'finance.refund.paid',{obligationId:oid,amountPiasters:n.toString()});
  return {status:'applied',entityVersion:1};
}

export async function recordTreasuryCount(tx,a,input) {
  authorize(a,'treasury_count'); const n=amount(input?.countedPiasters,true), reason=why(input?.reason);
  const book=await cashBalance(tx), delta=n-book;
  await tx.query(`INSERT INTO treasury_counts (id,operation_id,book_piasters,counted_piasters,variance_piasters,reason,status,counted_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,[a.entityId,a.operationId,book.toString(),n.toString(),delta.toString(),reason,delta?'pending':'matched',a.userId]);
  await audit(tx,a,'treasury.count.recorded',{bookPiasters:book.toString(),countedPiasters:n.toString(),variancePiasters:delta.toString(),reason});
  return {status:'applied',entityVersion:1};
}

export async function approveTreasuryCount(tx,a,input) {
  authorize(a,'treasury_count'); const reason=why(input?.reason);
  const r=(await tx.query('SELECT * FROM treasury_counts WHERE id=$1 FOR UPDATE',[a.entityId])).rows[0];
  if (!r || r.status!=='pending') fail('TREASURY_COUNT_UNAVAILABLE','الجرد غير متاح للتسوية.');
  if (await cashBalance(tx)!==BigInt(r.book_piasters)) fail('TREASURY_COUNT_STALE','رصيد الخزنة اتغير. اعمل جرد جديد.');
  const delta=BigInt(r.variance_piasters), n=delta<0n?-delta:delta;
  const periodId=await period(tx,a), cash=await account(tx,'treasury_cash','asset');
  const offset=await account(tx,delta>0n?'cash_count_gain':'cash_count_loss',delta>0n?'revenue':'expense');
  await cashEntry(tx,a,delta>0n?'in':'out','treasury_count_adjustment',r.id,n);
  await journal(tx,a,periodId,'treasury_count_adjustment',r.id,delta>0n?[[cash,n,0],[offset,0,n]]:[[offset,n,0],[cash,0,n]]);
  await tx.query("UPDATE treasury_counts SET status='posted',approved_by=$2,approval_reason=$3,approval_operation_id=$4 WHERE id=$1",
    [r.id,a.userId,reason,a.operationId]);
  await audit(tx,a,'treasury.count.approved',{countId:r.id,variancePiasters:delta.toString(),reason});
  return {status:'applied',entityVersion:2};
}
