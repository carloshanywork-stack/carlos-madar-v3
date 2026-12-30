import { postJournalEntry } from '../modules/finance/ledger.service.js';
import { assertCashAvailable,insertTreasuryEntry } from '../modules/finance/treasury.service.js';
import { recordAudit } from '../modules/audit.js';
import { requireOperationKey } from './operations.mjs';

const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const positive=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<1) fail(400,'Positive integer required.');return n;};
const reasonOf=v=>{const s=String(v??'').trim();if(s.length<3||s.length>500) fail(400,'Reason required.');return s;};
const prorate=(part,total,denom)=>Number((BigInt(part)*BigInt(total)*2n+BigInt(denom))/(2n*BigInt(denom)));

export function migrateFinishedReturns(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS update_finished_returns (
    id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id),
    line_id INTEGER NOT NULL REFERENCES sales_invoice_lines(id), order_id INTEGER NOT NULL REFERENCES workshop_orders(id),
    quantity INTEGER NOT NULL CHECK(quantity>0), net_cents INTEGER NOT NULL CHECK(net_cents>0),
    tax_cents INTEGER NOT NULL CHECK(tax_cents>=0), receivable_cents INTEGER NOT NULL CHECK(receivable_cents>=0),
    payable_cents INTEGER NOT NULL CHECK(payable_cents>=0), reason TEXT NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reversed_at TEXT, paid_at TEXT, treasury_entry_id INTEGER REFERENCES treasury_entries(id));`);
}
function journal(db,id,actor,lines,type) {
  return postJournalEntry({sourceType:type,sourceId:id,sourceKey:type+':'+id,actorId:actor,
    description:'مرتجع منتج '+id,lines},db);
}
function creditLines(net,tax,receivable,payable,reverse=false) {
  const lines=[];
  const debit=(mappingKey,amount)=>{if(amount) lines.push({mappingKey,...(reverse?{creditCents:amount}:{debitCents:amount})});};
  const credit=(mappingKey,amount)=>{if(amount) lines.push({mappingKey,...(reverse?{debitCents:amount}:{creditCents:amount})});};
  debit('sales_revenue',net);debit('tax_payable',tax);
  credit('accounts_receivable',receivable);credit('refund_payable',payable);
  return lines;
}
export function mountFinishedReturns(app,auth,db) {
  const admin=(req,res,next)=>{
    try {const a=auth.authenticate(req);if(a.role!=='admin') fail(403,'Administrator required.');
      req.user={id:a.id};next();} catch(error){next(error);}
  };
  const key=requireOperationKey(db),base='/api/v3/update/finished-returns';
  app.get(base,admin,(_req,res)=>res.json(db.prepare('SELECT * FROM update_finished_returns ORDER BY id DESC LIMIT 500').all()));
  app.post(base,admin,key,(req,res,next)=>{
    try {
      const invoiceId=positive(req.body.invoiceId),lineId=positive(req.body.lineId),quantity=positive(req.body.quantity);
      const reason=reasonOf(req.body.reason);
      if(req.body.received!==true) fail(400,'Confirm physical receipt for quarantine.');
      const result=db.transaction(()=>{
        const inv=db.prepare(`SELECT i.*,o.status AS order_status FROM invoices i
          JOIN workshop_orders o ON o.id=i.workshop_order_id
          WHERE i.id=? AND i.kind='sales' AND i.status='approved' AND i.deleted_at IS NULL`).get(invoiceId);
        const line=db.prepare('SELECT * FROM sales_invoice_lines WHERE id=? AND invoice_id=?').get(lineId,invoiceId);
        if(!inv || inv.order_status!=='delivered_archived' || !line || !Number.isSafeInteger(line.quantity) || !inv.subtotal_cents)
          fail(409,'A delivered order and its invoice line are required.');
        if(db.prepare('SELECT 1 FROM update_sales_credits WHERE invoice_id=? AND reversed_at IS NULL').get(invoiceId))
          fail(409,'Existing credits require review before a physical return.');
        const prior=db.prepare(`SELECT COALESCE(SUM(net_cents),0) net,COALESCE(SUM(tax_cents),0) tax
          FROM update_finished_returns WHERE invoice_id=? AND reversed_at IS NULL`).get(invoiceId);
        const used=db.prepare(`SELECT COALESCE(SUM(quantity),0) quantity,COALESCE(SUM(net_cents),0) net
          FROM update_finished_returns WHERE line_id=? AND reversed_at IS NULL`).get(lineId);
        if(quantity>line.quantity-used.quantity) fail(409,'Returned quantity exceeds delivered quantity.');
        const net=prorate(used.quantity+quantity,line.line_total_cents,line.quantity)-used.net;
        const tax=prorate(prior.net+net,inv.tax_cents,inv.subtotal_cents)-prior.tax,total=net+tax;
        if(!Number.isSafeInteger(total)||net<1||tax<0||prior.net+net>inv.subtotal_cents) fail(409,'Invalid return value.');
        const receivable=Math.min(total,inv.remaining_cents),payable=total-receivable;
        if(payable>inv.paid_total_cents) fail(409,'Refund exceeds collected balance.');
        const id=Number(db.prepare(`INSERT INTO update_finished_returns
          (invoice_id,line_id,order_id,quantity,net_cents,tax_cents,receivable_cents,payable_cents,reason,actor_id)
          VALUES(?,?,?,?,?,?,?,?,?,?)`).run(invoiceId,lineId,inv.workshop_order_id,quantity,net,tax,receivable,payable,reason,req.user.id).lastInsertRowid);
        journal(db,id,req.user.id,creditLines(net,tax,receivable,payable),'finished_return');
        const remaining=inv.remaining_cents-receivable;
        db.prepare('UPDATE invoices SET remaining_cents=?,payment_status=? WHERE id=?')
          .run(remaining,remaining===0?'paid':inv.paid_total_cents?'partial':'unpaid',invoiceId);
        recordAudit({database:db,actorId:req.user.id,action:'finished_return',entityType:'invoice',entityId:invoiceId,
          newValues:{id,lineId,quantity,net,tax,receivable,payable}});
        return {id,invoiceId,quantity,netCents:net,taxCents:tax,receivableCents:receivable,payableCents:payable,quarantine:true};
      }).immediate();
      res.status(201).json(result);
    } catch(error){next(error);}
  });
  app.post(base+'/:id/refund',admin,key,(req,res,next)=>{
    try {
      const id=positive(req.params.id),reason=reasonOf(req.body.reason);
      const result=db.transaction(()=>{
        const r=db.prepare('SELECT * FROM update_finished_returns WHERE id=? AND reversed_at IS NULL AND paid_at IS NULL').get(id);
        if(!r || r.payable_cents<1) fail(409,'An unpaid refund obligation is required.');
        assertCashAvailable(r.payable_cents,db);
        const entry=insertTreasuryEntry({database:db,kind:'expense',category:'رد مرتجع',amountCents:r.payable_cents,
          invoiceId:r.invoice_id,reference:'finished-return:'+id,notes:reason,actorId:req.user.id});
        journal(db,id,req.user.id,[{mappingKey:'refund_payable',debitCents:r.payable_cents},
          {mappingKey:'treasury_cash',creditCents:r.payable_cents}],'finished_refund');
        db.prepare('UPDATE update_finished_returns SET paid_at=CURRENT_TIMESTAMP,treasury_entry_id=? WHERE id=?').run(entry,id);
        recordAudit({database:db,actorId:req.user.id,action:'finished_refund',entityType:'invoice',entityId:r.invoice_id,newValues:{id,entry}});
        return {id,treasuryEntryId:entry,amountCents:r.payable_cents};
      }).immediate();
      res.json(result);
    } catch(error){next(error);}
  });
  app.post(base+'/:id/reverse',admin,key,(req,res,next)=>{
    try {
      const id=positive(req.params.id),reason=reasonOf(req.body.reason);
      const result=db.transaction(()=>{
        const r=db.prepare('SELECT * FROM update_finished_returns WHERE id=? AND reversed_at IS NULL AND paid_at IS NULL').get(id);
        if(!r) fail(409,'Only an unpaid return can be reversed.');
        const later=db.prepare('SELECT 1 FROM update_finished_returns WHERE invoice_id=? AND id>? AND reversed_at IS NULL').get(r.invoice_id,id);
        if(later) fail(409,'Reverse later returns for this invoice first.');
        journal(db,id,req.user.id,creditLines(r.net_cents,r.tax_cents,r.receivable_cents,r.payable_cents,true),'finished_return_reversal');
        db.prepare(`UPDATE invoices SET remaining_cents=remaining_cents+?,
          payment_status=CASE WHEN paid_total_cents>0 THEN 'partial' ELSE 'unpaid' END WHERE id=?`).run(r.receivable_cents,r.invoice_id);
        db.prepare('UPDATE update_finished_returns SET reversed_at=CURRENT_TIMESTAMP WHERE id=?').run(id);
        recordAudit({database:db,actorId:req.user.id,action:'finished_return_reversal',entityType:'invoice',entityId:r.invoice_id,newValues:{id,reason}});
        return {id,reversed:true};
      }).immediate();
      res.json(result);
    } catch(error){next(error);}
  });
}
