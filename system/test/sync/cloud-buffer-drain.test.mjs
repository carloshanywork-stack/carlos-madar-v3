import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { drainCloudBuffer } from '../../scripts/drain-cloud-buffer.mjs';

test('drainCloudBuffer replays buffered sync items to local API and only acks accepted blobs', async () => {
  const store = new Map([
    ['buffer/1-ok.json', { targetPath: '/api/v3/sync/push', authorization: 'Bearer tok-1', body: { operations: [{ id: 'op-1' }] } }],
    ['buffer/2-reject.json', { targetPath: '/api/v3/sync/push', authorization: 'Bearer tok-2', body: { operations: [{ id: 'op-bad' }] } }]
  ]);
  const receivedLocal = [];
  const ackedPathnames = [];

  const vercelServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.headers['x-madar-sync-secret'] !== 'secret-123') {
      res.statusCode = 401;
      return res.end(JSON.stringify({ error: { code: 'UNAUTHORIZED' } }));
    }
    if (url.pathname === '/api/v3/cloud-buffer/list') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ blobs: [...store.keys()].map((pathname) => ({ pathname, size: 100 })) }));
    }
    if (url.pathname === '/api/v3/cloud-buffer/read') {
      const pathname = url.searchParams.get('pathname');
      if (!store.has(pathname)) { res.statusCode = 404; return res.end('{}'); }
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(store.get(pathname)));
    }
    if (url.pathname === '/api/v3/cloud-buffer/ack' && req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      for (const p of body.pathnames || []) {
        store.delete(p);
        ackedPathnames.push(p);
      }
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ deleted: (body.pathnames || []).length }));
    }
    res.statusCode = 404;
    res.end('{}');
  });

  const localServer = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    receivedLocal.push({ url: req.url, auth: req.headers['authorization'], body });
    if (body.operations?.[0]?.id === 'op-bad') {
      res.statusCode = 422;
      return res.end(JSON.stringify({ error: { code: 'REJECTED' } }));
    }
    res.statusCode = 200;
    res.end(JSON.stringify({ accepted: true }));
  });

  await new Promise((r) => vercelServer.listen(0, '127.0.0.1', r));
  await new Promise((r) => localServer.listen(0, '127.0.0.1', r));
  try {
    const vercelUrl = `http://127.0.0.1:${vercelServer.address().port}`;
    const localUrl = `http://127.0.0.1:${localServer.address().port}`;
    const result = await drainCloudBuffer({ vercelUrl, localUrl, syncSecret: 'secret-123', logger: { log() {}, warn() {} } });

    assert.equal(result.listed, 2);
    assert.equal(result.drained, 1);
    assert.equal(result.deleted, 1);
    assert.equal(result.skipped.length, 1);
    assert.equal(result.skipped[0].pathname, 'buffer/2-reject.json');
    assert.deepEqual(ackedPathnames, ['buffer/1-ok.json']);
    assert.equal(store.has('buffer/2-reject.json'), true);
    assert.equal(receivedLocal.length, 2);
  } finally {
    await new Promise((r) => vercelServer.close(r));
    await new Promise((r) => localServer.close(r));
  }
});
