import { mountQualityPhotoReads } from './quality-photos.mjs';
import { mountFinishedReturns } from './finished-returns.mjs';
import { mountRevaluation } from './revaluation.mjs';
import { mountSalesCredits } from './sales-credits.mjs';
import { mountClientMerges } from './clients-merge.mjs';
import { mountUpdateExports } from './exports.mjs';
import { mountUpdateFiles } from './files.mjs';
import { mountUpdateAttachments } from './attachments.mjs';
import { syncEmployeeForUser } from '../modules/employees/user-sync.js';
import { getPendingVisitReviews } from '../modules/supervisor/service.js';
import { requireOperationKey, operationStatus, isOperationActive } from './operations.mjs';
import clients from '../modules/clients/routes.js';
import maintenance from '../modules/maintenance/routes.js';
import rep from '../modules/rep/routes.js';
import supervisor from '../modules/supervisor/routes.js';
import workshop from '../modules/workshop/routes.js';
import warehouse from '../modules/warehouse/routes.js';
import finance from '../modules/finance/routes.js';
import employees from '../modules/employees/routes.js';
import staff from '../modules/employees/staff-routes.js';
import attendance from '../modules/employees/attendance-routes.js';
import notifications from '../modules/notifications/routes.js';
import operations from '../modules/operations/routes.js';
import pricing from '../integrations/v3/pricing-router.js';
import { getMaintenanceAreaAnalysis,getMaintenanceAnalysisRecords } from '../modules/maintenance/analysis.js';

const repRoutes = [
  ['GET',/^\/(today-route|fault-reasons|map\/points|location-confirmations|attendance\/today)$/],
  ['GET',/^\/visits\/[0-9a-f-]+\/review-status$/],
  ['POST',/^\/machines\/\d+\/(start-work|stop-work|confirm-location|corrections)$/],
  ['POST',/^\/(sync-visit|tracking|track-location|location-ping)$/],
  ['POST',/^\/(attendance\/sync|device-heartbeat)$/],
];
const modules = [
  ['/api/clients',clients,['admin','workshop']],
  ['/api/maintenance',maintenance,['admin']],
  ['/api/supervisor',supervisor,['admin']],
  ['/api/v3/supervisor',supervisor,['admin']],
  ['/api/workshop',workshop,['admin','workshop']],
  ['/api/warehouse',warehouse,['admin','workshop']],
  ['/api/finance',finance,['admin']],
  ['/api/employees',employees,['admin']],
  ['/api/staff',staff,['admin']],
  ['/api/attendance',attendance,['admin']],
  ['/api/notifications',notifications,['admin','workshop','rep']],
  ['/api/operations',operations,['admin']],
  ['/api/v3',pricing,['admin']],
];
export { modules as updateBusinessModules };

export function mountBusiness(app, auth, db, originals) {
  mountUpdateExports(app,auth,db);
  mountClientMerges(app,auth,db);
  mountSalesCredits(app,auth,db);
  mountFinishedReturns(app,auth,db);
  mountRevaluation(app,auth,db);
  mountQualityPhotoReads(app,auth,db);
  const fileReader=mountUpdateFiles(app,auth,db,originals);
  const authenticated = (req,res,next) => {
    try {
      const actor=auth.authenticate(req);
      const row=db.prepare('SELECT id,username,full_name,role,assigned_regions_json,is_online,last_location_json FROM users WHERE id=?').get(actor.id);
      req.updateActor=actor;
      let regions=[];
      try { regions=JSON.parse(row.assigned_regions_json ?? '[]'); } catch {}
      req.user={id:row.id,username:row.username,fullName:row.full_name,role:actor.role==='workshop'?'operations':actor.role,
        department:actor.role==='workshop'?'Workshop':undefined,
        departmentLabel:actor.role==='workshop'?'Workshop':undefined,assignedRegions:Array.isArray(regions)?regions:[],isOnline:Boolean(row.is_online)};
      next();
    } catch(error) { next(error); }
  };
  mountUpdateAttachments(app,authenticated,db);
  app.get('/api/supervisor/qa/queue',authenticated,(req,res)=>{
    if (req.updateActor.role!=='admin') return res.status(403).json({error:'Access denied.'});
    const visits=getPendingVisitReviews(db).map(visit=>{
      const result={...visit};
      if (visit.source==='office') {
        const refs=fileReader.listCardPhotos(req.user.id,visit.cardId);
        for (const phase of ['before','after']) result[phase+'Photos']=refs.filter(r=>r.reference.phase===phase).map(r=>({
          url:'/api/v3/update/files/card/'+visit.cardId+'/'+phase+'/'+r.reference.pathHash,availability:r.availability
        }));
      } else {
        for (const phase of ['before','after']) result[phase+'Photos']=visit[phase+'Photos'].map(p=>({
          ...p,url:p.id?'/api/v3/update/files/visit/'+p.id:null
        }));
      }
      return result;
    });
    res.set('Cache-Control','private, no-store').json({success:true,visits});
  });
  const adminOnly=(req,res,next)=>req.user.role==='admin'?next():res.status(403).json({error:'Access denied.'});
  app.get('/api/v3/admin/accounts',authenticated,adminOnly,(_req,res)=>{
    res.json({accounts:db.prepare(`SELECT u.id,u.username,u.full_name,u.role,u.active,
      g.role AS update_role, CASE WHEN c.user_id IS NULL OR g.user_id IS NULL THEN 0 ELSE 1 END AS provisioned
      FROM users u LEFT JOIN update_credentials c ON c.user_id=u.id
      LEFT JOIN update_role_grants g ON g.user_id=u.id
      WHERE u.deleted_at IS NULL ORDER BY u.id`).all()});
  });
  app.get('/api/v3/update/health',authenticated,adminOnly,(_req,res)=>{
    const schema=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='update_runtime_schema'").get()
      ? db.prepare('SELECT MAX(version) AS version FROM update_runtime_schema').get()?.version : null;
    res.json({scope:'update',database:db.prepare('SELECT 1 AS ready').get().ready,schema,
      externalMonitoring:false});
  });
  app.get('/api/v3/update/maintenance-analysis',authenticated,adminOnly,(req,res,next)=>{
    try {
      const areas=getMaintenanceAreaAnalysis({month:req.query.month},db).map(a=>({
        area:a.area,totalCount:a.total_count,completedCount:a.completed_count,missingCount:a.missing_count,
        completionRatio:a.completion_ratio,missingMachines:a.missing_machines.map(m=>({code:m.code,nameAr:m.name_ar}))
      }));
      const records=getMaintenanceAnalysisRecords({month:req.query.month},db).map(r=>({
        area:r.area,machineCode:r.machine_code,machineName:r.machine_name,month:r.archive_month,
        statusLabel:r.card_status,lines:r.maintenance_lines
      }));
      const totals=areas.reduce((t,a)=>({areas:t.areas+1,machines:t.machines+a.totalCount,
        completed:t.completed+a.completedCount,missing:t.missing+a.missingCount}),{areas:0,machines:0,completed:0,missing:0});
      res.json({analysis:{areas,totals},records:{records},notes:{areas:[]}});
    } catch(error) {next(error);}
  });
  app.get('/api/v3/update/overview', authenticated, (req,res) => {
    if (req.user.role!=='admin') return res.status(403).json({error:'Administrator required.'});
    const count=(sql)=>Number(db.prepare(sql).get().n);
    res.json({operations:{pending_approvals:count("SELECT COUNT(*) n FROM rep_visit_reviews WHERE status='pending'"),
      pending_conflicts:count("SELECT COUNT(*) n FROM update_business_operations WHERE state='pending'")},
      clients:count('SELECT COUNT(*) n FROM clients WHERE deleted_at IS NULL'),
      pendingVisits:count("SELECT COUNT(*) n FROM rep_visit_reviews WHERE status='pending'"),
      maintenanceOrders:count('SELECT COUNT(*) n FROM maintenance_orders WHERE deleted_at IS NULL'),
      workshopOrders:count('SELECT COUNT(*) n FROM workshop_orders WHERE deleted_at IS NULL'),
      invoices:count('SELECT COUNT(*) n FROM invoices WHERE deleted_at IS NULL')});
  });
  app.get('/api/v3/update/stock-counts', authenticated, (req,res) => {
    if (!['admin','operations'].includes(req.user.role)) return res.status(403).json({error:'Access denied.'});
    const sessions=db.prepare('SELECT * FROM stock_count_sessions ORDER BY id DESC LIMIT 100').all();
    res.json({sessions:sessions.map(row=>({...row,lines:db.prepare('SELECT * FROM stock_count_lines WHERE session_id=? ORDER BY id').all(row.id)}))});
  });
  app.post('/api/v3/admin/accounts', authenticated, (req,res,next) => {
    try { res.status(201).json(auth.createAccount(req,req.updateActor,syncEmployeeForUser)); }
    catch(error) { next(error); }
  });
  app.get('/api/v3/update/operations-pending',authenticated,adminOnly,(_req,res)=>{
    res.json(db.prepare(`SELECT actor_id,operation_id,fingerprint,created_at FROM update_business_operations
      WHERE state='pending' ORDER BY created_at LIMIT 200`).all());
  });
  app.post('/api/v3/update/operations-pending/:actor/:id/reconcile',authenticated,adminOnly,(req,res,next)=>{
    try {
      const actor=Number(req.params.actor),key=req.params.id.toLowerCase();
      const {outcome,evidence,reason,confirmed}=req.body??{};
      if (!Number.isSafeInteger(actor) || actor<1 || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key) ||
          !['committed','not_committed'].includes(outcome) || confirmed!==true ||
          typeof evidence!=='string' || evidence.trim().length<3 || evidence.length>500 ||
          typeof reason!=='string' || reason.trim().length<3 || reason.length>500)
        return res.status(400).json({error:'Explicit review and evidence are required.'});
      if (isOperationActive(actor,key)) return res.status(409).json({error:'Operation is still running.'});
      const result=db.transaction(()=>{
        const prior=db.prepare('SELECT * FROM update_operation_reconciliations WHERE actor_id=? AND operation_id=?').get(actor,key);
        if (prior) {
          if (prior.outcome!==outcome || prior.evidence!==evidence.trim() || prior.reason!==reason.trim())
            throw Object.assign(new Error('Reconciliation already recorded.'),{status:409});
          return {outcome:prior.outcome,replayed:true};
        }
        const row=db.prepare("SELECT * FROM update_business_operations WHERE actor_id=? AND operation_id=? AND state='pending'").get(actor,key);
        if (!row) throw Object.assign(new Error('Pending operation unavailable.'),{status:409});
        db.prepare(`INSERT INTO update_operation_reconciliations
          (actor_id,operation_id,fingerprint,outcome,evidence,reason,reviewed_by) VALUES(?,?,?,?,?,?,?)`)
          .run(actor,key,row.fingerprint,outcome,evidence.trim(),reason.trim(),req.user.id);
        if (outcome==='not_committed')
          db.prepare('DELETE FROM update_business_operations WHERE actor_id=? AND operation_id=?').run(actor,key);
        else db.prepare(`UPDATE update_business_operations SET state='finished',status=409,response_json=?
          WHERE actor_id=? AND operation_id=?`).run(JSON.stringify({code:'OPERATION_RECONCILED',
            error:'Operation was committed. Read the referenced record.',reference:evidence.trim()}),actor,key);
        return {outcome,replayed:false};
      }).immediate();
      res.json(result);
    } catch(error) {next(error);}
  });
  app.get('/api/v3/update/operations/:id', authenticated, (req,res) => {
    const row=operationStatus(db,req.user.id,req.params.id);
    return row ? res.json(row) : res.status(404).json({error:'Operation unavailable.'});
  });
  app.use('/api/rep', authenticated, (req,res,next) => {
    if (req.user.role!=='rep') return res.status(403).json({error:'Representative access required.'});
    if (!repRoutes.some(([method,pattern])=>method===req.method && pattern.test(req.path)))
      return res.status(404).json({error:'Route unavailable.'});
    next();
  },rep);
  for (const [prefix,router,roles] of modules) {
    app.use(prefix, authenticated, (req,res,next) => {
      if (!roles.includes(req.updateActor.role)) return res.status(403).json({error:'Access denied.'});
      if (prefix==='/api/staff' && !['GET','HEAD'].includes(req.method))
        return res.status(403).json({error:'Use the update account provisioning service.'});
      if (req.updateActor.role==='workshop') {
        if (prefix==='/api/clients' && !['GET','HEAD'].includes(req.method))
          return res.status(403).json({error:'Administrator required.'});
        if (prefix==='/api/workshop' &&
            ((!['GET','HEAD'].includes(req.method) &&
              !/^\/orders\/[^/]+\/(?:stage-log|qa-submit|qa-review|designs|production-preparation|cancel-production-preparation|start-production|confirm-cut-plan-offcuts|confirm-cut-plan-returns|ready|deliver)$/.test(req.path)) ||
             /^\/(?:costing-rates|procurement|quotations)(?:\/|$)/.test(req.path)))
          return res.status(403).json({error:'Administrator required for commercial operations.'});
        if (prefix==='/api/warehouse' && !['GET','HEAD'].includes(req.method) &&
            !/^\/(?:issue|return|reservations(?:\/[^/]+\/release)?)$/.test(req.path))
          return res.status(403).json({error:'Administrator required for warehouse master data.'});
        if (prefix==='/api/workshop' && /^\/orders\/[^/]+\/qa-review$/.test(req.path))
          req.user.role='supervisor';
      }
      if (prefix==='/api/maintenance' && /(?:import-server-folder|process-folder|test-mock|storage-explorer|unmatched|cib-sites\/import|machines\/import)/i.test(req.path))
        return res.status(404).json({error:'This route is unavailable in the isolated runtime.'});
      next();
    }, ...(['/api/clients','/api/maintenance','/api/supervisor','/api/v3/supervisor',
      '/api/workshop','/api/warehouse','/api/finance','/api/employees','/api/staff','/api/attendance'].includes(prefix)
      ? [requireOperationKey(db)] : []), router);
  }
}
