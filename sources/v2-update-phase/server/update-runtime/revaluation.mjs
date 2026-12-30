import { postJournalEntry } from '../modules/finance/ledger.service.js';
import { recordAudit } from '../modules/audit.js';
import { requireOperationKey } from './operations.mjs';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const positive=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<1) fail(400,'Invalid identifier or cost.');return n;};
export function migrateRevaluation(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS update_inventory_revaluations (
    id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id),
    quantity REAL NOT NULL, old_unit_cents INTEGER NOT NULL, new_unit_cents INTEGER NOT NULL,
    delta_cents INTEGER NOT NULL, reason TEXT NOT NULL, actor_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reversed_at TEXT, reversed_by INTEGER REFERENCES users(id));`);
}
function journal(db,id,delta,actor,reverse=false) {
  const amount=Math.abs(delta),increase=delta>0;
  return postJournalEntry({sourceType:reverse?'inventory_revaluation_reversal':'inventory_revaluation',
    sourceId:id,sourceKey:(reverse?'inventory_revaluation_reversal:':'inventory_revaluation:')+id,actorId:actor,
    description:'إعادة تقييم المخزون '+id,lines:[
      {mappingKey:'inventory',...(increase?{debitCents:amount}:{creditCents:amount})},
      {mappingKey:'inventory_revaluation',...(increase?{creditCents:amount}:{debitCents:amount})}
    ]},db);
}
export function mountRevaluation(app,auth,db) {
  const admin=(req,res,next)=>{
    try {const actor=auth.authenticate(req);if(actor.role!=='admin') fail(403,'Administrator required.');
      req.user={id:actor.id};next();} catch(error){next(error);}
  };
  app.get('/api/v3/update/inventory/revaluations',admin,(_req,res)=>res.json(db.prepare(
    'SELECT * FROM update_inventory_revaluations ORDER BY id DESC LIMIT 500').all()));
  app.post('/api/v3/update/inventory/revaluations',admin,requireOperationKey(db),(req,res,next)=>{
    try {
      const materialId=positive(req.body.materialId),cost=positive(req.body.unitCostCents),reason=String(req.body.reason??'').trim();
      if(reason.length<3||reason.length>500) fail(400,'Reason required.');
      const result=db.transaction(()=>{
        const m=db.prepare('SELECT * FROM materials WHERE id=? AND active=1 AND deleted_at IS NULL').get(materialId);
        if(!m || m.is_customer_owned || m.stock<=0 || m.reserved_stock>0) fail(409,'Unreserved company stock required.');
        if(cost!==m.unit_cost_cents) fail(409,'Revaluation must use the last recorded purchase price.');
        const old=Number(m.weighted_average_cost_cents),qty=Number(m.stock);
        const delta=Math.round(qty*cost)-Math.round(qty*old);
        if(!Number.isSafeInteger(delta)||!delta) fail(409,'A nonzero safe valuation change is required.');
        const id=Number(db.prepare(`INSERT INTO update_inventory_revaluations
          (material_id,quantity,old_unit_cents,new_unit_cents,delta_cents,reason,actor_id) VALUES(?,?,?,?,?,?,?)`)
          .run(materialId,qty,old,cost,delta,reason,req.user.id).lastInsertRowid);
        journal(db,id,delta,req.user.id);
        db.prepare('UPDATE materials SET weighted_average_cost_cents=? WHERE id=?').run(cost,materialId);
        recordAudit({database:db,actorId:req.user.id,action:'inventory_revaluation',entityType:'material',entityId:materialId,newValues:{id,delta}});
        return {id,materialId,deltaCents:delta};
      }).immediate();
      res.status(201).json(result);
    } catch(error){next(error);}
  });
  app.post('/api/v3/update/inventory/revaluations/:id/reverse',admin,requireOperationKey(db),(req,res,next)=>{
    try {
      const id=positive(req.params.id),reason=String(req.body.reason??'').trim();
      if(reason.length<3||reason.length>500) fail(400,'Reason required.');
      const result=db.transaction(()=>{
        const r=db.prepare('SELECT * FROM update_inventory_revaluations WHERE id=? AND reversed_at IS NULL').get(id);
        const m=r && db.prepare('SELECT stock,weighted_average_cost_cents FROM materials WHERE id=?').get(r.material_id);
        if(!m || m.stock!==r.quantity || m.weighted_average_cost_cents!==r.new_unit_cents)
          fail(409,'Stock changed after revaluation; review required.');
        journal(db,id,-r.delta_cents,req.user.id,true);
        db.prepare('UPDATE materials SET weighted_average_cost_cents=? WHERE id=?').run(r.old_unit_cents,r.material_id);
        db.prepare('UPDATE update_inventory_revaluations SET reversed_at=CURRENT_TIMESTAMP,reversed_by=? WHERE id=?').run(req.user.id,id);
        recordAudit({database:db,actorId:req.user.id,action:'reverse_inventory_revaluation',entityType:'material',entityId:r.material_id,newValues:{id,reason}});
        return {id,reversed:true};
      }).immediate();res.json(result);
    } catch(error){next(error);}
  });
}
