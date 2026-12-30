import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Exercise the shipped event bindings with an isolated DOM and API recorder.
const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
function mount() {
  const handlers={}, requests=[], storage=new Map(), calls=[];
  const body={hidden:true};
  const toggle={textContent:'',attributes:{},setAttribute(key,value){this.attributes[key]=value;}};
  const controls={'#cc-workshop-toggle':toggle,'#cc-workshop-body':body,
    '#cc-layout-select':{},'#cc-layout-customize':{}};
  for (const [selector,element] of Object.entries(controls)) {
    element.addEventListener=(event,fn)=>{handlers[selector+':'+event]=fn;};
  }
  const start=source.indexOf("document.querySelector('#cc-workshop-toggle')?.addEventListener");
  const end=source.indexOf("    content.querySelectorAll('[data-cc-go]')",start);
  const helpersStart=source.indexOf('const CC_WORKSHOP_OPEN_KEY');
  const helpersEnd=source.indexOf('function ccFmtTime',helpersStart);
  assert.ok(helpersStart>=0 && helpersEnd>helpersStart && start>=0 && end>start);
  const context={document:{querySelector:selector=>controls[selector]},
    sessionStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
    apiRequest:async (path,options)=>requests.push({path,options}),deviceScope:'desktop',
    renderOverviewConsole:async()=>calls.push('render'),openLayoutCustomizerDialog:options=>calls.push(options),
    activeLayout:null,layouts:[],data:{defaultLayout:{}}};
  runInNewContext(source.slice(helpersStart,helpersEnd)+source.slice(start,end),context);
  return {handlers,requests,storage,calls,body,toggle,context};
}

test('command center workshop toggle updates visibility, accessibility and remembered state',()=>{
  const ui=mount(), click=ui.handlers['#cc-workshop-toggle:click'];
  click({currentTarget:ui.toggle});
  assert.equal(ui.body.hidden,false);
  assert.equal(ui.toggle.attributes['aria-expanded'],'true');
  assert.equal(ui.context.readCcWorkshopOpen(),true);
  click({currentTarget:ui.toggle});
  assert.equal(ui.body.hidden,true);
  assert.equal(ui.toggle.attributes['aria-expanded'],'false');
  assert.equal(ui.context.readCcWorkshopOpen(),false);
});

test('command center layout selection activates or resets and refreshes',async()=>{
  const ui=mount(), change=ui.handlers['#cc-layout-select:change'];
  await change({target:{value:'layout-1'}});
  await change({target:{value:''}});
  assert.deepEqual(ui.requests.map(r=>r.path),[
    '/api/v3/dashboard/layouts/layout-1/activate','/api/v3/dashboard/layouts/reset']);
  assert.equal(JSON.parse(ui.requests[0].options.body).deviceScope,'desktop');
  assert.deepEqual(ui.calls,['render','render']);
});

test('command center customization opens with the active device scope and refresh callback',async()=>{
  const ui=mount();
  ui.handlers['#cc-layout-customize:click']();
  assert.equal(ui.calls[0].deviceScope,'desktop');
  await ui.calls[0].onSaved();
  assert.equal(ui.calls[1],'render');
});
