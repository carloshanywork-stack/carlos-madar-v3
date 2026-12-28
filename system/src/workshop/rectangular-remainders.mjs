// Partition usable stock into disjoint rectangles after subtracting occupied cuts.
// Occupied rectangles include the kerf and gap reserved by the caller.
export function partitionRectangularRemainders(widthMm, lengthMm, marginMm, occupied) {
  let regions = [{ x:marginMm, y:marginMm, width:widthMm-2*marginMm, length:lengthMm-2*marginMm }];
  for (const part of occupied) {
    const next = [];
    for (const r of regions) {
      const left=Math.max(r.x,part.x), top=Math.max(r.y,part.y);
      const right=Math.min(r.x+r.width,part.x+part.width), bottom=Math.min(r.y+r.length,part.y+part.length);
      if (left>=right || top>=bottom) { next.push(r); continue; }
      if (top>r.y) next.push({x:r.x,y:r.y,width:r.width,length:top-r.y});
      if (bottom<r.y+r.length) next.push({x:r.x,y:bottom,width:r.width,length:r.y+r.length-bottom});
      if (left>r.x) next.push({x:r.x,y:top,width:left-r.x,length:bottom-top});
      if (right<r.x+r.width) next.push({x:right,y:top,width:r.x+r.width-right,length:bottom-top});
    }
    regions=next;
  }
  return regions.filter(r=>r.width>0 && r.length>0).map(r=>Object.freeze({
    xMm:r.x,yMm:r.y,widthMm:r.width,lengthMm:r.length,areaMm2:r.width*r.length
  }));
}
