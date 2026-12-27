import { DomainError } from '../core/api-errors.mjs';
import { calculateExactSheetGrid } from './owner-policy-v2.mjs';

// Fixed orientation, deterministic shelf packing for manually specified rectangles.
// Repeated homogeneous sheets are compressed, so quantity does not drive memory use.
export function planMixedSheets(lines) {
  const first=lines[0].m, w=first.sheetWidthMm, l=first.sheetLengthMm;
  const margin=first.marginMm ?? 0, kerf=first.kerfMm ?? 0;
  calculateExactSheetGrid({sheetWidthMm:w,sheetLengthMm:l,partWidthMm:first.partWidthMm,partLengthMm:first.partLengthMm,
    quantity:1,marginMm:margin,kerfMm:kerf});
  const right=w-margin, bottom=l-margin, sheets=[];
  const sheetArea=BigInt(w)*BigInt(l);
  let state=null;
  const fresh=()=>({ x:margin,y:margin,height:0,parts:new Map(),runs:[] });
  const emit=(parts,repeat=1,runs=[])=>{
    const items=[...parts].map(([index,count])=>({ index,count,area:BigInt(count)*BigInt(lines[index].m.partWidthMm)*BigInt(lines[index].m.partLengthMm) }));
    const used=items.reduce((sum,p)=>sum+p.area,0n);
    sheets.push({repeat,items,runs,usedArea:used,sheetArea,fullCharge:used*100n>=sheetArea*85n});
  };
  for (const [index,line] of lines.entries()) {
    const m=line.m, pw=m.partWidthMm, pl=m.partLengthMm;
    const grid=calculateExactSheetGrid({sheetWidthMm:w,sheetLengthMm:l,partWidthMm:pw,partLengthMm:pl,
      quantity:1,marginMm:margin,kerfMm:kerf});
    const capacity=grid.piecesPerSheet;
    if (!Number.isSafeInteger(capacity)) throw new DomainError('CUT_PLAN_DIMENSIONS_INVALID',400,'أبعاد اللوح خارج نطاق الحساب الدقيق.');
    let remaining=line.count;
    while (remaining>0) {
      if (!state) {
        if (remaining>capacity) {
          const repeat=Math.floor((remaining-1)/capacity);
          emit(new Map([[index,capacity]]),repeat,[{index,x:margin,y:margin,columns:grid.columns,rows:grid.rows,width:pw,length:pl}]); remaining-=repeat*capacity;
          continue;
        }
        state=fresh();
      }
      const start=state.height ? state.x+kerf : margin;
      const fit=Math.floor((right-start+kerf)/(pw+kerf));
      if (fit>0 && state.y+Math.max(state.height,pl)<=bottom) {
        let count=Math.min(fit,remaining), rows=1;
        if (!state.height) {
          const rowsFit=Math.floor((bottom-state.y+kerf)/(pl+kerf));
          if (count===fit) rows=Math.min(rowsFit,Math.floor(remaining/fit));
          count*=rows;
        }
        state.runs.push({index,x:start,y:state.y,columns:Math.min(fit,count),rows,width:pw,length:pl});
        state.parts.set(index,(state.parts.get(index) ?? 0)+count);
        state.y+=(rows-1)*(pl+kerf); state.x=start+(Math.min(fit,count))*(pw+kerf)-kerf;
        state.height=Math.max(state.height,pl); remaining-=count;
      } else if (state.height) {
        state.y+=state.height+kerf; state.x=margin; state.height=0;
      } else {
        emit(state.parts,1,state.runs); state=null;
      }
    }
  }
  if (state?.parts.size) emit(state.parts,1,state.runs);
  return sheets;
}
