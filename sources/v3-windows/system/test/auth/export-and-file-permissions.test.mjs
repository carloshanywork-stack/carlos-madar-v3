import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiHandler } from '../../apps/api/server.mjs';
import { DomainError } from '../../src/core/api-errors.mjs';

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: Buffer.alloc(0),
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    writeHead(status, headers = {}) { this.statusCode = status; for (const [k, v] of Object.entries(headers)) this.headers[k.toLowerCase()] = v; },
    end(chunk) {
      if (chunk) this.body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    }
  };
}

test('Card 06: unauthenticated requests to file downloads and exports are rejected with 401', async () => {
  const handler = createApiHandler({}, {
    resolvePrincipal: async () => null,
    exportMaintenanceReport: async () => ({}),
    exportPayrollRunExcel: async () => ({}),
    listCustomerSalesStatement: async () => ({}),
    renderCustomerSalesStatementPdf: async () => ({}),
    listFileLinks: async () => ([])
  });

  const endpoints = [
    { method: 'GET', url: '/api/v3/files/links?entityType=visit&entityId=00000000-0000-4000-8000-000000000001' },
    { method: 'GET', url: '/api/v3/maintenance/reports/00000000-0000-4000-8000-000000000001/export?format=pdf' },
    { method: 'GET', url: '/api/v3/payroll/runs/00000000-0000-4000-8000-000000000001/report/xlsx' },
    { method: 'GET', url: '/api/v3/sales/customers/00000000-0000-4000-8000-000000000001/statement/pdf' }
  ];

  for (const ep of endpoints) {
    const res = makeResponse();
    await handler({ method: ep.method, url: ep.url, headers: {} }, res);
    assert.equal(res.statusCode, 401, `Expected 401 for ${ep.url}`);
    const json = JSON.parse(res.body.toString('utf8'));
    assert.equal(json.error?.code, 'UNAUTHENTICATED');
  }
});

test('Card 06: FORBIDDEN errors from export/file services propagate with 403', async () => {
  const repPrincipal = { userId: 'u-rep', roleCode: 'rep', permissions: [] };
  const handler = createApiHandler({}, {
    resolvePrincipal: async () => repPrincipal,
    exportMaintenanceReport: async () => { throw new DomainError('FORBIDDEN', 403, 'غير مصرح بالتصدير.'); },
    exportPayrollRunExcel: async () => { throw new DomainError('FORBIDDEN', 403, 'غير مصرح بالرواتب.'); },
    listCustomerSalesStatement: async () => ({}),
    renderCustomerSalesStatementPdf: async () => { throw new DomainError('FORBIDDEN', 403, 'غير مصرح بالمبيعات.'); },
    createFileDownloadTransfer: async () => { throw new DomainError('FORBIDDEN', 403, 'غير مصرح بالملف.'); }
  });

  const checks = [
    { method: 'GET', url: '/api/v3/maintenance/reports/00000000-0000-4000-8000-000000000001/export?format=pdf' },
    { method: 'GET', url: '/api/v3/payroll/runs/00000000-0000-4000-8000-000000000001/report/xlsx' },
    { method: 'GET', url: '/api/v3/sales/customers/00000000-0000-4000-8000-000000000001/statement/pdf' },
    { method: 'POST', url: '/api/v3/files/downloads' }
  ];

  for (const ep of checks) {
    const res = makeResponse();
    await handler({ method: ep.method, url: ep.url, headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { yield Buffer.from('{}'); } }, res);
    assert.equal(res.statusCode, 403, `Expected 403 for ${ep.url}`);
  }
});
