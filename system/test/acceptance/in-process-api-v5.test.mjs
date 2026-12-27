import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createApiHandler } from '../../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../../apps/api/integrations.mjs';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';

function invokeInProcess(server, { method = 'GET', url = '/', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = new PassThrough();
    req.method = method;
    req.url = url;
    req.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    req.socket = { remoteAddress: '127.0.0.1' };

    const chunks = [];
    const resHeaders = {};
    let statusCode = 200;
    const res = {
      get statusCode() { return statusCode; },
      set statusCode(v) { statusCode = v; },
      headersSent: false,
      setHeader(k, v) { resHeaders[String(k).toLowerCase()] = v; },
      getHeader(k) { return resHeaders[String(k).toLowerCase()]; },
      writeHead(code, hdrs = {}) {
        statusCode = code;
        for (const [k, v] of Object.entries(hdrs)) resHeaders[String(k).toLowerCase()] = v;
        this.headersSent = true;
      },
      write(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        this.headersSent = true;
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* non-JSON */ }
        resolve({ status: statusCode, headers: resHeaders, text, json });
      }
    };
    try {
      Promise.resolve(server(req, res)).catch(reject);
      if (body !== null) {
        req.write(Buffer.isBuffer(body) ? body : Buffer.from(body));
      }
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}

test('V5.3 socket-free in-process API serves health, overview, invoices, treasury, workshop & enforces 401/403', async () => {
  const { pg, adapter, meta } = await createSyntheticDemoDatabase();
  const integrations = createV3ApiIntegrations(adapter);
  // Zero .listen() calls! Pure in-process handler dispatch.
  const server = createApiHandler({
    MADAR_V3_MODE: 'local-test',
    MADAR_V3_HOST: '127.0.0.1',
    MADAR_V3_API_PORT: '4174',
    MADAR_V3_WEB_PORT: '4173',
    MADAR_V3_DATA_ROOT: './.local-data'
  }, integrations);

  try {
    const unauth = await invokeInProcess(server, { url: '/api/v3/admin/health-center' });
    assert.equal(unauth.status, 401);

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    await pg.query(
      `INSERT INTO sessions (id, user_id, device_id, token_hash, issued_at, expires_at)
       VALUES ($1,$2,$3,$4,NOW(),NOW() + interval '10 minutes')`,
      [randomUUID(), meta.adminUserId, meta.adminDeviceId, tokenHash]
    );
    const headers = { authorization: `Bearer ${rawToken}` };

    const overview = await invokeInProcess(server, { url: '/api/v3/dashboard/overview', headers });
    assert.equal(overview.status, 200);
    assert.equal(overview.json.operations.clients, meta.clients);
    assert.equal(overview.json.operations.machines, meta.machines);
    assert.equal(overview.json.finance.invoiceCount, meta.invoices);

    const inv = await invokeInProcess(server, { url: '/api/v3/sales/invoices?limit=5', headers });
    assert.equal(inv.status, 200);
    assert.equal(inv.json.invoices.length, meta.invoices);

    const tr = await invokeInProcess(server, { url: '/api/v3/treasury/overview?limit=5', headers });
    assert.equal(tr.status, 200);
    assert.equal(tr.json.totals.totalEntries, meta.treasuryEntries);

    const wk = await invokeInProcess(server, { url: '/api/v3/workshop/orders/admin?limit=5', headers });
    assert.equal(wk.status, 200);
    assert.equal(wk.json.orders.length, meta.workshopOrders);

    const hc = await invokeInProcess(server, { url: '/api/v3/admin/health-center', headers });
    assert.equal(hc.status, 200);
    assert.equal(hc.json.integrity.unbalanced_journals, 0);

    // D123 global search via in-process HTTP route (admin sees clients/invoices/orders)
    const searchAdmin = await invokeInProcess(server, { url: '/api/v3/search?q=SYN', headers });
    assert.equal(searchAdmin.status, 200);
    assert.ok(searchAdmin.json.results.some((r) => r.entityType === 'invoice'));
    assert.ok(searchAdmin.json.results.some((r) => r.entityType === 'client'));

    // Unified pricing route via in-process HTTP route (admin exact V5 fixture)
    const priced = await invokeInProcess(server, {
      method: 'POST',
      url: '/api/v3/pricing/calculate-unified',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        products: [
          { description: 'منتج 1', quantity: 1, serviceCostPiasters: 20_000, discount: { ratePercent: '10' } },
          { description: 'منتج 2', quantity: 1, serviceCostPiasters: 0, manualSaleOverridePiasters: 40_000, manualOverrideReason: 'اتفاق' }
        ],
        quoteDiscount: { fixedPiasters: 9_400 },
        shippingCollectedPiasters: 1_700,
        shippingActualCostPiasters: 1_700,
        shippingTaxable: false,
        taxRatePercent: '10'
      })
    });
    assert.equal(priced.status, 200, `Unexpected unified pricing response: ${priced.text}`);
    assert.equal(priced.json.netSaleBeforeTaxPiasters, '86500');
    assert.equal(priced.json.workshopSalesKpiPiasters, '84800');
    assert.equal(priced.json.taxPiasters, '8480');
    assert.equal(priced.json.grandTotalWithTaxPiasters, '94980');

    // Operations supervisor MUST get 403 on unified pricing & see ONLY orders in /api/v3/search
    const opsRoleId = (await pg.query("SELECT id FROM roles WHERE code='operations'")).rows[0].id;
    await pg.query("INSERT INTO user_roles (user_id, role_id, app_code, valid_from) VALUES ($1,$2,'web',NOW() - INTERVAL '1 minute')", [meta.workerUserId, opsRoleId]);
    await pg.query("INSERT INTO app_access (user_id, app_code, enabled, changed_by, changed_at) VALUES ($1,'web',TRUE,$2,NOW())", [meta.workerUserId, meta.adminUserId]);
    const opsDevId = randomUUID();
    await pg.query("INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, version, approved_at, created_at) VALUES ($1,$2,'web','web','syn-ops-dev','approved',1,NOW(),NOW())", [opsDevId, meta.workerUserId]);
    const opsToken = randomBytes(32).toString('base64url');
    await pg.query("INSERT INTO sessions (id, user_id, device_id, token_hash, issued_at, expires_at) VALUES ($1,$2,$3,$4,NOW(),NOW() + interval '10 minutes')",
      [randomUUID(), meta.workerUserId, opsDevId, createHash('sha256').update(opsToken).digest('hex')]);
    const opsHeaders = { authorization: `Bearer ${opsToken}` };

    const opsPrice = await invokeInProcess(server, {
      method: 'POST', url: '/api/v3/pricing/calculate-unified',
      headers: { ...opsHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ products: [{ description: 'x', quantity: 1, serviceCostPiasters: 1000 }] })
    });
    assert.equal(opsPrice.status, 403);
    const opsSearch = await invokeInProcess(server, { url: '/api/v3/search?q=SYN', headers: opsHeaders });
    assert.equal(opsSearch.status, 200);
    assert.ok(opsSearch.json.results.every((r) => r.entityType === 'workshop_order'));
  } finally {
    await adapter.end();
  }
});
