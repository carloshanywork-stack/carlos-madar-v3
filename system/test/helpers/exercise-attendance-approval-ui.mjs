import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';

export async function exerciseAttendanceApprovalUi(submitOp,record,values) {
  const source=await readFile(new URL('../../apps/web/assets/v5-workflows.mjs',import.meta.url),'utf8');
  const start=source.indexOf('const approvalForm=bodyEl.querySelector('),end=source.indexOf("bodyEl.querySelector('#v5-att-xlsx')",start);
  assert.ok(start>=0 && end>start);
  class Element {
    constructor(){this.events={};this.elements=Object.fromEntries(['attendanceId','decision','absence','late','overtime','permissionMinutes','reason'].map(k=>[k,{value:'0'}]));}
    addEventListener(name,fn){this.events[name]=fn;}
    reset(){}
    async trigger(name){assert.equal(typeof this.events[name],'function'); await this.events[name]({preventDefault(){},currentTarget:this});}
  }
  const form=new Element(),button=new Element(); button.dataset={attApprove:record.id};
  const bodyEl={querySelector:()=>form,querySelectorAll:()=>[button]};
  const notices=[];
  const ctx={bodyEl,records:[record],submitOp,makeUuid:randomUUID,notify(message){notices.push(message);},loadOverview:async()=>{},renderAttendanceTab(){},
    egpToPiasters:v=>Math.round(Number(v)*100)};
  runInNewContext(source.slice(start,end),ctx);
  await button.trigger('click');
  for (const [key,value] of Object.entries(values)) form.elements[key].value=String(value);
  await form.trigger('submit');
  assert.ok(!notices.some(n=>String(n).startsWith('خطأ')),'Attendance UI failed: '+JSON.stringify(notices));
}
