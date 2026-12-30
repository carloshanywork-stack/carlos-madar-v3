import { calculateUnifiedQuote } from './src/workshop/unified-pricing-engine.mjs';
import { HttpError } from '../../modules/http.js';

const reject=message=>{throw new HttpError(400,message);};
const integer=(value,label,min=0)=>{
  if (!Number.isSafeInteger(value) || value<min) reject('Invalid '+label+'.');
  return value;
};
const money=value=>{
  const n=Number(value);
  if (!Number.isSafeInteger(n) || n<0) reject('Quote exceeds supported currency range.');
  return n;
};

// Resolve catalog prices at the server and freeze them in the quote snapshot.
export function calculateCatalogQuote(input,db,actorRole) {
  if (input?.shareCompatibleSheets===true) reject('Shared-sheet production allocation requires an approved cut plan.');
  if (!input || !Array.isArray(input.products) || !input.products.length || input.products.length>100)
    reject('One to 100 products are required.');
  const material=db.prepare('SELECT * FROM materials WHERE id=? AND active=1 AND deleted_at IS NULL');
  const products=input.products.map((p,index)=>{
    if (!p || typeof p.description!=='string' || !p.description.trim() || p.description.length>300 ||
        !Array.isArray(p.materials) || !p.materials.length || p.materials.length>100) reject('Invalid product.');
    const mats=p.materials.map(m=>{
      const row=material.get(integer(m.materialId,'materialId',1));
      if (!row) throw new HttpError(404,'Material not found.');
      if (m.customerOwned===true || row.is_customer_owned) reject('Customer-owned material requires a verified ownership plan.');
      const ref=integer(row.replacement_cost_cents,'reference cost',1);
      const actual=integer(row.unit_cost_cents,'actual cost',1);
      const grid=m.partWidthMm!==undefined || m.partLengthMm!==undefined;
      if (grid) {
        const width=integer(row.width_mm,'catalog sheet width',1);
        const length=integer(row.height_mm,'catalog sheet length',1);
        return {materialId:row.id,referenceUnitPricePiasters:ref,actualUnitCostPiasters:actual,
          sheetWidthMm:width,sheetLengthMm:length,partWidthMm:integer(m.partWidthMm,'part width',1),
          partLengthMm:integer(m.partLengthMm,'part length',1),partsPerProduct:integer(m.partsPerProduct??1,'parts',1),
          marginMm:integer(m.marginMm??0,'margin'),kerfMm:integer(m.kerfMm??0,'kerf')};
      }
      const units=integer(m.units??p.quantity??1,'material units',1);
      return {materialId:row.id,referenceUnitPricePiasters:money(ref*units),actualUnitCostPiasters:money(actual*units)};
    });
    if (actorRole!=='admin' && (p.manualSaleOverridePiasters!==undefined || p.lineExceptions || p.discount))
      throw new HttpError(403,'Administrator required for price overrides.');
    const allowed=['suppliesPiasters','packagingPiasters','packagingPlan','serviceCostPiasters',
      'externalActualCostPiasters','externalChargePiasters','overheadPiasters','lineExceptions','discount',
      'manualSaleOverridePiasters','manualOverrideReason'];
    return {id:'product-'+(index+1),description:p.description.trim(),quantity:integer(p.quantity??1,'quantity',1),
      materials:mats,...Object.fromEntries(allowed.filter(k=>p[k]!==undefined).map(k=>[k,p[k]]))};
  });
  if (actorRole!=='admin' && input.quoteDiscount) throw new HttpError(403,'Administrator required for discounts.');
  const taxBps=integer(input.salesTaxRateBps??0,'tax rate');
  if (taxBps>10000) reject('Invalid tax rate.');
  const shipping=integer(input.shippingCollectedPiasters??0,'shipping');
  const result=calculateUnifiedQuote({products,defaultMultiplier:input.defaultMultiplier??'3',
    quoteDiscount:input.quoteDiscount,shippingCollectedPiasters:shipping,
    shippingActualCostPiasters:integer(input.shippingActualCostPiasters??0,'shipping cost'),
    shippingTaxable:true,taxRatePercent:(taxBps/100).toString(),shareCompatibleSheets:input.shareCompatibleSheets===true});
  const quantities=new Map();
  products.forEach((p,pi)=>p.materials.forEach((m,mi)=>{
    const grid=result.products[pi].grids.find(g=>g.materialIndex===mi);
    const quantity=grid?grid.grid.pulledSheets:integer(input.products[pi].materials[mi].units??p.quantity,'units',1);
    quantities.set(m.materialId,(quantities.get(m.materialId)??0)+quantity);
  }));
  const requirements=[...quantities].map(([materialId,quantity])=>({materialId,quantity}));
  return {result,requirements,inputs:{products},net:money(result.netSaleBeforeTaxPiasters),
    cost:money(result.estimatedCostPiasters),taxBps};
}
