import { Router } from 'express';
import { asyncHandler, requireObject } from '../http.js';
import {
  cycleReferences, listMaintenanceCycles, createMaintenanceCycle, publishMaintenanceArea,
  getMaintenanceCycleOrder, getMaintenanceCycleProgress, editMaintenanceCycleOrder, listCycleReviewQueue,
  registerCycleDirectory, reviewMachineEligibility,
} from './maintenance-cycles.js';

export function maintenanceCycleRouter(db, enabled = false, directoryEnabled = false) {
  const router=Router();
  router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
  router.get('/cycle-references',asyncHandler((req,res)=>res.json({...cycleReferences(db,req.user,enabled),directoryReviewEnabled:directoryEnabled})));
  router.get('/cycles',asyncHandler((req,res)=>res.json(listMaintenanceCycles(db,req.user))));
  router.post('/cycles',asyncHandler((req,res)=>res.status(201).json(createMaintenanceCycle(db,req.user,requireObject(req.body),enabled))));
  router.post('/cycles/:id/areas',asyncHandler((req,res)=>res.status(201).json(publishMaintenanceArea(db,req.user,req.params.id,requireObject(req.body),enabled))));
  router.get('/cycles/:id/orders/:orderId/progress',asyncHandler((req,res)=>res.json(getMaintenanceCycleProgress(db,req.user,req.params.id,req.params.orderId))));
  router.get('/cycles/:id/orders/:orderId',asyncHandler((req,res)=>res.json(getMaintenanceCycleOrder(db,req.user,req.params.id,req.params.orderId))));
  router.patch('/cycles/:id/orders/:orderId',asyncHandler((req,res)=>res.json(editMaintenanceCycleOrder(db,req.user,req.params.id,req.params.orderId,requireObject(req.body),enabled))));
  router.get('/directory/review',asyncHandler((req,res)=>res.json({rows:listCycleReviewQueue(db,req.user)})));
  router.post('/directory/eligibility',asyncHandler((req,res)=>res.status(201).json(reviewMachineEligibility(db,req.user,requireObject(req.body),directoryEnabled))));
  router.post('/directory/:type',asyncHandler((req,res)=>res.status(201).json(registerCycleDirectory(db,req.user,req.params.type,requireObject(req.body),directoryEnabled))));
  return router;
}
