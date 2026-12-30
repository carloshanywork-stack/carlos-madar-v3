import { createHash } from 'node:crypto';
import { recordAudit } from '../modules/audit.js';
import { requireOperationKey } from './operations.mjs';

const ident=s=>'"'+String(s).replaceAll('"','""')+'"';
const hash=row=>createHash('sha256').update(JSON.stringify(row)).digest('hex');
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const id=value=>{const n=Number(value);if(!Number.isSafeInteger(n)||n<1) fail(400,'Invalid client id.');return n;};
export function migrateClientMerges(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS update_client_merges (
    id INTEGER PRIMARY KEY, source_id INTEGER NOT NULL REFERENCES clients(id),
    target_id INTEGER NOT NULL REFERENCES clients(id), reason TEXT NOT NULL,
    rows_json TEXT NOT NULL CHECK(json_valid(rows_json)), source_hash TEXT NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reversed_at TEXT, reversed_by INTEGER REFERENCES users(id));
    CREATE UNIQUE INDEX IF NOT EXISTS update_client_merge_active ON update_client_merges(source_id)
      WHERE reversed_at IS NULL;`);
}

export function mountClientMerges(app,auth,db) {
  const admin=(req,res,next)=>{
    try {const actor=auth.authenticate(req);if(actor.role!=='admin') fail(403,'Administrator required.');
      req.user={id:actor.id};next();} catch(error){next(error);}
  };
  const refs=()=>{
    const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    return tables.flatMap(({name})=>db.pragma('foreign_key_list('+ident(name)+')')
      .filter(f=>f.table==='clients' && (f.to==='id' || !f.to)).map(f=>({table:name,column:f.from})));
  };
  const keys=table=>db.pragma('table_info('+ident(table)+')').filter(c=>c.pk).sort((a,b)=>a.pk-b.pk).map(c=>c.name);
  const where=ks=>ks.map(k=>ident(k)+' IS ?').join(' AND ');
  app.get('/api/v3/update/client-merges',admin,(_req,res)=>res.json(db.prepare(
    'SELECT id,source_id,target_id,reason,actor_id,created_at,reversed_at FROM update_client_merges ORDER BY id DESC').all()));
  app.post('/api/v3/update/client-merges',admin,requireOperationKey(db),(req,res,next)=>{
    try {
      const source=id(req.body.sourceId),target=id(req.body.targetId),reason=String(req.body.reason??'').trim();
      if(source===target || reason.length<3 || reason.length>500) fail(400,'Distinct clients and a reason are required.');
      const result=db.transaction(()=>{
        for(const n of [source,target]) if(!db.prepare('SELECT 1 FROM clients WHERE id=? AND deleted_at IS NULL').get(n)) fail(409,'Active client required.');
        if(db.prepare('SELECT 1 FROM update_client_merges WHERE reversed_at IS NULL AND (source_id=? OR target_id=?)').get(target,source))
          fail(409,'Merge chains require prior review.');
        const journal=[];
        for(const {table,column} of refs()) {
          const ks=keys(table), rows=db.prepare('SELECT * FROM '+ident(table)+' WHERE '+ident(column)+'=?').all(source);
          if(!rows.length) continue;
          if(!ks.length) fail(409,'A referenced table has no stable primary key.');
          for(const row of rows) {
            const before=ks.map(k=>row[k]),after=ks.map(k=>k===column?target:row[k]);
            const changed=db.prepare('UPDATE '+ident(table)+' SET '+ident(column)+'=? WHERE '+where(ks)+' AND '+ident(column)+'=?')
              .run(target,...before,source);
            if(changed.changes!==1) fail(409,'Reference changed during merge.');
            const current=db.prepare('SELECT * FROM '+ident(table)+' WHERE '+where(ks)).get(...after);
            journal.push({table,column,keys:ks,values:after,hash:hash(current)});
          }
        }
        db.prepare('UPDATE clients SET deleted_at=CURRENT_TIMESTAMP WHERE id=?').run(source);
        const sourceHash=hash(db.prepare('SELECT * FROM clients WHERE id=?').get(source));
        const result=db.prepare('INSERT INTO update_client_merges(source_id,target_id,reason,rows_json,source_hash,actor_id) VALUES(?,?,?,?,?,?)')
          .run(source,target,reason,JSON.stringify(journal),sourceHash,req.user.id);
        recordAudit({database:db,actorId:req.user.id,action:'merge_clients',entityType:'client',entityId:source,newValues:{target,mergeId:Number(result.lastInsertRowid)}});
        return {id:Number(result.lastInsertRowid),sourceId:source,targetId:target,references:journal.length};
      }).immediate();
      res.status(201).json(result);
    } catch(error) {if(error.code?.startsWith('SQLITE_CONSTRAINT')) error.status=409;next(error);}
  });
  app.post('/api/v3/update/client-merges/:id/reverse',admin,requireOperationKey(db),(req,res,next)=>{
    try {
      const mergeId=id(req.params.id);
      const result=db.transaction(()=>{
        const m=db.prepare('SELECT * FROM update_client_merges WHERE id=?').get(mergeId);
        if(!m || m.reversed_at) fail(409,'Active merge required.');
        if(hash(db.prepare('SELECT * FROM clients WHERE id=?').get(m.source_id))!==m.source_hash) fail(409,'Source changed after merge.');
        const rows=JSON.parse(m.rows_json);
        for(const r of rows) {
          const current=db.prepare('SELECT * FROM '+ident(r.table)+' WHERE '+where(r.keys)).get(...r.values);
          if(!current || current[r.column]!==m.target_id || hash(current)!==r.hash) fail(409,'A merged record changed; review is required.');
        }
        for(const r of rows) db.prepare('UPDATE '+ident(r.table)+' SET '+ident(r.column)+'=? WHERE '+where(r.keys)).run(m.source_id,...r.values);
        db.prepare('UPDATE clients SET deleted_at=NULL WHERE id=?').run(m.source_id);
        db.prepare('UPDATE update_client_merges SET reversed_at=CURRENT_TIMESTAMP,reversed_by=? WHERE id=?').run(req.user.id,mergeId);
        recordAudit({database:db,actorId:req.user.id,action:'reverse_client_merge',entityType:'client',entityId:m.source_id,newValues:{mergeId}});
        return {id:mergeId,reversed:true};
      }).immediate();
      res.json(result);
    } catch(error) {if(error.code?.startsWith('SQLITE_CONSTRAINT')) error.status=409;next(error);}
  });
}
