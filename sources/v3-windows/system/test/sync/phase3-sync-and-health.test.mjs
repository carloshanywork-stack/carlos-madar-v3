import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { QueuedDownloadManager } from '../../src/sync/queued-downloads-service.mjs';
import { recoverOfflineInvoiceCounter, reconcileOfflineInvoices } from '../../src/finance/offline-invoice-reconciliation.mjs';
import { getSystemHealthCenter } from '../../src/system/health-center-service.mjs';

test('Phase 3 Card 05/08: QueuedDownloadManager supports resume offsets and SHA-256 verification', () => {
  const payload = Buffer.from('MADAR-V3-ENCRYPTED-ATTACHMENT-DATA');
  const sha = createHash('sha256').update(payload).digest('hex');
  const mgr = new QueuedDownloadManager();

  const item = mgr.enqueue({ fileId: 'f1', entityType: 'visit', entityId: 'v1', expectedSha256: sha, totalBytes: payload.length });
  assert.equal(item.state, 'queued');

  mgr.appendChunk(item.downloadId, 0, payload.subarray(0, 10));
  assert.equal(mgr.get(item.downloadId).receivedBytes, 10);

  assert.throws(() => mgr.appendChunk(item.downloadId, 0, payload.subarray(0, 5)), { code: 'DOWNLOAD_OFFSET_MISMATCH' });

  mgr.appendChunk(item.downloadId, 10, payload.subarray(10));
  const done = mgr.complete(item.downloadId);
  assert.equal(done.state, 'completed');
  assert.equal(done.sha256, sha);
  assert.equal(done.bytes.equals(payload), true);
});

test('Phase 3 Card 08: offline invoice counter recovery and reconciliation handle replay and collisions', async () => {
  const mockDb = {
    async query(sql, params) {
      if (sql.includes('FROM number_ranges')) {
        return { rows: [{ max_range_end: '150', max_issued_seq: '142' }] };
      }
      if (sql.includes('FROM sync_receipts')) {
        return { rows: params[0] === 'op-replayed' ? [{ operation_id: 'op-replayed', result_state: 'applied' }] : [] };
      }
      if (sql.includes('FROM invoices')) {
        return { rows: params[0] === 'INV-2026-000142' ? [{ id: 'inv-1', status: 'issued' }] : [] };
      }
      return { rows: [] };
    }
  };

  const counter = await recoverOfflineInvoiceCounter(mockDb, { prefix: 'INV', year: 2026 });
  assert.equal(counter.highestSequence, 150);
  assert.equal(counter.nextSafeSequence, 151);

  const rec = await reconcileOfflineInvoices(mockDb, { userId: 'u1' }, [
    { operationId: 'op-replayed', documentNumber: 'INV-2026-000140' },
    { operationId: 'op-collision', documentNumber: 'INV-2026-000142' },
    { operationId: 'op-new', documentNumber: 'INV-2026-000151' }
  ]);
  assert.equal(rec.outcomes[0].status, 'already_posted');
  assert.equal(rec.outcomes[1].status, 'conflict');
  assert.equal(rec.outcomes[2].status, 'ready_for_posting');
});

test('Phase 3 Card 27: Health Center returns encrypted file, DPAPI key, and backup destination inventory', async () => {
  const mockDb = {
    async query(sql) {
      if (sql.includes('current_database()')) return { rows: [{ database_name: 'madar_v3_app', server_time: new Date().toISOString() }] };
      if (sql.includes('FROM backup_runs GROUP BY')) return { rows: [{ target_kind: 'database', target_label: 'local-backups', last_completed_at: new Date().toISOString(), run_count: 2 }] };
      if (sql.includes('FROM files WHERE scan_state')) return { rows: [{ total_files: 12, total_bytes: '4096', verified_encrypted_files: 12, accepted_files: 10, rejected_files: 0 }] };
      return { rows: [{}] };
    }
  };
  const health = await getSystemHealthCenter(mockDb, { userId: 'admin-1', permissionCodes: ['users.manage'] });
  assert.equal(health.storageInventory.totalFiles, 12);
  assert.equal(health.storageInventory.verifiedEncryptedFiles, 12);
  assert.equal(health.storageInventory.keyProtection.algorithm, 'AES-256-GCM');
  assert.equal(health.storageInventory.backupDestinations.length, 1);
});
