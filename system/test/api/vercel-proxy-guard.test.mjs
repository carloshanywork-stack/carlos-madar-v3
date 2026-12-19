import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isJsonContentType,
  isJsonPayload,
  matchesSyncSecret,
  originOfflinePayload,
  shouldReportOriginOffline
} from '../../../api/proxy-guard.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

test('sync secret comparison requires configured secret and tolerates different lengths', () => {
  assert.equal(matchesSyncSecret('synthetic-sync-secret', 'synthetic-sync-secret'), true);
  assert.equal(matchesSyncSecret('synthetic-sync-secret', 'synthetic-sync-secreT'), false);
  assert.equal(matchesSyncSecret('synthetic-sync-secret', 'short'), false);
  assert.equal(matchesSyncSecret('synthetic-sync-secret', ''), false);
  assert.equal(matchesSyncSecret('', ''), false);
  assert.equal(matchesSyncSecret(undefined, 'anything'), false);
});

test('JSON content type and payload detection', () => {
  assert.equal(isJsonContentType('application/json'), true);
  assert.equal(isJsonContentType('application/json; charset=utf-8'), true);
  assert.equal(isJsonContentType('application/problem+json'), true);
  assert.equal(isJsonContentType('text/html; charset=utf-8'), false);
  assert.equal(isJsonContentType(''), false);

  assert.equal(isJsonPayload('{"error":{"code":"X"}}'), true);
  assert.equal(isJsonPayload('  [1,2] '), true);
  assert.equal(isJsonPayload('<html>Bad Gateway</html>'), false);
  assert.equal(isJsonPayload('{not json'), false);
});

test('non-JSON origin gateway errors are converted to structured ORIGIN_OFFLINE JSON', () => {
  const html = '<!doctype html><html><body>502 Bad Gateway</body></html>';
  assert.equal(shouldReportOriginOffline(502, 'text/html; charset=utf-8', html), true);
  assert.equal(shouldReportOriginOffline(502, '', ''), true);
  assert.equal(shouldReportOriginOffline(503, 'text/plain', 'Service Unavailable'), true);
  assert.equal(shouldReportOriginOffline(504, 'text/html', html), true);

  // Structured JSON responses from the API pass through unchanged.
  assert.equal(shouldReportOriginOffline(502, 'application/json; charset=utf-8', '{"error":{"code":"X"}}'), false);
  assert.equal(shouldReportOriginOffline(502, 'application/json', html), false);
  assert.equal(shouldReportOriginOffline(503, 'application/problem+json', '{}'), false);
  assert.equal(shouldReportOriginOffline(502, 'text/plain', '{"error":{"code":"X"}}'), false);
  assert.equal(shouldReportOriginOffline(500, 'text/html', html), false);
  assert.equal(shouldReportOriginOffline(200, 'text/html', html), false);

  const payload = originOfflinePayload();
  assert.equal(payload.error.code, 'ORIGIN_OFFLINE');
  assert.equal(typeof payload.error.message, 'string');
  assert.ok(payload.error.message.length > 0);
});

test('Vercel proxy module wires the hardened guard helpers', async () => {
  const source = await readFile(resolve(root, 'api/v3.mjs'), 'utf8');
  assert.match(source, /from '\.\/proxy-guard\.mjs'/);
  assert.match(source, /matchesSyncSecret\(expected, provided \|\| ''\)/);
  assert.match(source, /shouldReportOriginOffline\(status, contentType/);
  assert.match(source, /sendJson\(res, 502, originOfflinePayload\(\)\)/);
  assert.doesNotMatch(source, /provided === expected/);
});
