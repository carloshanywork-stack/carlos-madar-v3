import assert from 'node:assert/strict';
import { calculateUnifiedQuote, applyCommercialRoundingUp } from '../server/integrations/v3/src/workshop/unified-pricing-engine.mjs';

const quote = calculateUnifiedQuote({products:[
  {id:'a',quantity:2,manualSaleOverridePiasters:'600000',manualOverrideReason:'Synthetic'},
  {id:'b',quantity:2,manualSaleOverridePiasters:'400000',manualOverrideReason:'Synthetic'}
],shippingCollectedPiasters:'30000',shippingActualCostPiasters:'20000',taxRatePercent:'14',disableRounding:true});
assert.equal(quote.grandTotalWithTaxPiasters,'1170000');
assert.equal(quote.workshopSalesKpiPiasters,'1000000');
assert.equal(BigInt(quote.grandTotalWithTaxPiasters)-300000n,870000n);
assert.equal(quote.shippingTaxable,false);
assert.equal(applyCommercialRoundingUp(100000n).roundedPiasters,100000n);
assert.throws(()=>calculateUnifiedQuote({products:[{materials:[{referenceUnitPricePiasters:0}]}]}));
console.log('PASS pure pricing: 11700 total, 3000 deposit arithmetic, 8700 remainder, 10000 workshop KPI');
console.log('PASS tax excludes shipping, exact rounding and missing material price rejected');
