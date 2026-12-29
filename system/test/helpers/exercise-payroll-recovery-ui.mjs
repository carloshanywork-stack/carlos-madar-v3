import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import { runInNewContext } from 'node:vm';

// Execute the shipped recovery click, dialog submission and sync code without sockets.
export async function exercisePayrollRecoveryUi(apiRequest, lineId, values, {kind='recovery',expectFailure=false,remaining=0}={}) {
  const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
  function section(start,end) {
    const a=source.indexOf(start), b=source.indexOf(end,a+start.length);
    assert.ok(a>=0 && b>a,'Missing UI section '+start); return source.slice(a,b);
  }
  class Element {
    constructor(){this.events={};this.children=[];this.parts=new Map();this.dataset={};}
    append(...children){this.children.push(...children);}
    remove(){this.removed=true;}
    addEventListener(name,fn){this.events[name]=fn;}
    querySelector(selector){if(!this.parts.has(selector)) this.parts.set(selector,new Element()); return this.parts.get(selector);}
    querySelectorAll(){return [];}
    getAttribute(name){return name==='data-line-'+kind?lineId:name==='data-line-name'?'Synthetic employee':name==='data-line-remaining'?String(remaining):null;}
    async trigger(name,fields={}){this.values=fields; assert.equal(typeof this.events[name],'function'); await this.events[name]({preventDefault(){},target:this});}
  }
  class FormData { constructor(form){this.values=form.values;} entries(){return Object.entries(this.values).values();} }
  const body=new Element(), button=new Element();
  const document={body,createElement:()=>new Element(),querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},removeEventListener(){}};
  const context={document,FormData,crypto:webcrypto,apiRequest,payrollRecoveryAttempts:new Map(),
    showToast(){},renderPayrollConsole:async()=>{},window:{setTimeout(){}},escapeHtmlSafe:String};
  runInNewContext(section('async function submitV3SyncOperation(','function openSimpleActionDialog(')+
    section('function openSimpleActionDialog(','async function renderQuotationsConsole(')+
    (kind==='recovery'?section("box.querySelectorAll('[data-line-recovery]')","box.querySelectorAll('[data-line-pay]')"):
      kind==='pay'?section("box.querySelectorAll('[data-line-pay]')","box.querySelectorAll('[data-line-settle]')"):
      section("box.querySelectorAll('[data-line-settle]')","box.querySelectorAll('[data-payslip-pdf]')")),
    Object.assign(context,{box:{querySelectorAll:()=>[button]}}));
  await button.trigger('click');
  const backdrop=body.children.at(-1); assert.ok(backdrop);
  await backdrop.children[0].children[0].trigger('submit',values);
  if(expectFailure) {
    assert.notEqual(backdrop.removed,true);
    const error=backdrop.children[0].children[0].querySelector('[data-role="err"]');
    assert.equal(error.hidden,false);assert.ok(error.textContent);return error.textContent;
  }
  assert.equal(backdrop.removed,true,'Recovery dialog did not complete');
}
