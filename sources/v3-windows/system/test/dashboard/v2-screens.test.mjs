import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiHandler } from '../../apps/api/server.mjs';
import { getTechnicianWorkspace } from '../../src/dashboard/v2-screens-service.mjs';

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: Buffer.alloc(0),
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    writeHead(status, headers = {}) {
      this.statusCode = status;
      for (const [k, v] of Object.entries(headers)) this.headers[k.toLowerCase()] = v;
    },
    end(chunk) {
      if (chunk) this.body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    }
  };
}

test('Phase 2 V2 screens: serves /assets/v2-screens.mjs and requires auth on all endpoints', async () => {
  const handler = createApiHandler({}, { resolvePrincipal: async () => null });

  const assetRes = makeRes();
  await handler({ method: 'GET', url: '/assets/v2-screens.mjs', headers: {} }, assetRes);
  assert.equal(assetRes.statusCode, 200);
  assert.match(assetRes.headers['content-type'], /text\/javascript/);

  const endpoints = [
    '/api/v3/v2-screens/supervisor',
    '/api/v3/v2-screens/accounting',
    '/api/v3/v2-screens/purchases',
    '/api/v3/v2-screens/attendance',
    '/api/v3/v2-screens/technician',
    '/api/v3/v2-screens/photo-review',
    '/api/v3/v2-screens/archive-employees',
    '/api/v3/v2-screens/notifications',
    '/api/v3/v2-screens/settings',
    '/api/v3/v2-screens/cut-templates'
  ];
  for (const url of endpoints) {
    const res = makeRes();
    await handler({ method: 'GET', url, headers: {} }, res);
    assert.equal(res.statusCode, 401, 'Expected 401 for ' + url);
  }
});

test('Phase 2 V2 screens: technician workspace excludes pricing fields', async () => {
  const mockDb = {
    async query(sql) {
      if (sql.includes('FROM workshop_orders')) {
        return { rows: [{ id: 'o1', order_code: 'WO-1', status: 'in_progress', responsible_name: 'فني 1', notes: 'قص' }] };
      }
      return { rows: [] };
    }
  };
  const data = await getTechnicianWorkspace(mockDb, { userId: 'u1', roleCode: 'workshop', permissionCodes: ['workshop.production'] });
  assert.equal(data.orders.length, 1);
  assert.equal('total_piasters' in data.orders[0], false);
  assert.equal('selling_price' in data.orders[0], false);
});
