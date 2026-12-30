import { Router } from 'express';
import { requireRoles } from '../../modules/auth/authorization.js';
import { calculateUnifiedQuote } from './src/workshop/unified-pricing-engine.mjs';
import { calculateExactSheetGrid, calculateWorkshopPriceV2 } from './src/workshop/owner-policy-v2.mjs';

const router = Router();
const pricingAccess = requireRoles(['admin'],
  'صلاحية التسعير مطلوبة.');
// These endpoints calculate only. Saving and committing remain in the V2 services.
for (const [path, calculate] of [
  ['/pricing/calculate-unified', calculateUnifiedQuote],
  ['/pricing/calculate-v2', calculateWorkshopPriceV2],
  ['/workshop/cut-grid-v2', calculateExactSheetGrid],
]) {
  router.post(path, pricingAccess, (req, res, next) => {
    try {
      res.set('Cache-Control', 'private, no-store').json(calculate(req.body));
    } catch (error) {
      if (error?.name === 'DomainError' && Number.isInteger(error.status)) {
        return res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
      }
      next(error);
    }
  });
}
export default router;
