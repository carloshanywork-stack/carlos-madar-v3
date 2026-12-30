import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
test('saved plan review submits measured pieces before prefilling settlement',async()=>{
  const start=source.indexOf('function openWorkshopCutPlanReview('),end=source.indexOf('function openSimpleActionDialog(',start);
  assert.ok(start>=0&&end>start);
  const values={sheet:{value:'0'},width:{value:'100'},length:{value:'100'},pieces:{checked:true},warehouse:{value:'warehouse'},reason:{value:'Measured'}};
  const preview={},button={disabled:false},err={},measure={querySelector:s=>({value:({xMm:'0',yMm:'0',widthMm:'30',lengthMm:'40'})[s.match(/"(.*?)"/)[1]]})};
  const controls={querySelector:s=>s==='[type=submit]'?button:null,querySelectorAll:s=>s==='[data-measure]'?[measure]:[]};
  const form={elements:{namedItem:n=>values[n]},querySelector:s=>({'[data-preview]':preview,'[data-controls]':controls,'[data-error]':err,'[data-close]':{}})[s]};
  const card={querySelector:()=>form},backdrop={append(){},remove(){}};
  const document={createElement:()=>backdrop,body:{append(){}}};
  // The first created element is the backdrop and the second is the card.
  let created=0;document.createElement=()=>created++%2===0?backdrop:card;
  const saved={id:'plan',revision:2,confirmed:[],settled:[],plan:{sheets:[{sheetIndex:0,widthMm:100,lengthMm:100,
    source:{purchaseId:'purchase',sheetIndex:1},placements:[{componentId:'component',copyIndex:0,xMm:0,yMm:0,widthMm:30,lengthMm:40}],
    remainderCandidates:[{xMm:40,yMm:0,widthMm:20,lengthMm:40}]}]}};
  const order={saved_cut_plan:saved,production_items:[{description:'Product',components:[{id:'component'}]}]};
  let sent;
  const open=()=>runInNewContext(source.slice(start,end)+'\nopenWorkshopCutPlanReview(order,[],true,send);',{
    document,order,send:async(...args)=>{sent=args;},escapeHtmlSafe:String,Number,Array,Map,Object
  });
  open();assert.match(preview.innerHTML,/<svg/);await form.onsubmit({preventDefault(){}});
  assert.equal(sent[0],'workshop.cut-plan.confirm');assert.equal(sent[1].measurements[0].widthMm,30);
  saved.confirmed=[0];controls.querySelectorAll=s=>s==='[data-rem]:checked'?[{dataset:{rem:'0'}}]:[];
  open();await form.onsubmit({preventDefault(){}});
  assert.equal(sent[0],'workshop.sheet.settle');assert.equal(sent[1].planId,'plan');assert.equal(sent[1].sheetIndex,1);
  assert.equal(sent[1].parts[0].componentId,'component');assert.equal(sent[1].remainders[0].width,20);
});

test('offcut source editor and residual review submit the selected version and measured geometry',async()=>{
  const start=source.indexOf('function renderCutSourceOutline('),end=source.indexOf('function openSimpleActionDialog(',start);
  const data={id:'offcut',version:4,geometry:'irregular'};
  const fields={'[data-use-offcut]':{checked:true},'[data-component]':{value:'component'},'[data-manual-confirm]':{checked:true}};
  const manualValues={copyIndex:'1',xMm:'10',yMm:'20'};
  const row={dataset:data,querySelector:s=>fields[s]||{value:manualValues[s.match(/"(.*?)"/)[1]]}};
  const form={querySelector:s=>s==='[type=submit]'?{disabled:false}:s==='[data-error]'?{}:{},querySelectorAll:s=>s==='[data-offcut-row]'?[row]:[]};
  const backdrop={append(){},remove(){}},card={querySelector:()=>form};
  let index=0,sent;
  const document={createElement:()=>index++%2===0?backdrop:card,body:{append(){}}};
  class FormData {get(k){return ({reason:'Measured',kerfMm:'0',marginMm:'0',gapMm:'0'})[k];}}
  const order={sheet_sources:[],plan_offcut_sources:[{id:'offcut',version:4,materialId:'material',materialName:'A',widthMm:100,lengthMm:100,
    shape:{geometry:'irregular',outlineMm:[[0,0],[100,0],[100,100],[0,100]],holesMm:[]}}],
    production_items:[{description:'Product',components:[{id:'component',materialId:'material'}]}]};
  const context={document,order,FormData,escapeHtmlSafe:String,onSubmit:async p=>{sent=p;}};
  runInNewContext(source.slice(start,end)+'\nopenWorkshopCutPlanEditor(order,onSubmit);',context);
  assert.match(card.innerHTML,/<svg/);await form.onsubmit({preventDefault(){}});
  assert.equal(sent.sources[0].offcutId,'offcut');assert.equal(sent.sources[0].expectedVersion,4);
  assert.equal(sent.sources[0].manual.xMm,10);assert.equal(sent.sources[0].manual.confirmed,true);
  const values={sheet:{value:'0'},residuals:{value:'[{"outlineMm":[[0,0],[5,0],[5,5]]}]'},loss:{checked:true},reason:{value:'Measured'}};
  const preview={},controls={querySelector:()=>({disabled:false})};
  const reviewForm={elements:{namedItem:n=>values[n]},querySelector:s=>({'[data-preview]':preview,'[data-controls]':controls,'[data-error]':{},'[data-close]':{}})[s]};
  card.querySelector=()=>reviewForm;
  order.saved_cut_plan={id:'plan',revision:1,confirmed:[0],settled:[],plan:{sheets:[{sheetIndex:0,widthMm:100,lengthMm:100,
    source:{type:'offcut',offcutId:'offcut'},outlineMm:[[0,0],[100,0],[100,100]],placements:[{componentId:'component',xMm:10,yMm:20,widthMm:5,lengthMm:5}]}]}};
  index=0;context.send=async(...args)=>{sent=args;};
  runInNewContext(source.slice(start,end)+'\nopenWorkshopCutPlanReview(order,[],true,send);',context);
  assert.match(preview.innerHTML,/<path/);await reviewForm.onsubmit({preventDefault(){}});
  assert.equal(sent[0],'workshop.cut-plan.offcut.settle');assert.equal(sent[1].lossConfirmed,true);assert.equal(sent[1].remainders.length,1);
});
