import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Executes the shipped cycle screen handlers. This is not a browser/layout test.
export async function exerciseMaintenanceCycleUi({ state, apiRequest, submit, ids }) {
  const source = await readFile(new URL('../../apps/web/assets/app.mjs', import.meta.url), 'utf8');
  const start = source.indexOf('function maintenanceMachinesForArea(');
  const end = source.indexOf('  const tripStatus =', start);
  assert.ok(start >= 0 && end > start);
  class Element {
    constructor() { this.events = {}; this.value = ''; this.innerHTML = ''; this.selectedOptions = []; }
    addEventListener(name, fn) { this.events[name] = fn; }
    getAttribute(name) { return this.attributes?.[name] ?? null; }
    async fire(name) { assert.equal(typeof this.events[name], 'function'); return this.events[name]({ currentTarget: this }); }
  }
  const nodes = new Map();
  const get = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, new Element());
    return nodes.get(selector);
  };
  const results = get('#results');
  results.querySelector = get;
  results.querySelectorAll = (selector) => {
    const attr = selector.slice(1, -1);
    const matches = [...results.innerHTML.matchAll(new RegExp(attr + '="([^"]+)"', 'g'))];
    return matches.map((match) => {
      const el = get('[' + attr + '="' + match[1] + '"]');
      el.attributes = { [attr]: match[1] };
      return el;
    });
  };
  const uuids = [...ids];
  const context = { document: { querySelector: get }, state, apiRequest, submitV3SyncOperation: submit,
    crypto: { randomUUID: () => { assert.ok(uuids.length); return uuids.shift(); } },
    escapeHtmlSafe: String, showToast() {}, loadMaintenanceCycles: async () => {},
    openSimpleActionDialog: (dialog) => { context.dialog = dialog; } };
  runInNewContext(source.slice(start, end) + '\n}', context);
  const render = () => context.renderMaintenanceCyclesConsole();
  render();
  return { render, get, context };
}
