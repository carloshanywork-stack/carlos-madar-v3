import { createHash } from 'node:crypto';

const active=new Set();
export const isOperationActive=(actor,key)=>active.has(actor+':'+key);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const canonical=value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value==='object' ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])) : value;
const hash=value=>createHash('sha256').update(value).digest('hex');

export function migrateUpdateOperations(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS update_business_operations (
    actor_id INTEGER NOT NULL REFERENCES users(id), operation_id TEXT NOT NULL,
    fingerprint TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','finished')),
    status INTEGER, response_json TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(actor_id,operation_id));
    CREATE TABLE IF NOT EXISTS update_operation_reconciliations (
      actor_id INTEGER NOT NULL REFERENCES users(id), operation_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL, outcome TEXT NOT NULL CHECK(outcome IN ('committed','not_committed')),
      evidence TEXT NOT NULL, reason TEXT NOT NULL, reviewed_by INTEGER NOT NULL REFERENCES users(id),
      reviewed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(actor_id,operation_id));`);
}

// A pending operation is never automatically repeated after a process failure.
// Its business transaction may already have committed and requires reconciliation.
export function requireOperationKey(db) {
  return (req,res,next) => {
    if (['GET','HEAD','OPTIONS'].includes(req.method)) return next();
    if (!req.is('application/json') && !req.updateUploadFingerprint) return res.status(415).json({error:'JSON required for this operation.'});
    const key=String(req.get('idempotency-key')??'').toLowerCase();
    if (!uuid.test(key)) return res.status(400).json({error:'A UUID v4 Idempotency-Key is required.'});
    const actor=req.user.id;
    const fingerprint=hash(JSON.stringify([req.method,req.originalUrl,canonical(req.body??{}),req.updateUploadFingerprint??null]));
    const claim=db.transaction(() => {
      const old=db.prepare('SELECT * FROM update_business_operations WHERE actor_id=? AND operation_id=?').get(actor,key);
      if (old) return old;
      db.prepare("INSERT INTO update_business_operations(actor_id,operation_id,fingerprint,state) VALUES(?,?,?,'pending')").run(actor,key,fingerprint);
      return null;
    }).immediate();
    if (claim) {
      if (claim.fingerprint!==fingerprint) return res.status(409).json({error:'Operation key was used with different input.'});
      if (claim.state==='pending') return res.status(409).json({error:'Operation outcome requires reconciliation.',code:'OPERATION_PENDING'});
      return res.status(claim.status).json(JSON.parse(claim.response_json));
    }
    const activeKey=actor+':'+key;active.add(activeKey);
    const original=res.json.bind(res);
    res.json=body => {
      active.delete(activeKey);
      const serialized=JSON.stringify(body);
      if (res.statusCode >= 500) return original(body);
      db.prepare("UPDATE update_business_operations SET state='finished',status=?,response_json=? WHERE actor_id=? AND operation_id=? AND state='pending'")
        .run(res.statusCode,serialized,actor,key);
      return original(body);
    };
    const path=req.originalUrl.split('?')[0];
    if (/\/finance\/invoices\/\d+\/(receipt|payment)$/.test(path) ||
        /\/finance\/invoices\/purchase(?:\/matched)?$/.test(path) || path.endsWith('/workshop/procurement/receipts'))
      req.body={...req.body,operationId:key};
    next();
  };
}

export function operationStatus(db,actor,key) {
  if (!uuid.test(key)) return null;
  return db.prepare('SELECT operation_id,state,status FROM update_business_operations WHERE actor_id=? AND operation_id=?').get(actor,key.toLowerCase()) ?? null;
}
