import { postJournalEntry } from '../modules/finance/ledger.service.js';
import { recordAudit } from '../modules/audit.js';
import { requireOperationKey } from './operations.mjs';

const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const positive=(v,label)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<1) fail(400,'Invalid '+label+'.');return n;};
export function migrateSalesCredits(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS update_sales_credits (
    id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id),
    net_cents INTEGER NOT NULL CHECK(net_cents>0), tax_cents INTEGER NOT NULL CHECK(tax_cents>=0),
    reason TEXT NOT NULL, actor_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reversed_at TEXT, reversed_by INTEGER REFERENCES users(id));`);
}
export function mountSalesCredits(app,auth,db) {
  const admin=(req,res,next)=>{
    try {const actor=auth.authenticate(req);if(actor.role!=='admin') fail(403,'Administrator required.');
      req.user={id:actor.id};next();} catch(error){next(error);}
  };
  app.get('/api/v3/update/invoices/:id/credits',admin,(req,res,next)=>{
    try {res.json(db.prepare('SELECT * FROM update_sales_credits WHERE invoice_id=? ORDER BY id').all(positive(req.params.id,'invoice')));}
    catch(error){next(error);}
  });
  app.post('/api/v3/update/invoices/:id/credits',admin,requireOperationKey(db),(req,res,next)=>{
    try {
      const invoiceId=positive(req.params.id,'invoice'),net=positive(req.body.netCents,'net amount');
      const reason=String(req.body.reason??'').trim();if(reason.length<3||reason.length>500) fail(400,'Reason required.');
      const result=db.transaction(()=>{
        const inv=db.prepare("SELECT * FROM invoices WHERE id=? AND kind='sales' AND status='approved' AND deleted_at IS NULL").get(invoiceId);
        if(!inv || !inv.subtotal_cents) fail(409,'Approved sales invoice required.');
        if(db.prepare('SELECT 1 FROM update_finished_returns WHERE invoice_id=? AND reversed_at IS NULL').get(invoiceId))
          fail(409,'Physical returns already affect this invoice; review is required.');
        const prior=db.prepare(`SELECT COALESCE(SUM(net_cents),0) net,COALESCE(SUM(tax_cents),0) tax
          FROM update_sales_credits WHERE invoice_id=? AND reversed_at IS NULL`).get(invoiceId);
        if(net>inv.subtotal_cents-prior.net) fail(409,'Credit exceeds original invoice net.');
        const cumulative=Number((BigInt(prior.net+net)*BigInt(inv.tax_cents)*2n+BigInt(inv.subtotal_cents))/(2n*BigInt(inv.subtotal_cents)));
        const tax=cumulative-prior.tax,total=net+tax;
        if(tax<0 || total>inv.remaining_cents) fail(409,'Credit exceeds outstanding balance. Cash refunds require separate review.');
        const id=Number(db.prepare('INSERT INTO update_sales_credits(invoice_id,net_cents,tax_cents,reason,actor_id) VALUES(?,?,?,?,?)')
          .run(invoiceId,net,tax,reason,req.user.id).lastInsertRowid);
        const lines=[{mappingKey:'sales_revenue',debitCents:net},{mappingKey:'accounts_receivable',creditCents:total}];
        if(tax) lines.push({mappingKey:'tax_payable',debitCents:tax});
        postJournalEntry({sourceType:'sales_credit',sourceId:id,sourceKey:'sales_credit:'+id,
          description:reason,actorId:req.user.id,lines},db);
        const remaining=inv.remaining_cents-total;
        db.prepare('UPDATE invoices SET remaining_cents=?,payment_status=? WHERE id=?')
          .run(remaining,remaining===0?'paid':inv.paid_total_cents?'partial':'unpaid',invoiceId);
        recordAudit({database:db,actorId:req.user.id,action:'sales_credit',entityType:'invoice',entityId:invoiceId,newValues:{id,net,tax}});
        return {id,invoiceId,netCents:net,taxCents:tax,remainingCents:remaining};
      }).immediate();
      res.status(201).json(result);
    } catch(error){next(error);}
  });
  app.post('/api/v3/update/credits/:id/reverse',admin,requireOperationKey(db),(req,res,next)=>{
    try {
      const creditId=positive(req.params.id,'credit'),reason=String(req.body.reason??'').trim();
      if(reason.length<3||reason.length>500) fail(400,'Reason required.');
      const result=db.transaction(()=>{
        const c=db.prepare('SELECT * FROM update_sales_credits WHERE id=?').get(creditId);
        if(!c || c.reversed_at) fail(409,'Active credit required.');
        const total=c.net_cents+c.tax_cents;
        const lines=[{mappingKey:'sales_revenue',creditCents:c.net_cents},{mappingKey:'accounts_receivable',debitCents:total}];
        if(c.tax_cents) lines.push({mappingKey:'tax_payable',creditCents:c.tax_cents});
        postJournalEntry({sourceType:'sales_credit_reversal',sourceId:creditId,sourceKey:'sales_credit_reversal:'+creditId,
          description:reason,actorId:req.user.id,lines},db);
        db.prepare('UPDATE invoices SET remaining_cents=remaining_cents+?,payment_status=CASE WHEN paid_total_cents>0 THEN \'partial\' ELSE \'unpaid\' END WHERE id=?')
          .run(total,c.invoice_id);
        db.prepare('UPDATE update_sales_credits SET reversed_at=CURRENT_TIMESTAMP,reversed_by=? WHERE id=?').run(req.user.id,creditId);
        recordAudit({database:db,actorId:req.user.id,action:'reverse_sales_credit',entityType:'invoice',entityId:c.invoice_id,newValues:{creditId}});
        return {id:creditId,reversed:true};
      }).immediate();
      res.json(result);
    } catch(error){next(error);}
  });
}
