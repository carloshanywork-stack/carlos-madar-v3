import express from 'express';
import {
  cycleReferences, listCycleReviewQueue, createMaintenanceCycle, publishMaintenanceArea,
  listMaintenanceCycles, getMaintenanceCycleOrder, editMaintenanceCycleOrder,
  getMaintenanceCycleProgress, registerCycleDirectory, reviewMachineEligibility
} from '../modules/maintenance/maintenance-cycles.js';
import { createUpdateAuth } from './auth.mjs';
import { mountAppReleases } from './app-releases.mjs';

export function createUpdateApp(db, { origin, nativeSigningKey, mountBusiness, releaseConfig }) {
  const app = express(), auth = createUpdateAuth(db, { origin, nativeSigningKey });
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use((req,res,next) => {
    res.set({ 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff',
      'X-Frame-Options':'DENY' });
    next();
  });
  app.use(express.json({ limit:'256kb' }));
  const route = fn => (req,res,next) => {
    try { res.json(fn(req,res)); } catch (error) { next(error); }
  };
  app.get('/api/v3/health', route(() => ({ status:'partial', scope:'update', modules:['auth','maintenance-cycles'] })));
  app.get('/api/v3/setup/status', route(() => auth.status()));
  app.post('/api/v3/setup/admin', route(req => auth.setup(req)));
  app.post('/api/v3/auth/sessions', route((req,res) => auth.login(req,res)));
  app.get('/api/v3/auth/me', route(req => auth.me(req)));
  app.post('/api/v3/auth/logout', route((req,res) => auth.logout(req,res)));
  const admin = fn => route(req => {
    const actor = auth.authenticate(req);
    if (actor.role !== 'admin') throw Object.assign(new Error('Administrator required.'), { status:403 });
    return fn(req,actor);
  });
  const base = '/api/v3/admin/maintenance';
  app.get(base+'/cycle-references', admin((req,actor) => cycleReferences(db,actor,true)));
  app.get(base+'/directory/review', admin((req,actor) => ({ rows:listCycleReviewQueue(db,actor) })));
  app.post(base+'/directory/:type', admin((req,actor) => registerCycleDirectory(db,actor,req.params.type,req.body,true)));
  app.post(base+'/eligibility', admin((req,actor) => reviewMachineEligibility(db,actor,req.body,true)));
  app.get(base+'/cycles', admin((req,actor) => listMaintenanceCycles(db,actor)));
  app.post(base+'/cycles', admin((req,actor) => createMaintenanceCycle(db,actor,req.body,true)));
  app.post(base+'/cycles/:cycle/areas', admin((req,actor) => publishMaintenanceArea(db,actor,req.params.cycle,req.body,true)));
  app.get(base+'/cycles/:cycle/orders/:order', admin((req,actor) => getMaintenanceCycleOrder(db,actor,req.params.cycle,Number(req.params.order))));
  app.patch(base+'/cycles/:cycle/orders/:order', admin((req,actor) => editMaintenanceCycleOrder(db,actor,req.params.cycle,Number(req.params.order),req.body,true)));
  app.get(base+'/cycles/:cycle/orders/:order/progress', admin((req,actor) => getMaintenanceCycleProgress(db,actor,req.params.cycle,Number(req.params.order))));
  app.post('/api/rep/login', route(req => auth.nativeLogin(req)));
  app.post('/api/rep/refresh', route(req => auth.nativeRefresh(req)));
  app.post('/api/v3/admin/accounts/:id/credential', route(req => {
    const actor=auth.authenticate(req);
    return auth.provision(req,actor,Number(req.params.id));
  }));
  mountAppReleases(app,auth,db,releaseConfig);
  if (mountBusiness) mountBusiness(app,auth);
  app.use((req,res) => res.status(501).json({ error:{ message:'هذا المسار غير متاح في حزمة التحديث الحالية.' } }));
  app.use((error,req,res,next) => {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
    res.status(status).json({ error:{ message:status === 500 ? 'Internal service error.' : error.message } });
  });
  return app;
}
