import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import { File } from 'node:buffer';
import { TextEncoder } from 'node:util';
import { runInNewContext } from 'node:vm';

const sourcePromise = readFile(new URL('../../apps/web/assets/app.mjs', import.meta.url), 'utf8');

function section(source, start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'Missing UI section: ' + start);
  return source.slice(a, b);
}

// Runs the shipped click, dialog submit and sync handlers with a small DOM.
// This provides interaction evidence, not browser layout or accessibility evidence.
export async function createWorkshopUiDriver(apiRequest, employees = [], rawRequest, userId = 'synthetic') {
  const source = await sourcePromise;
  const dialogs = section(source, 'function openSimpleActionDialog(', 'async function renderQuotationsConsole(');
  const sync = section(source, 'async function submitV3SyncOperation(', 'function openSimpleActionDialog(');
  const actions = section(source, "content.querySelectorAll('[data-wk-action]')", "content.querySelectorAll('[data-wk-hold-decide]')");
  const stages = section(source, "content.querySelectorAll('[data-wk-stage]')", "content.querySelectorAll('[data-wk-action]')");
  const approval = section(source, "content.querySelectorAll('[data-qt-approve]')", "content.querySelectorAll('[data-qt-pdf]')");
  const quoteActions = section(source, "content.querySelectorAll('[data-qt-reject]')", "content.querySelectorAll('[data-qt-approve]')");
  const quotePresent = section(source, "content.querySelectorAll('[data-qt-present]')", "content.querySelectorAll('[data-qt-edit-client]')");
  const payment = section(source, 'const pendingPaymentReceipts =', 'const CC_WORKSHOP_OPEN_KEY');
  const transferAttempts = section(source, '// Retain only retry identifiers.', 'async function uploadInvoiceAttachment(');
  const upload = section(source, 'async function uploadLinkedFile(', 'async function openInvoiceFilesDialog(');

  class Element {
    constructor(tag) { this.tag = tag; this.events = {}; this.children = []; this.disabled = false; this.hidden = true; this.parts = new Map(); }
    append(...children) { this.children.push(...children); }
    remove() { this.removed = true; }
    click() { this.clicked = true; }
    addEventListener(name, fn) { this.events[name] = fn; }
    querySelector(selector) {
      if (!this.parts.has(selector)) this.parts.set(selector, new Element(selector));
      return this.parts.get(selector);
    }
    querySelectorAll(selector) {
      if (selector === '[data-invoice-id]') return this.allocations ?? [];
      return [];
    }
    getAttribute(name) { return this.attributes?.[name] ?? null; }
    async trigger(name, values = {}) {
      assert.equal(typeof this.events[name], 'function', 'Missing ' + name + ' handler');
      this.values = values;
      await this.events[name]({ preventDefault() {}, target: this });
    }
  }
  const body = new Element('body');
  const document = {
    body, createElement: (tag) => new Element(tag), querySelectorAll: () => [],
    querySelector: () => null, addEventListener() {}, removeEventListener() {}
  };
  class FormData {
    constructor(form) { this.values = form.values; }
    entries() { return Object.entries(this.values).values(); }
  }
  const storage = new Map();
  const session = new Map();
  let downloadedBlob;
  const context = {
    document, FormData, File, TextEncoder, Blob, crypto: webcrypto, apiRequest, statusFilter: '',rows:[],
    URL: { createObjectURL(blob) { downloadedBlob = blob; return 'blob:synthetic'; }, revokeObjectURL() {} },
    window: { setTimeout() {}, confirm() { return true; }, open() {} },
    state: { profile: { userId } },
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    sessionStorage: { getItem: key=>session.get(key) ?? null, setItem:(key,value)=>session.set(key,value), removeItem:key=>session.delete(key) },
    authorizedFetch: rawRequest,
    escapeHtmlSafe: String, fmtEgp: String, showToast(message, isError) { if (isError) throw new Error(message); }, alert(message) { throw new Error(message); },
    renderWorkshopConsole: async () => {}, renderQuotationsConsole: async () => {}, renderInvoicesConsole: async () => {},
    assignableEmployees: employees
  };
  runInNewContext(transferAttempts + upload + sync + dialogs + payment, context);

  async function clickAndSubmit(kind, attributes, values, expectFailure = false) {
    const button = new Element('button');
    button.attributes = attributes;
    button.dataset = {};
    context.content = { querySelectorAll: selector => ['quote-action','quote-present'].includes(kind)
      ? (selector==='['+Object.keys(attributes)[0]+']'?[button]:[]) : [button] };
    runInNewContext(kind === 'quote' ? approval : kind === 'quote-action' ? quoteActions : kind === 'quote-present' ? quotePresent : kind === 'stage' ? stages : actions, context);
    const before = body.children.length;
    await button.trigger('click');
    if (body.children.length === before) {
      assert.ok(!values || Object.keys(values).length === 0, 'Expected a dialog for ' + JSON.stringify(attributes));
      return;
    }
    const backdrop = body.children.at(-1);
    const form = backdrop.children[0].children[0];
    await form.trigger('submit', values);
    const error = form.querySelector('[data-role="err"]');
    if (expectFailure) {
      assert.equal(error.hidden, false, 'Expected a visible dialog error');
      assert.ok(error.textContent);
      return;
    }
    assert.equal(backdrop.removed, true, error.textContent || 'Dialog did not close');
  }

  return {
    quote: (id, values) => clickAndSubmit('quote', { 'data-qt-approve': id }, values),
    quoteExpectFailure:(id,values)=>clickAndSubmit('quote',{'data-qt-approve':id},values,true),
    quoteWithVersions: (id,versions,values) => {
      context.rows=[{id,versions}];
      return clickAndSubmit('quote',{'data-qt-approve':id},values);
    },
    quoteAction:(action,quote,values={},expectFailure=false)=>{
      context.rows=[quote];
      return clickAndSubmit(action==='present'?'quote-present':'quote-action',{['data-qt-'+action]:quote.id},values,expectFailure);
    },
    stage: (id, version, stageName, op) => clickAndSubmit('stage', { 'data-wk-stage': id, 'data-wk-ver': String(version) }, { stageName, op }),
    order: (action, id, version, values = {}, extra = {}) => clickAndSubmit('order', {
      'data-wk-action': action, 'data-wk-id': id, 'data-wk-ver': String(version ?? 1), ...extra
    }, values),
    production: (id, version, items, values) => {
      context.rows=[{id,production_items:items,production_cycles:[]}];
      return clickAndSubmit('order',{'data-wk-action':'production','data-wk-id':id,'data-wk-ver':String(version)},values);
    },
    delivery: (id, version, items, values, expectFailure = false) => {
      context.rows=[{id,production_items:items}];
      return clickAndSubmit('order',{'data-wk-action':'deliver','data-wk-id':id,'data-wk-ver':String(version)},values,expectFailure);
    },
    orderExpectFailure: (action, id, version, values) => clickAndSubmit('order', {
      'data-wk-action': action, 'data-wk-id': id, 'data-wk-ver': String(version ?? 1)
    }, values, true),
    async download(file, entityType, entityId) {
      await context.downloadLinkedFile(file, entityType, entityId);
      return downloadedBlob;
    },
    upload:(file,entityType,entityId,role)=>context.uploadLinkedFile(file,entityType,entityId,role),
    async collect(clientId, clientName, invoiceId, date, amountEgp, retryAfterLostResponse = false, expectRejected = false) {
      async function open() {
        const before = body.children.length;
        await context.openSalesPaymentAllocationDialog(clientId, clientName);
        assert.equal(body.children.length, before + 1);
        const backdrop = body.children.at(-1), form = backdrop.children[0].children[0];
        form.elements = { amountEgp: { value: String(amountEgp) }, receivedDate: { value: date } };
        const allocation = new Element('input');
        allocation.attributes = { 'data-invoice-id': invoiceId };
        allocation.value = String(amountEgp);
        form.allocations = [allocation];
        return {backdrop,form};
      }
      let {backdrop,form} = await open();
      await form.trigger('submit');
      if (expectRejected) {
        assert.notEqual(backdrop.removed,true,'Rejected payment must remain open');
        assert.ok(form.querySelector('[data-role="err"]').textContent);
        form.querySelector('[data-role="cancel"]').events.click();
        return;
      }
      if (retryAfterLostResponse) {
        assert.notEqual(backdrop.removed, true, 'Lost response must leave the receipt open');
        assert.ok(form.querySelector('[data-role="err"]').textContent);
        form.querySelector('[data-role="cancel"]').events.click();
        ({backdrop,form}=await open());
        assert.ok(form.innerHTML.includes(invoiceId),'Recovery must restore the paid invoice');
        await form.trigger('submit');
      }
      assert.equal(backdrop.removed, true, form.querySelector('[data-role="err"]').textContent);
    }
  };
}
