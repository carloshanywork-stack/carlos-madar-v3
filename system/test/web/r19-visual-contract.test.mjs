import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const asset = name => readFile(new URL('../../apps/web/assets/' + name, import.meta.url), 'utf8');
const app = await asset('app.mjs'), screens = await asset('v2-screens.mjs'), workflow = await asset('v5-workflows.mjs');

test('H synthetic photo controls send the chosen decision and retain errors on denial', async () => {
  const start = screens.indexOf("    reviewsPanel.querySelectorAll('.sup-photo-approve, .sup-photo-reshoot')");
  const end = screens.indexOf('    const selectAll =', start);
  assert.ok(start >= 0 && end > start);
  const buttons = ['approve','reshoot'].map(decision => ({
    dataset: { link: 'photo-1' }, classList: { contains: cls => cls === 'sup-photo-' + decision },
    closest: () => ({ querySelector: () => ({ value: 'review reason' }) }),
    addEventListener(_, fn) { this.click = fn; }
  }));
  const calls = [], msg = { textContent: '' }; let refreshed = 0, denied = false;
  runInNewContext(screens.slice(start, end), {
    reviewsPanel: { querySelectorAll: () => buttons }, msg,
    apiRequest: async (path, options) => { calls.push({ path, body: JSON.parse(options.body) }); if (denied) throw new Error('forbidden'); },
    loadAll: async () => { refreshed++; }
  });
  await buttons[0].click(); await buttons[1].click();
  assert.deepEqual(calls.map(c => c.body.decision), ['approve','reshoot']);
  assert.equal(calls[1].path, '/api/v3/supervisor/card-photos/photo-1/review');
  assert.equal(refreshed, 2);
  denied = true; await buttons[0].click();
  assert.equal(msg.textContent, 'forbidden'); assert.equal(refreshed, 2);
});

test('H role-dependent workflow template exposes only applicable actions', () => {
  const start = workflow.indexOf('  container.innerHTML = `');
  const end = workflow.indexOf("  const bodyEl = container.querySelector", start);
  assert.ok(start >= 0 && end > start);
  const render = role => {
    const container = {};
    runInNewContext(workflow.slice(start, end), { container, isAdmin: role === 'admin', canOps: ['admin','operations'].includes(role) });
    return container.innerHTML;
  };
  assert.match(render('admin'), /data-v5-tab="attendance"/);
  assert.match(render('operations'), /data-v5-tab="changes"/);
  assert.doesNotMatch(render('operations'), /data-v5-tab="(?:attendance|settlements|pricing)"/);
  assert.doesNotMatch(render('rep'), /data-v5-tab="(?:attendance|settlements|pricing|changes)"/);
  assert.match(render('admin'), /dir="rtl"/);
});

test('H theme toggle handler updates document state and CSS declares RTL, breakpoints and A4 print', async () => {
  const start = app.indexOf('function setTheme(mode)');
  const end = app.indexOf('async function logout()', start);
  const bind = app.match(/document\.querySelector\('#theme-toggle'\)\?\.addEventListener\('click', toggleTheme\);/);
  assert.ok(start >= 0 && end > start && bind);
  const state = { theme: 'light' }, documentElement = { dataset: {} }, storage = new Map();
  const button = { attrs: {}, setAttribute(k,v) { this.attrs[k] = v; }, addEventListener(_, fn) { this.click = fn; } };
  const document = { documentElement, querySelector: () => button, querySelectorAll: () => [] };
  runInNewContext(app.slice(start, end) + '\n' + bind[0], { state, document,
    localStorage: { setItem: (k,v) => storage.set(k,v) }, themeIcon: () => 'icon' });
  button.click(); assert.equal(documentElement.dataset.theme, 'dark');
  assert.equal(button.attrs['aria-pressed'], 'true'); assert.equal(storage.get('madar-v3-theme'), 'dark');
  button.click(); assert.equal(documentElement.dataset.theme, 'light');
  const css = await asset('app.css');
  const html = await readFile(new URL('../../apps/web/index.html', import.meta.url), 'utf8');
  assert.match(html, /lang="ar" dir="rtl"/);
  assert.match(css, /:root\[data-theme="dark"\]/);
  for (const width of [480, 720, 960]) assert.match(css, new RegExp('@media \\(max-width: ' + width + 'px\\)'));
  const breakpoints = [...css.matchAll(/@media\s*\(max-width:\s*(\d+)px\)/g)].map(m => Number(m[1]));
  assert.ok(breakpoints.some(n => 390 <= n));
  assert.ok(breakpoints.some(n => 768 <= n && n < 960));
  for (const width of [1366, 1920]) assert.ok(breakpoints.every(n => width > n));
  assert.match(css, /@media print\s*\{[\s\S]*?@page\s*\{\s*size: A4/);
  // These are source checks. They do not measure rendered pixels or printed pages.
});
