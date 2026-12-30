import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createSyntheticDemoDatabase } from '../helpers/synthetic-demo-db.mjs';
import {
  appendFileUploadChunk, createFileUploadTransfer, getFileUploadTransfer,
  createFileDownloadTransfer, readFileDownloadChunk
} from '../../src/files/file-transfer-service.mjs';
import { attachFileLink } from '../../src/files/file-link-service.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Synthetic adapters retain bytes across service recreation without filesystem I/O.
function createMemoryStores() {
  const chunks = new Map();
  const blobs = new Map();
  const key = (id, offset) => id + '/' + offset;
  return {
    staging: {
      async putChunk(id, offset, bytes) {
        const previous = chunks.get(key(id, offset));
        if (previous && !previous.equals(bytes)) throw new Error('conflicting staged bytes');
        chunks.set(key(id, offset), Buffer.from(bytes));
      },
      async getChunk(id, offset) { return chunks.get(key(id, offset)) ?? null; },
      async readAll(id, size) {
        const segments = [...chunks].filter(([k]) => k.startsWith(id + '/'))
          .map(([k, bytes]) => [Number(k.split('/')[1]), bytes]).sort((a, b) => a[0] - b[0]);
        let position = 0;
        for (const [offset, bytes] of segments) {
          assert.equal(offset, position);
          position += bytes.length;
        }
        assert.equal(position, size);
        return Buffer.concat(segments.map(([, bytes]) => bytes));
      },
      async remove(id) {
        for (const k of chunks.keys()) if (k.startsWith(id + '/')) chunks.delete(k);
      }
    },
    files: {
      async put(input) {
        const bytes = Buffer.from(input);
        const sha256 = hash(bytes);
        const relativeKey = sha256.slice(0, 2) + '/' + sha256 + '.m3f';
        blobs.set(relativeKey, bytes);
        return { sha256, byteSize: bytes.length, relativeKey };
      },
      async get(relativeKey) { return blobs.has(relativeKey) ? Buffer.from(blobs.get(relativeKey)) : null; }
    }
  };
}

function adapterFor(pg) {
  return {
    query: (sql, params) => pg.query(sql, params),
    async transaction(fn) {
      await pg.query('BEGIN');
      try {
        const result = await fn(pg);
        await pg.query('COMMIT');
        return result;
      } catch (error) {
        await pg.query('ROLLBACK');
        throw error;
      }
    }
  };
}

test('interrupted transfer resumes after snapshot restore, rejects conflicts and protects downloads', async () => {
  const initial = await createSyntheticDemoDatabase();
  let pg = initial.pg;
  let db = initial.adapter;
  const { staging, files } = createMemoryStores();
  const principal = {
    userId: initial.meta.adminUserId, deviceId: initial.meta.adminDeviceId, role: 'admin',
    permissionCodes: ['file.upload', 'finance.manage']
  };
  const bytes = Buffer.from('synthetic attachment bytes for recovery');
  const input = { operationId: randomUUID(), expectedSha256: hash(bytes), expectedBytes: bytes.length, displayName: 'first.bin' };
  const code = (expected) => (error) => error.code === expected;
  try {
    const transfer = await createFileUploadTransfer(db, principal, staging, files, input);
    const first = bytes.subarray(0, 12);
    await appendFileUploadChunk(db, principal, staging, files, transfer.transferId, 0, first);
    await assert.rejects(() => appendFileUploadChunk(db, principal, staging, files, transfer.transferId, 0, Buffer.from('wrong')), code('FILE_CHUNK_REPLAY_CONFLICT'));
    await assert.rejects(() => appendFileUploadChunk(db, principal, staging, files, transfer.transferId, 13, bytes.subarray(13)), code('FILE_CHUNK_OFFSET_MISMATCH'));
    const snapshot = await pg.dumpDataDir('none');
    await pg.close();
    pg = new PGlite({ loadDataDir: snapshot });
    db = adapterFor(pg);
    assert.equal((await getFileUploadTransfer(db, principal, transfer.transferId)).completedBytes, 12);
    assert.equal((await appendFileUploadChunk(db, principal, staging, files, transfer.transferId, 0, first)).duplicate, true);
    const finished = await appendFileUploadChunk(db, principal, staging, files, transfer.transferId, 12, bytes.subarray(12));
    assert.equal(finished.state, 'verified');
    assert.equal(finished.scanState, 'pending');
    assert.equal((await appendFileUploadChunk(db, principal, staging, files, transfer.transferId, 0, first)).duplicate, true);

    const renamed = { ...input, operationId: randomUUID(), displayName: 'second.bin' };
    const second = await createFileUploadTransfer(db, principal, staging, files, renamed);
    assert.equal((await createFileUploadTransfer(db, principal, staging, files, renamed)).transferId, second.transferId);
    await appendFileUploadChunk(db, principal, staging, files, second.transferId, 0, bytes);
    assert.equal((await createFileUploadTransfer(db, principal, staging, files, renamed)).state, 'verified');

    const empty = await createFileUploadTransfer(db, principal, staging, files, {
      operationId: randomUUID(), expectedSha256: hash(Buffer.alloc(0)), expectedBytes: 0, displayName: 'empty.bin'
    });
    assert.equal(empty.state, 'verified');
    const bad = await createFileUploadTransfer(db, principal, staging, files, {
      ...input, operationId: randomUUID(), expectedSha256: hash(Buffer.from('different content'))
    });
    await assert.rejects(() => appendFileUploadChunk(db, principal, staging, files, bad.transferId, 0, bytes), code('FILE_HASH_MISMATCH'));
    assert.equal((await getFileUploadTransfer(db, principal, bad.transferId)).state, 'failed');

    const invoice = (await pg.query("SELECT id FROM invoices WHERE kind='sales' LIMIT 1")).rows[0].id;
    await attachFileLink(db, principal, { operationId: randomUUID(), fileId: finished.fileId, entityType: 'sales_invoice', entityId: invoice, role: 'attachment' });
    await pg.query("UPDATE files SET scan_state='accepted' WHERE id=$1", [finished.fileId]);
    const download = await createFileDownloadTransfer(db, principal, {
      operationId: randomUUID(), fileId: finished.fileId, entityType: 'sales_invoice', entityId: invoice
    });
    const read = (offset, size) => readFileDownloadChunk(db, principal, files, download.transferId, 'sales_invoice', invoice, offset, size);
    const part = await read(0, 10);
    assert.deepEqual(part.bytes, bytes.subarray(0, 10));
    assert.equal((await read(0, 10)).duplicate, true);
    await assert.rejects(() => read(9, 10), code('FILE_CHUNK_OFFSET_MISMATCH'));
    const rest = await read(10, bytes.length);
    assert.deepEqual(Buffer.concat([part.bytes, rest.bytes]), bytes);
    assert.equal(rest.transfer.state, 'verified');
  } finally {
    await pg.close();
  }
});
