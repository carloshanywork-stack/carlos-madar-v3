import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { createApiHandler } from '../../apps/api/server.mjs';
import {
  LEGACY_SECTION_MAP,
  REP_WEB_DENIED_MESSAGE,
  ROLE_ENTRY,
  buildRoutePath,
  canonicalSectionTarget,
  getRoleEntry,
  parseRouteOrderId,
  parseRouteTarget,
  roleDeniedMessage
} from '../../apps/web/assets/navigation.mjs';

const env = {
  MADAR_V3_MODE: 'local-test',
  MADAR_V3_HOST: '127.0.0.1',
  MADAR_V3_API_PORT: '4174',
  MADAR_V3_WEB_PORT: '4173',
  MADAR_V3_DATA_ROOT: './.local-data'
};

async function call(handler, method, url) {
  const request = Readable.from([]);
  request.method = method;
  request.url = url;
  request.headers = {};
  const response = {
    writeHead(statusCode, headers) { this.statusCode = statusCode; this.headers = headers; },
    end(body) { this.body = body; }
  };
  await handler(request, response);
  return response;
}

test('navigation contract gives each role one entry point and denies the field rep web', () => {
  assert.equal(ROLE_ENTRY.admin.section, 'overview');
  assert.equal(ROLE_ENTRY.operations.section, 'workshop');
  assert.equal(ROLE_ENTRY.rep.section, null);

  assert.deepEqual(getRoleEntry({ role: 'admin', permissionCodes: ['directory.manage'] }), ROLE_ENTRY.admin);
  assert.deepEqual(
    getRoleEntry({ role: 'operations', permissionCodes: ['workshop.production'] }),
    ROLE_ENTRY.operations
  );
  assert.equal(getRoleEntry({ role: 'operations', permissionCodes: ['directory.manage'] }), null);
  assert.equal(getRoleEntry({ role: 'rep', permissionCodes: ['visit.create'] }), null);
  assert.equal(roleDeniedMessage({ role: 'rep' }), REP_WEB_DENIED_MESSAGE);
  assert.match(REP_WEB_DENIED_MESSAGE, /أندرويد/);
});

test('navigation contract keeps old links and deep-link routes working', () => {
  assert.equal(LEGACY_SECTION_MAP['archive-employees'], 'archive');
  assert.equal(canonicalSectionTarget('archive-employees'), 'archive');
  assert.equal(canonicalSectionTarget('home'), 'overview');
  assert.equal(canonicalSectionTarget('dashboard'), 'overview');

  assert.equal(parseRouteTarget({ pathname: '/workshop', hash: '', search: '' }), 'workshop');
  assert.equal(parseRouteTarget({ pathname: '/', hash: '#/archive-employees', search: '' }), 'archive');
  assert.equal(parseRouteTarget({ pathname: '/', hash: '', search: '?section=machines' }), 'machines');
  assert.equal(parseRouteTarget({ pathname: '/assets/app.mjs', hash: '', search: '' }), null);
  assert.equal(parseRouteTarget({ pathname: '/clients', hash: '', search: '' }), 'clients');

  assert.equal(parseRouteOrderId({ search: '', hash: '#/maintenance-detail?orderId=WO-7' }), 'WO-7');
  assert.equal(parseRouteOrderId({ search: '?orderId=WO-8', hash: '' }), 'WO-8');

  assert.equal(buildRoutePath('directory', { entity: 'clients' }), '/clients');
  assert.equal(buildRoutePath('directory', { entity: 'machines' }), '/machines');
  assert.equal(buildRoutePath('archive-employees'), '/archive');
  assert.equal(buildRoutePath('maintenance-detail', { orderId: 'WO-7' }), '/maintenance-detail?orderId=WO-7');
});

test('web shell keeps the petrol visual contract without inline styles or external assets', async () => {
  const css = await readFile(new URL('../../apps/web/assets/app.css', import.meta.url), 'utf8');
  const app = await readFile(new URL('../../apps/web/assets/app.mjs', import.meta.url), 'utf8');
  const html = await readFile(new URL('../../apps/web/index.html', import.meta.url), 'utf8');
  const screens = await readFile(new URL('../../apps/web/assets/v2-screens.mjs', import.meta.url), 'utf8');

  for (const token of ['#003548', '#0E4D64', '#F8F9FF', '#031427']) {
    assert.ok(css.toUpperCase().includes(token), `palette token ${token} must exist in app.css`);
  }
  assert.match(css, /grid-template-columns:\s*256px minmax\(0, 1fr\)/);
  assert.match(css, /\.sidebar\s*\{[^}]*width:\s*256px/);
  assert.match(css, /\.topbar\s*\{[^}]*min-height:\s*58px/);
  assert.match(css, /--radius-sm:\s*4px;\s*--radius-md:\s*6px;\s*--radius-lg:\s*8px;/);
  assert.match(css, /IBM Plex Sans Arabic/);
  assert.doesNotMatch(css, /@import\s+url\(['"]?https?:/i);

  assert.ok(html.includes('dir="rtl"'));
  assert.ok(html.includes('lang="ar"'));
  assert.ok(html.includes('theme-color'));

  // Header only hosts search, decisions and theme; session controls live in the sidebar.
  const headerStart = app.indexOf('<header class="topbar"');
  const headerEnd = app.indexOf('</header>', headerStart);
  const header = app.slice(headerStart, headerEnd);
  assert.match(header, /id="topbar-search"/);
  assert.match(header, /id="topbar-decisions"/);
  assert.match(header, /id="theme-toggle"/);
  assert.equal(header.includes('logout-button'), false);
  assert.equal(header.includes('topbar-notifications'), false);
  assert.equal(header.includes('breadcrumbs'), false);

  // Mobile drawer controls + accessible summary.
  assert.match(app, /id="sidebar-backdrop"/);
  assert.match(app, /id="sidebar-close"/);
  assert.match(app, /id="sidebar-summary"/);
  assert.match(app, /id="context-summary"/);
  assert.match(app, /aria-expanded="false"/);
  assert.match(app, /event\.key === 'Escape' && document\.querySelector\('#sidebar\.is-open'\)/);

  // Hash/deep-link history + 401 session expiry handling.
  assert.match(app, /window\.addEventListener\('popstate'/);
  assert.match(app, /window\.addEventListener\('hashchange'/);
  assert.match(app, /response\.status === 401 && hadToken && !isAuthAttempt/);
  assert.match(app, /function parseRouteTarget|parseRouteTarget/);

  // No inline style attributes (they would be blocked by style-src 'self' CSP).
  assert.equal(/\sstyle=/.test(app), false, 'app.mjs must not emit inline style attributes');
  assert.equal(/\sstyle=/.test(screens), false, 'v2-screens.mjs must not emit inline style attributes');
  assert.equal(/\.style\.[a-zA-Z]+/.test(app + screens), false, 'CSSOM inline styles must be replaced with classes');
});

test('local API serves deep links as the SPA shell and keeps unknown routes 404', async () => {
  const handler = createApiHandler(env);
  for (const route of ['/workshop', '/clients', '/archive-employees', '/maintenance-detail?orderId=WO-7']) {
    const response = await call(handler, 'GET', route);
    assert.equal(response.statusCode, 200, `${route} must serve the shell`);
    assert.match(response.headers['content-type'], /text\/html/);
    assert.match(response.headers['content-security-policy'], /default-src 'self'/);
    assert.match(response.body.toString('utf8'), /<div id="app"/);
  }
  assert.equal((await call(handler, 'GET', '/not-a-real-route')).statusCode, 404);
  assert.equal((await call(handler, 'GET', '/api/v3/not-a-real-route')).statusCode, 404);
  const navigation = await call(handler, 'GET', '/assets/navigation.mjs');
  assert.equal(navigation.statusCode, 200);
  assert.match(navigation.headers['content-type'], /javascript/);
});
