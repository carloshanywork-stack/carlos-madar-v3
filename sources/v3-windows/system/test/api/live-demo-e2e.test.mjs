import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createApiServer } from '../../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../../apps/api/integrations.mjs';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';

test('isolated API serves dashboard, invoices, treasury, workshop, and health center from in-memory PGlite', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  const integrations = createV3ApiIntegrations(adapter);
  const server = createApiServer({
    MADAR_V3_MODE: 'local-test',
    MADAR_V3_HOST: '127.0.0.1',
    MADAR_V3_API_PORT: '4174',
    MADAR_V3_WEB_PORT: '4173',
    MADAR_V3_DATA_ROOT: './.local-data'
  }, integrations);

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    // Unauthenticated health center must return 401
    const unauth = await fetch(`${base}/api/v3/admin/health-center`);
    assert.equal(unauth.status, 401);

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const sessionId = randomUUID();
    await pg.query(
      `INSERT INTO sessions (id, user_id, device_id, token_hash, issued_at, expires_at)
       VALUES ($1,$2,$3,$4,NOW(),NOW() + interval '10 minutes')`,
      [sessionId, meta.adminUserId, meta.adminDeviceId, tokenHash]
    );
    const headers = { authorization: `Bearer ${rawToken}` };

    const overviewRes = await fetch(`${base}/api/v3/dashboard/overview`, { headers });
    assert.equal(overviewRes.status, 200);
    const overview = await overviewRes.json();
    assert.equal(overview.operations.clients, meta.clients);
    assert.equal(overview.operations.machines, meta.machines);
    assert.equal(overview.finance.invoiceCount, meta.invoices);

    const invRes = await fetch(`${base}/api/v3/sales/invoices?limit=5`, { headers });
    assert.equal(invRes.status, 200);
    const inv = await invRes.json();
    assert.equal(inv.invoices.length, meta.invoices);

    const trRes = await fetch(`${base}/api/v3/treasury/overview?limit=5`, { headers });
    assert.equal(trRes.status, 200);
    const tr = await trRes.json();
    assert.equal(tr.totals.totalEntries, meta.treasuryEntries);

    const wkRes = await fetch(`${base}/api/v3/workshop/orders/admin?limit=5`, { headers });
    assert.equal(wkRes.status, 200);
    const wk = await wkRes.json();
    assert.equal(wk.orders.length, meta.workshopOrders);

    const hcRes = await fetch(`${base}/api/v3/admin/health-center`, { headers });
    assert.equal(hcRes.status, 200);
    const hc = await hcRes.json();
    assert.equal(hc.integrity.unbalanced_journals, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await adapter.end();
  }
});
