import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import { createPreviewContracts } from '../../apps/web/assets/preview-contracts.mjs';
import { calculateExactSheetGrid, calculateWorkshopPriceV2, compareCuttingPlansV2 } from '../../src/workshop/owner-policy-v2.mjs';
import { calculateSheetQuote } from '../../src/workshop/sheet-quote-pricing.mjs';
import { calculateUnifiedQuote } from '../../src/workshop/unified-pricing-engine.mjs';
import { ACCOUNT_MAPPING_POLICY } from '../../src/finance/account-mapping-policy.mjs';
import { computeWorkshopTargetKpi, cairoBusinessMonth } from '../../src/dashboard/workshop-target-kpi.mjs';

// Runs the shipped preview router with a local storage substitute and no transport.
export function previewBrowser(initial) {
  const storage=new Map();
  if(initial) storage.set('madar-v3-preview-state-v1',JSON.stringify(initial));
  const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
  const location={href:'https://preview.invalid/',origin:'https://preview.invalid'};
  const window={fetch:()=>{throw Error('Native transport forbidden');}};
  const document={readyState:'loading',addEventListener(){},documentElement:{}};
  const source=readFileSync(new URL('../../apps/web/assets/preview-shim.mjs',import.meta.url),'utf8').replace(/^import[\s\S]*?;\r?\n/gm,'');
  runInNewContext(source,{window,document,localStorage,location,URL,Response,structuredClone,crypto:{randomUUID},
    MutationObserver:class {observe(){}},queueMicrotask,createPreviewContracts,calculateExactSheetGrid,
    calculateWorkshopPriceV2,compareCuttingPlansV2,calculateSheetQuote,calculateUnifiedQuote,ACCOUNT_MAPPING_POLICY,
    computeWorkshopTargetKpi,cairoBusinessMonth,console});
  const request=async(path,options={})=>{
    const r=await window.fetch(path,options);const body=await r.json();
    if(!r.ok) throw Error(body.error?.message||body.message||'Preview request rejected');
    return body;
  };
  const send=async(command,entityType,entityId,payload={},baseVersion=null,operationId=randomUUID())=>{
    const result=await request('/api/v3/sync/push',{method:'POST',body:JSON.stringify({operations:[{command,
      envelope:{operationId,entityType,entityId,schemaVersion:1,baseVersion,occurredAt:'2026-12-01T10:00:00Z'},payload}]})});
    return result.results[0].response;
  };
  const submit=async(command,type,id,payload,version)=>{
    const r=await send(command,type,id,payload,version??null);
    if(r.status!=='applied') throw Error(r.message||r.errorCode);
    return r;
  };
  return {window,request,send,submit,storage,state:()=>JSON.parse(storage.get('madar-v3-preview-state-v1')),
    role:r=>storage.set('madar-v3-preview-role',r)};
}
