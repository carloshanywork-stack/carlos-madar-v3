import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Exercise the production dialog's event handlers without starting a browser or server.
const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
const start=source.indexOf('function openSimpleActionDialog(');
const end=source.indexOf('\n\n\nasync function renderQuotationsConsole',start);
assert.ok(start>=0 && end>start);
const dialogSource=source.slice(start,end);

class Element {
  constructor(tag) { this.tag=tag; this.events=new Map(); this.children=[]; this.hidden=false; this.disabled=false; }
  append(child) { this.children.push(child); }
  remove() { this.removed=true; }
  addEventListener(name,fn) { this.events.set(name,fn); }
  querySelector(selector) {
    if (!this.nodes) this.nodes=new Map();
    if (!this.nodes.has(selector)) this.nodes.set(selector,new Element(selector));
    return this.nodes.get(selector);
  }
}

function mount(onSubmit) {
  const body=new Element('body');
  const document={body,querySelectorAll:()=>[],createElement:tag=>new Element(tag)};
  class FormData {
    constructor(form) { this.form=form; }
    entries() { return Object.entries(this.form.values ?? {}); }
  }
  const context={document,FormData,escapeHtmlSafe:v=>String(v).replaceAll('<','&lt;')};
  runInNewContext(dialogSource+';openSimpleActionDialog({title:"Quality",fields:[{name:"decision",label:"Decision",type:"select",options:[{value:"approved",label:"Approve"}]}],onSubmit})',
    {...context,onSubmit});
  const backdrop=body.children[0], form=backdrop.children[0].children[0];
  return {backdrop,form,submit:()=>form.events.get('submit')({preventDefault(){}})};
}

test('dialog submits values once while pending and closes only after success',async()=>{
  let calls=0, finish;
  const gate=new Promise(resolve=>{finish=resolve;});
  const ui=mount(async values=>{calls++; assert.equal(values.decision,'approved'); await gate;});
  ui.form.values={decision:'approved'};
  const pending=ui.submit();
  await ui.submit();
  assert.equal(calls,1);
  assert.equal(ui.backdrop.removed,undefined);
  finish(); await pending;
  assert.equal(ui.backdrop.removed,true);
});

test('dialog retains input on failure, permits retry and supports cancel',async()=>{
  const ui=mount(async()=>{throw new Error('Review required');});
  ui.form.values={decision:'approved'};
  await ui.submit();
  assert.equal(ui.form.querySelector('[data-role="err"]').textContent,'Review required');
  assert.equal(ui.form.querySelector('button[type="submit"]').disabled,false);
  assert.equal(ui.form.values.decision,'approved');
  ui.form.querySelector('[data-role="cancel"]').events.get('click')();
  assert.equal(ui.backdrop.removed,true);
});
