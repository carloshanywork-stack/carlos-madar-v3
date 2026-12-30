import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Runs the shipped event handlers with a small synthetic DOM. This is not a
// browser layout or accessibility test.
export async function exerciseClientQuoteUi({apiRequest,upload,download,submit,clientId,sourceId,quote,branchId,file,expectMergeConflict=false}) {
  const source=await readFile(new URL('../../apps/web/assets/app.mjs',import.meta.url),'utf8');
  const section=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return source.slice(i,j);};
  class Element {
    constructor(tag='div'){this.tag=tag;this.children=[];this.nodes=new Map();this.events={};this.dataset={};this.value='';this.innerHTML='';}
    append(...nodes){this.children.push(...nodes);}
    remove(){this.removed=true;}
    querySelector(sel){
      if(!this.nodes.has(sel))this.nodes.set(sel,new Element(sel));
      return this.nodes.get(sel);
    }
    querySelectorAll(sel){
      const cached=this.lists?.get(sel);
      if(cached?.html===this.innerHTML)return cached.nodes;
      const attr=sel.slice(1,-1), re=new RegExp(attr+'="(\\d+)"','g');
      const nodes=[...this.innerHTML.matchAll(re)].map(m=>{const el=new Element('button');el.dataset[{'data-file':'file','data-detach':'detach'}[attr]]=m[1];return el;});
      (this.lists??=new Map()).set(sel,{html:this.innerHTML,nodes});return nodes;
    }
    addEventListener(name,fn){this.events[name]=fn;}
    getAttribute(name){return this.attributes?.[name]??null;}
    async fire(name,values={}){const fn=this.events[name]??this['on'+name];assert.equal(typeof fn,'function',this.tag+' '+name);
      this.values=values;return fn({preventDefault(){},currentTarget:this,target:this});}
  }
  const body=new Element('body'),document={body,createElement:tag=>new Element(tag),querySelectorAll:()=>[],
    querySelector:()=>context.dialogForm};
  class FormData {constructor(form){this.values=form.values||{};}get(key){return this.values[key]??null;}}
  let dialog;
  const context={document,FormData,apiRequest,uploadLinkedFile:upload,downloadLinkedFile:download,
    escapeHtmlSafe:String,fmtEgp:String,crypto:{randomUUID:()=>globalThis.crypto.randomUUID()},
    showToast(){},statusFilter:'',loadDirectory:async()=>{},renderQuotationsConsole:async()=>{},submitV3SyncOperation:submit,
    clients:[{id:clientId,name:'Target'},{id:sourceId,name:'Source'}],rows:[quote],
    openSimpleActionDialog:cfg=>{dialog=cfg;context.dialogForm=new Element('form');},
    openNewQuotationDialog:cfg=>{context.openedDraft=cfg.draftQuote;}};
  runInNewContext(section('async function openClientUnifiedProfileDialog(', 'function statusPill(')+
    section('function bindQuoteBranches(', 'const openNewQuotationDialog ='),context);
  await context.openClientUnifiedProfileDialog(clientId);
  const card=body.children.at(-1).children[0];
  await card.querySelector('#cp-phone-history').fire('click');
  assert.equal(card.querySelector('#cp-history').hidden,false);
  await card.querySelector('#cp-primary-phone').fire('submit',{phone:'01555550999',reason:'تغيير موثق'});
  await card.querySelector('#cp-merge').fire('submit',{source:sourceId,reason:'دمج تجريبي',confirm:'on'});
  if(expectMergeConflict) {
    assert.ok(card.querySelector('#cp-err').textContent.includes('الدمج متوقف'));
    return {errorText:card.querySelector('#cp-err').textContent};
  }
  const button=new Element('button');button.attributes={'data-qt-edit-client':quote.id};
  const content={querySelectorAll:()=>[button]};
  context.content=content;
  runInNewContext(section("content.querySelectorAll('[data-qt-edit-client]')","content.querySelectorAll('[data-qt-reject]')"),context);
  await button.fire('click');
  await new Promise(resolve=>setImmediate(resolve));
  context.dialogForm.querySelector('[name="clientId"]').value=clientId;
  context.dialogForm.querySelector('[name="clientId"]').onchange();
  await new Promise(resolve=>setImmediate(resolve));
  await dialog.onSubmit({clientId,clientBranchId:branchId});
  const draftButton=new Element('button');draftButton.attributes={'data-qt-edit-draft':quote.id};
  context.content={querySelectorAll:()=>[draftButton]};
  runInNewContext(section("content.querySelectorAll('[data-qt-edit-draft]')","content.querySelectorAll('[data-qt-present]')"),context);
  await draftButton.fire('click');assert.equal(context.openedDraft.id,quote.id);
  const versionButton=new Element('button');versionButton.dataset.qtVersions=quote.id;
  context.content={querySelectorAll:()=>[versionButton]};
  runInNewContext(section("content.querySelectorAll('[data-qt-versions]')","document.querySelector('#qt-status-filter')"),context);
  // Seed the select as a browser does when the options are inserted.
  const originalCreate=document.createElement;
  document.createElement=tag=>{const el=originalCreate(tag);if(tag==='div'){
    const query=el.querySelector.bind(el);el.querySelector=sel=>{const child=query(sel);if(sel==='[data-version]'&&!child.value)child.value=quote.versions[0].id;return child;};
  }return el;};
  await versionButton.fire('click');
  const versionCard=body.children.at(-1).children[0],host=versionCard.querySelector('[data-version-files]');
  const select=versionCard.querySelector('[data-version]');
  select.value=quote.versions.find(v=>v.status==='draft').id;await select.fire('change');
  await new Promise(resolve=>setImmediate(resolve));
  host.querySelector('[data-upload]').files=[file];
  await host.querySelector('[data-upload-btn]').fire('click');
  const draftVersion=select.value;
  return {async downloadDraft(index=0){const buttons=host.querySelectorAll('[data-file]');assert.ok(buttons[index]);await buttons[index].fire('click');},
    async detachDraft(index){const buttons=host.querySelectorAll('[data-detach]');assert.ok(buttons[index]);await buttons[index].fire('click');},
    async switchVersion(id){select.value=id;await select.fire('change');await new Promise(resolve=>setImmediate(resolve));},
    draftVersion,host,card};
}
