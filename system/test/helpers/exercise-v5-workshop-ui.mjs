import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';

// Execute the shipped submit/click handlers against a small DOM and real in-process API.
// This does not verify browser layout.
const source = await readFile(new URL('../../apps/web/assets/v5-workflows.mjs', import.meta.url), 'utf8');
function section(start, end) {
  const a=source.indexOf(start), b=source.indexOf(end,a+start.length);
  assert.ok(a>=0 && b>a, 'Missing UI handler '+start);
  return source.slice(a,b);
}
const changes=section("    const changeForm = bodyEl.querySelector('#v5-co-form')", "    bodyEl.querySelector('#v5-reassign-form')");
const defects=section("    const defectForm = bodyEl.querySelector('#v5-defect-form')", "\n  }\n\n  function renderArchiveTab()");

export async function exerciseV5WorkshopUi({ orders, submitOp, uploadLinkedFile }) {
  const notifications=[], elements=new Map(), buttons={};
  class Element {
    constructor(){this.events={};this.value='';this.files=[];}
    addEventListener(name,fn){this.events[name]=fn;}
    async trigger(name){await this.events[name]({preventDefault(){},currentTarget:this});}
  }
  const field=(values={})=>Object.assign(new Element(),values);
  const form=(fields)=>Object.assign(new Element(),Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,field({value:v})])));
  const bodyEl={
    querySelector(selector){if(!elements.has(selector))elements.set(selector,field());return elements.get(selector);},
    querySelectorAll(selector){return buttons[selector]?[buttons[selector]]:[];}
  };
  const co=form({workshopOrderId:'',title:'',description:'',quantityDelta:'0',quoteItemId:'',priceDeltaEgp:'0',costDeltaEgp:'0'});
  const defect=form({workshopOrderId:'',caseKind:'post_delivery_complaint',quoteItemId:'',affectedQuantity:'1',reason:'',defectPhotos:''});
  elements.set('#v5-co-form',co);elements.set('#v5-defect-form',defect);
  buttons['[data-co-customer]']=field({dataset:{coCustomer:''}});
  buttons['[data-co-price]']=field({dataset:{coPrice:''}});
  buttons['[data-co-dec]']=field({dataset:{coDec:''}});
  buttons['[data-dec-def]']=field({dataset:{decDef:''}});
  const context={bodyEl,orders,isAdmin:true,submitOp,uploadLinkedFile,makeUuid:randomUUID,
    notify:m=>notifications.push(m),loadOverview:async()=>{},renderChangesTab(){},renderDefectsTab(){},
    egpToPiasters:v=>Math.round(Number(v||0)*100),fmtEgp:v=>String(v),
    decLabel:{repair:'إصلاح',replacement:'استبدال',refund:'رد',carrier_claim:'مطالبة'},
    esc:v=>String(v)};
  runInNewContext(changes+'\n',context);
  runInNewContext(defects+'\n',context);
  const fill=async(f,values)=>{for(const [k,v] of Object.entries(values)) f[k].value=String(v); await f.trigger('submit');};
  return {notifications,change:values=>fill(co,values),
    async price(id,price,cost){
      buttons['[data-co-price]'].dataset.coPrice=id;
      bodyEl.querySelector('[data-co-price-value="'+id+'"]').value=price;
      bodyEl.querySelector('[data-co-cost-value="'+id+'"]').value=cost;
      await buttons['[data-co-price]'].trigger('click');
    },
    async customer(id,decision){buttons['[data-co-customer]'].dataset.coCustomer=id+':'+decision;await buttons['[data-co-customer]'].trigger('click');},
    async approve(id,decision){buttons['[data-co-dec]'].dataset.coDec=id+':'+decision;await buttons['[data-co-dec]'].trigger('click');},
    defect:async(values,files=[])=>{defect.defectPhotos.files=files;await fill(defect,values);},
    async decide(id,decision,cost='0',refund='0'){
      buttons['[data-dec-def]'].dataset.decDef=id;
      bodyEl.querySelector('[data-def-kind="'+id+'"]').value=decision;
      bodyEl.querySelector('[data-def-cost="'+id+'"]').value=cost;
      bodyEl.querySelector('[data-def-refund="'+id+'"]').value=refund;
      await buttons['[data-dec-def]'].trigger('click');
    }};
}
