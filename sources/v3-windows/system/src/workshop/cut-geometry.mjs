import { DomainError } from '../core/api-errors.mjs';

// Integer millimetres only. Boundary contact is rejected except for the source outer outline.
const fail=()=>{throw new DomainError('CUT_OUTLINE_INVALID',409,'راجع حدود الرسم والفتحات والفقد؛ فيه تداخل أو بيانات ناقصة.');};
const num=v=>{if(!/^(0|[1-9]\d{0,6})(?:\.0{1,6})?$/.test(String(v))) fail();const n=Number(v);if(n>1000000)fail();return n;};
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const on=(a,b,p)=>cross(a,b,p)===0&&p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);
const proper=(a,b,c,d)=>cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0;
const touches=(a,b,c,d)=>proper(a,b,c,d)||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
const edges=r=>r.map((p,i)=>[p,r[(i+1)%r.length]]);
function inside(p,r) {
  let winding=0;for(const [a,b] of edges(r)) {if(on(a,b,p))return 0;
    if(a[1]<=p[1]&&b[1]>p[1]&&cross(a,b,p)>0)winding++;
    if(a[1]>p[1]&&b[1]<=p[1]&&cross(a,b,p)<0)winding--;}
  return winding?1:-1;
}
function ring(raw) {
  if(!Array.isArray(raw)||raw.length<3||raw.length>100)fail();
  const r=raw.map(p=>{if(!Array.isArray(p)||p.length!==2)fail();return p.map(num);});
  let twice=0;const e=edges(r);
  for(let i=0;i<e.length;i++) {const [a,b]=e[i];if(a[0]===b[0]&&a[1]===b[1])fail();twice+=a[0]*b[1]-b[0]*a[1];
    for(let j=i+1;j<e.length;j++) if(j!==i+1&&!(i===0&&j===e.length-1)&&touches(a,b,...e[j]))fail();}
  if(!twice)fail();return {points:r,area2:Math.abs(twice)};
}
const ringsTouch=(a,b)=>edges(a).some(e=>edges(b).some(f=>touches(...e,...f)));
const strictWithin=(a,b)=>a.every(p=>inside(p,b)===1)&&!ringsTouch(a,b);
const overlap=(a,b)=>ringsTouch(a,b)||inside(a[0],b)>=0||inside(b[0],a)>=0;
const same=(a,b)=>a.length===b.length&&a.every(p=>b.some(q=>p[0]===q[0]&&p[1]===q[1]))&&
  edges(a).every(([p,q])=>edges(b).some(([x,y])=>(p[0]===x[0]&&p[1]===x[1]&&q[0]===y[0]&&q[1]===y[1])||
    (p[0]===y[0]&&p[1]===y[1]&&q[0]===x[0]&&q[1]===x[1])));
const regionHitsRing=(region,r)=>overlap(region.outlineMm,r)&&!region.holesMm.some(h=>same(r,h)||strictWithin(r,h));
export function cutRegion(outlineMm,holesMm=[],width,height) {
  const outer=ring(outlineMm), holes=(Array.isArray(holesMm)&&holesMm.length<=100?holesMm:fail()).map(ring);
  if(outer.points.some(([x,y])=>x>width||y>height))fail();
  for(let i=0;i<holes.length;i++) if(!strictWithin(holes[i].points,outer.points)||holes.slice(0,i).some(h=>overlap(h.points,holes[i].points)))fail();
  const area2=outer.area2-holes.reduce((n,h)=>n+h.area2,0);if(area2<=0)fail();
  return {outlineMm:outer.points,holesMm:holes.map(h=>h.points),area2};
}
export function rectangleRing({x,y,width,length}) {
  x=num(x);y=num(y);width=num(width);length=num(length);if(!width||!length)fail();
  return [[x,y],[x+width,y],[x+width,y+length],[x,y+length]];
}
export function regionContainsRing(region,r,{allowOuterBoundary=false}={}) {
  const outer=region.outlineMm;
  if(!allowOuterBoundary) {if(!strictWithin(r,outer))return false;}
  else {
    if(r.some(p=>inside(p,outer)<0))return false;
    for(const [a,b] of edges(r)) {
      if(edges(outer).some(([c,d])=>proper(a,b,c,d)))return false;
      const cuts=[a,b,...outer.filter(p=>on(a,b,p))].sort((p,q)=>Math.abs(p[0]-a[0])+Math.abs(p[1]-a[1])-Math.abs(q[0]-a[0])-Math.abs(q[1]-a[1]));
      for(let i=1;i<cuts.length;i++) if(inside([(cuts[i-1][0]+cuts[i][0])/2,(cuts[i-1][1]+cuts[i][1])/2],outer)<0)return false;
    }
  }
  return !region.holesMm.some(h=>overlap(r,h));
}
export function validateResiduals(source,parts,raw,width,height) {
  if(!Array.isArray(raw)||raw.length>100)fail();
  const used=parts.map(rectangleRing);if(used.some(r=>!regionContainsRing(source,r,{allowOuterBoundary:true})))fail();
  for(let i=0;i<used.length;i++) if(used.slice(0,i).some(r=>overlap(r,used[i])))fail();
  const result=[];
  for(const item of raw) {
    const r=cutRegion(item.outlineMm,item.holesMm??[],width,height);
    const outerOnly={...source,holesMm:[]};
    if(!regionContainsRing(outerOnly,r.outlineMm,{allowOuterBoundary:true}) || source.holesMm.some(h=>
      overlap(h,r.outlineMm)&&!r.holesMm.some(x=>same(h,x)||strictWithin(h,x))) || used.some(p=>regionHitsRing(r,p)) ||
      result.some(p=>regionHitsRing(p,r.outlineMm)&&regionHitsRing(r,p.outlineMm)))fail();
    result.push(r);
  }
  const usedArea2=parts.reduce((n,p)=>n+2*num(p.width)*num(p.length),0),remainingArea2=result.reduce((n,r)=>n+r.area2,0);
  if(usedArea2+remainingArea2>source.area2)fail();
  return {regions:result,usedArea2,remainingArea2,lossArea2:source.area2-usedArea2-remainingArea2};
}
