import { accountMappingRequired } from './account-mapping-policy.mjs';
import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';
import { ensureOpenAccountingPeriod } from './open-period.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,msg,status=409)=>{throw new DomainError(code,status,msg);};
const id=v=>{if(!uuid.test(v??'')) fail('SHIPMENT_INPUT','معرّف غير صالح.',400);return v;};
const amount=v=>{if(!Number.isSafeInteger(v)||v<=0) fail('SHIPMENT_AMOUNT','المبلغ لازم يكون موجبًا بالقروش.',400);return BigInt(v);};
async function mapping(tx,key,type) {
  const r=(await tx.query(`SELECT a.id FROM account_mappings m JOIN accounts a ON a.id=m.account_id
    WHERE m.mapping_key=$1 AND m.approved AND a.active AND a.account_type=$2 FOR SHARE OF m,a`,[key,type])).rows[0];
  if(!r) throw accountMappingRequired(key);
  return r.id;
}
async function period(tx,a) {
  const day=(await tx.query("SELECT to_char(NOW() AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS day")).rows[0].day;
  return ensureOpenAccountingPeriod(tx,day,a.userId);
}
async function cash(tx) {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext('madar_v3_operating_treasury'))");
  return BigInt((await tx.query("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_piasters ELSE -amount_piasters END),0)::text AS n FROM treasury_entries WHERE status='posted'")).rows[0].n);
}
async function journal(tx,a,eventId,lines,original=null) {
  const p=await period(tx,a), jid=randomUUID();
  const debit=lines.reduce((s,l)=>s+BigInt(l[1]),0n), credit=lines.reduce((s,l)=>s+BigInt(l[2]),0n);
  if(debit<=0n||debit!==credit) fail('JOURNAL_NOT_BALANCED','القيد غير متوازن.');
  await tx.query(`INSERT INTO journal_entries(id,period_id,source_type,source_id,event_id,status,occurred_at,posted_at,posted_by,reversal_of,description)
    VALUES($1,$2,$3,$4,$5,'posted',NOW(),NOW(),$6,$7,$3)`,
    [jid,p,original?'shipment_finance_reversal':'shipment_finance',eventId,a.operationId,a.userId,original]);
  for(const [acct,d,c] of lines) await tx.query(`INSERT INTO journal_lines
    (id,journal_entry_id,account_id,debit_piasters,credit_piasters,description) VALUES($1,$2,$3,$4,$5,$6)`,
    [randomUUID(),jid,acct,String(d),String(c),'تسوية شحن الورشة']);
  return jid;
}
async function cashEntry(tx,a,eventId,direction,n,reversal=null) {
  const balance=await cash(tx);
  if(direction==='out'&&balance<n) fail('TREASURY_INSUFFICIENT','رصيد الخزنة لا يكفي.');
  const tid=randomUUID();
  await tx.query(`INSERT INTO treasury_entries(id,direction,kind,amount_piasters,source_type,source_id,operation_id,occurred_at,posted_by,status,reversal_of)
    VALUES($1,$2,'shipment_finance',$3,'workshop_shipment_event',$4,$5,NOW(),$6,'posted',$7)`,
    [tid,direction,n.toString(),eventId,a.operationId,a.userId,reversal]);
  return tid;
}
export async function settleWorkshopShipment(tx,a,input) {
  if(a?.role!=='admin'||a.requiredPermission!=='finance.manage'||a.entityType!=='workshop_shipment'||
      ![a.userId,a.deviceId,a.operationId,a.entityId].every(v=>uuid.test(v??'')))
    fail('FINANCE_FORBIDDEN','تسوية الشحن متاحة للمالك فقط.',403);
  const deliveryId=a.entityId, kind=input?.kind, reason=String(input?.reason??'').trim();
  if(!['receipt_link','cost_approve','carrier_payment','compensation_approve','compensation_receive','reversal'].includes(kind)
      || reason.length<3||reason.length>500) fail('SHIPMENT_INPUT','حدد الإجراء وسبب التسوية.',400);
  await tx.query("SELECT pg_advisory_xact_lock(hashtext('madar_v3_financial_settlement'))");
  const shipment=(await tx.query(`SELECT s.*,d.workshop_order_id,w.approved_quote_version_id,
    cs.input_snapshot FROM workshop_shipment_details s JOIN deliveries d ON d.id=s.delivery_id
    JOIN workshop_orders w ON w.id=d.workshop_order_id JOIN quote_versions q ON q.id=w.approved_quote_version_id
    LEFT JOIN cost_snapshots cs ON cs.id=q.selected_cost_snapshot_id WHERE s.delivery_id=$1 FOR UPDATE OF s,w`,[deliveryId])).rows[0];
  if(!shipment) fail('SHIPMENT_NOT_FOUND','الشحنة غير موجودة.',404);
  const active=(await tx.query('SELECT * FROM active_workshop_shipment_events WHERE delivery_id=$1',[deliveryId])).rows;
  const lastCostApproval=(await tx.query(`SELECT action,shipping_cost_piasters::text AS shipping
    FROM workshop_cost_approvals WHERE workshop_order_id=$1 ORDER BY sequence_number DESC LIMIT 1`,
    [shipment.workshop_order_id])).rows[0];
  const eventId=a.operationId;
  let n,parent=null,payment=null,invoice=null,caseId=null,jid=null,tid=null;
  if(kind==='reversal') {
    parent=id(input.parentId);
    const original=active.find(e=>e.id===parent);
    if(!original) fail('SHIPMENT_EVENT_UNAVAILABLE','الحركة غير متاحة للعكس.');
    if(active.some(e=>e.parent_id===parent)) fail('SHIPMENT_DEPENDENTS','اعكس التسويات التابعة أولًا.');
    if(original.kind==='cost_approve'&&lastCostApproval?.action==='finalized')
      fail('COST_REOPEN_REQUIRED','أعد فتح تكلفة الأمر قبل عكس تكلفة الشحن المرحلة.');
    n=BigInt(original.amount_piasters);payment=original.payment_id;invoice=original.invoice_id;caseId=original.case_id;
    if(original.journal_id) {
      const lines=(await tx.query('SELECT account_id,debit_piasters::text AS d,credit_piasters::text AS c FROM journal_lines WHERE journal_entry_id=$1',[original.journal_id])).rows;
      if(!lines.length) fail('SHIPMENT_JOURNAL_MISSING','القيد الأصلي غير مكتمل.');
      jid=await journal(tx,a,eventId,lines.map(l=>[l.account_id,l.c,l.d]),original.journal_id);
    }
    if(original.treasury_entry_id) {
      const entry=(await tx.query("SELECT direction FROM treasury_entries WHERE id=$1 AND status='posted' FOR UPDATE",[original.treasury_entry_id])).rows[0];
      if(!entry) fail('SHIPMENT_CASH_MISSING','حركة الخزنة الأصلية غير موجودة.');
      tid=await cashEntry(tx,a,eventId,entry.direction==='in'?'out':'in',n,original.treasury_entry_id);
    }
  } else {
    n=amount(input.amountPiasters);
    if(kind==='receipt_link') {
      payment=id(input.paymentId);invoice=id(input.invoiceId);
      const inv=(await tx.query(`SELECT i.id FROM invoices i JOIN invoice_versions v ON v.invoice_id=i.id
        WHERE i.id=$1 AND i.kind='sales' AND i.deleted_at IS NULL AND i.status IN ('issued','partially_paid','paid')
        AND COALESCE(v.snapshot->'linkage'->>'quoteVersionId',v.snapshot->>'quoteVersionId')=$2::text
        AND COALESCE(v.snapshot->'linkage'->>'extraCostId',v.snapshot->>'extraCostId','')=''
        LIMIT 1 FOR UPDATE OF i`,[invoice,shipment.approved_quote_version_id])).rows[0];
      if(!inv) fail('SHIPMENT_INVOICE_MISMATCH','الفاتورة ليست فاتورة الطلب الأصلية.');
      const allocation=(await tx.query(`SELECT x.amount_piasters::text AS n FROM effective_payment_allocations x
        JOIN payments p ON p.id=x.payment_id AND p.status='posted' AND p.method='cash'
        JOIN receipts r ON r.id=p.receipt_id JOIN treasury_entries t ON t.id=r.treasury_entry_id AND t.status='posted'
        WHERE x.payment_id=$1 AND x.invoice_id=$2 FOR UPDATE OF p`,[payment,invoice])).rows[0];
      if(!allocation) fail('SHIPMENT_RECEIPT_REQUIRED','اختار سند قبض نقدي موزع على فاتورة الطلب.');
      const used=(await tx.query(`SELECT COALESCE(SUM(amount_piasters),0)::text AS n FROM active_workshop_shipment_events
        WHERE kind='receipt_link' AND payment_id=$1 AND invoice_id=$2`,[payment,invoice])).rows[0].n;
      const billed=BigInt(shipment.input_snapshot?.calculation?.shippingCollectedPiasters??0);
      const linked=active.filter(e=>e.kind==='receipt_link').reduce((s,e)=>s+BigInt(e.amount_piasters),0n);
      if(n+BigInt(used)>BigInt(allocation.n)||n+linked>billed)
        fail('SHIPMENT_RECEIPT_EXCEEDS','التخصيص يتجاوز السند أو قيمة الشحن المفوترة.');
    } else if(kind==='cost_approve') {
      if(active.some(e=>e.kind==='cost_approve')||n!==BigInt(shipment.cost_piasters))
        fail('SHIPMENT_COST_INVALID','اعتمد تكلفة الشحن المسجلة مرة واحدة.');
      if(lastCostApproval?.action==='finalized'&&BigInt(lastCostApproval.shipping??0)!==n)
        fail('COST_REOPEN_REQUIRED','أعد فتح تكلفة الأمر لمراجعة تكلفة الشحن المرحلة.');
      const expense=await mapping(tx,'carrier_shipping_expense','expense'), payable=await mapping(tx,'carrier_payable','liability');
      jid=await journal(tx,a,eventId,[[expense,n,0],[payable,0,n]]);
    } else if(kind==='carrier_payment'||kind==='compensation_receive') {
      parent=id(input.parentId);
      const source=active.find(e=>e.id===parent&&e.kind===(kind==='carrier_payment'?'cost_approve':'compensation_approve'));
      if(!source) fail('SHIPMENT_PARENT_INVALID','اعتمد أصل التسوية أولًا.');
      const used=active.filter(e=>e.parent_id===parent).reduce((s,e)=>s+BigInt(e.amount_piasters),0n);
      if(used+n>BigInt(source.amount_piasters)) fail('SHIPMENT_EXCEEDS_BALANCE','المبلغ يتجاوز المتبقي.');
      const cashAccount=await mapping(tx,'treasury_cash','asset');
      if(kind==='carrier_payment') {
        const payable=await mapping(tx,'carrier_payable','liability');
        tid=await cashEntry(tx,a,eventId,'out',n);jid=await journal(tx,a,eventId,[[payable,n,0],[cashAccount,0,n]]);
      } else {
        const receivable=await mapping(tx,'carrier_compensation_receivable','asset');
        tid=await cashEntry(tx,a,eventId,'in',n);jid=await journal(tx,a,eventId,[[cashAccount,n,0],[receivable,0,n]]);
      }
    } else if(kind==='compensation_approve') {
      caseId=id(input.caseId);
      const claim=(await tx.query(`SELECT id FROM workshop_defect_cases WHERE id=$1 AND workshop_order_id=$2
        AND case_kind='carrier_loss' AND decision='carrier_claim' AND status='decided' FOR UPDATE`,[caseId,shipment.workshop_order_id])).rows[0];
      if(!claim||active.some(e=>e.kind==='compensation_approve'&&e.case_id===caseId))
        fail('SHIPMENT_CLAIM_INVALID','حالة المطالبة غير معتمدة أو سبق اعتماد تعويضها.');
      const receivable=await mapping(tx,'carrier_compensation_receivable','asset'), income=await mapping(tx,'carrier_compensation_income','revenue');
      jid=await journal(tx,a,eventId,[[receivable,n,0],[income,0,n]]);
    }
  }
  await tx.query(`INSERT INTO workshop_shipment_financial_events
    (id,delivery_id,kind,amount_piasters,parent_id,payment_id,invoice_id,case_id,journal_id,treasury_entry_id,reason,approved_by,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$1)`,
    [eventId,deliveryId,kind,n.toString(),parent,payment,invoice,caseId,jid,tid,reason,a.userId]);
  await tx.query(`INSERT INTO audit_log(id,actor_id,device_id,operation_id,action,entity_type,entity_id,occurred_at,after_data)
    VALUES($1,$2,$3,$4,'workshop.shipment.finance','workshop_shipment',$5,NOW(),$6::jsonb)`,
    [randomUUID(),a.userId,a.deviceId,a.operationId,deliveryId,JSON.stringify({eventId,kind,amountPiasters:n.toString(),parent,payment,invoice,caseId,jid,tid,reason})]);
  return {status:'applied',entityVersion:1,eventId,kind,amountPiasters:n.toString()};
}
