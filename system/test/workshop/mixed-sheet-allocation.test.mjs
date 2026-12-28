import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateUnifiedQuote } from '../../src/workshop/unified-pricing-engine.mjs';

const material={materialId:'synthetic-sheet',sheetWidthMm:100,sheetLengthMm:100,partWidthMm:45,partLengthMm:40,
  referenceUnitPricePiasters:'100001',actualUnitCostPiasters:'80001',kerfMm:2};

test('mixed fixed-orientation rectangles share sheets with exact allocations and nonoverlapping runs',()=>{
  const result=calculateUnifiedQuote({shareCompatibleSheets:true,products:[
    {description:'A',quantity:2,materials:[material]},
    {description:'B',quantity:2,materials:[{...material,partWidthMm:40,partLengthMm:30}]}
  ]});
  const grid=result.products[0].grids[0].grid;
  assert.ok(grid.mixedPlan.length);
  assert.equal(grid.rotationAllowed,false);
  const pieces=[];
  for (const r of grid.mixedPlan[0].placements) for(let y=0;y<r.rows;y++) for(let x=0;x<r.columns;x++) {
    pieces.push({x:r.xMm+x*(r.widthMm+2),y:r.yMm+y*(r.lengthMm+2),w:r.widthMm,h:r.lengthMm});
  }
  for (const [i,a] of pieces.entries()) {
    assert.ok(a.x>=0 && a.y>=0 && a.x+a.w<=100 && a.y+a.h<=100);
    for (const b of pieces.slice(i+1)) assert.ok(a.x+a.w+2<=b.x || b.x+b.w+2<=a.x || a.y+a.h+2<=b.y || b.y+b.h+2<=a.y);
  }
  assert.equal(pieces.length,4);
  const plan=grid.mixedPlan[0];
  const overlap=(a,b)=>a.x<b.x+b.w && a.x+a.w>b.x && a.y<b.y+b.h && a.y+a.h>b.y;
  const remainders=plan.remainderCandidates.map(r=>({x:r.xMm,y:r.yMm,w:r.widthMm,h:r.lengthMm}));
  assert.ok(remainders.length>0);
  for (const [i,r] of remainders.entries()) {
    assert.ok(pieces.every(p=>!overlap(r,p)));
    assert.ok(remainders.slice(i+1).every(p=>!overlap(r,p)));
    assert.ok(r.x>=0 && r.y>=0 && r.x+r.w<=100 && r.y+r.h<=100);
  }
  assert.equal(result.products.reduce((s,p)=>s+BigInt(p.materialRefPiasters),0n),60001n);
  assert.equal(result.products.reduce((s,p)=>s+BigInt(p.materialActualPiasters),0n),48001n);
});

test('mixed sheets apply the 85 percent threshold per source and reject rotation-only fits',()=>{
  const products=[{quantity:1,materials:[{...material,kerfMm:0,partWidthMm:84,partLengthMm:100}]},
    {quantity:1,materials:[{...material,kerfMm:0,partWidthMm:1,partLengthMm:100}]}];
  const r=calculateUnifiedQuote({products,shareCompatibleSheets:true});
  assert.equal(r.products[0].grids[0].grid.mixedPlan[0].chargedFull,true);
  assert.deepEqual(r.products[0].grids[0].grid.mixedPlan[0].remainderCandidates,[]);
  assert.equal(r.products.reduce((s,p)=>s+BigInt(p.materialRefPiasters),0n),100001n);
  assert.throws(()=>calculateUnifiedQuote({shareCompatibleSheets:true,products:[products[0],
    {quantity:1,materials:[{...material,partWidthMm:101,partLengthMm:20}]}]}));
});

test('external cost, customer charge and reasoned override remain distinct',()=>{
  const product={quantity:1,serviceCostPiasters:10000,externalActualCostPiasters:2000,
    externalChargePiasters:3500,manualSaleOverridePiasters:30000,manualOverrideReason:'Customer agreement'};
  const result=calculateUnifiedQuote({products:[product],disableRounding:true}).products[0];
  assert.equal(result.externalActualCostPiasters,'2000');
  assert.equal(result.externalChargePiasters,'3500');
  assert.equal(result.proposedSalePiasters,'33500');
  assert.equal(result.grossSalePiasters,'30000');
  assert.equal(result.actualCostPiasters,'12000');
  assert.equal(result.manualOverrideReason,'Customer agreement');
  assert.throws(()=>calculateUnifiedQuote({products:[{...product,manualOverrideReason:''}]}),
    error=>error.code==='PRICE_OVERRIDE_REASON_REQUIRED');
});

test('automatic packaging groups units within parcel limits and recalculates roll cost',()=>{
  const packagingPlan={unit:{lengthMm:200,widthMm:100,heightMm:20},maxParcel:{lengthMm:300,widthMm:150,heightMm:60},
    rolls:[{kind:'bubble',rollPricePiasters:'10000',usableLengthMm:10000,usableWidthMm:300,
      overlapMm:0,layers:1,seamAllowanceMm:0,endCoverageMm:0}]};
  const product={quantity:7,serviceCostPiasters:10000,packagingPlan};
  const result=calculateUnifiedQuote({products:[product],disableRounding:true}).products[0];
  assert.equal(result.packagingEstimate.unitsPerFullParcel,3);
  assert.equal(result.packagingEstimate.parcelCount,3);
  assert.deepEqual(result.packagingEstimate.parcels.map(p=>[p.heightMm,p.quantity]),[[60,2],[20,1]]);
  assert.equal(result.packagingPiasters,'880');
  assert.throws(()=>calculateUnifiedQuote({products:[{...product,packagingPiasters:10}]}),e=>e.code==='PACKAGING_INPUT_CONFLICT');
  assert.throws(()=>calculateUnifiedQuote({products:[{...product,packagingPlan:{...packagingPlan,
    maxParcel:{lengthMm:100,widthMm:150,heightMm:60}}}]}));
});
