import test from 'node:test';
import assert from 'node:assert/strict';
import { getSystemHealthCenter } from '../../src/system/health-center-service.mjs';

test('health center rejects unauthorized principals', async () => {
  await assert.rejects(
    () => getSystemHealthCenter({ query: async () => ({ rows: [] }) }, { userId: 'u1', permissions: ['visit.create'] }),
    (err) => err.code === 'FORBIDDEN'
  );
});

test('health center reports isolated DB, integrity, and recovery evidence from a synthetic adapter', async () => {
  const db = { query: async (sql) => {
    if (sql.includes('current_database()')) return { rows: [{ database_name: 'synthetic_health_test', server_time: '2026-12-17T12:00:00Z' }] };
    if (sql.includes('madar_v3_local_schema_state')) return { rows: [{ version: 1, fingerprint: 'synthetic', applied_at: '2026-12-17T11:00:00Z' }] };
    if (sql.includes('failed_backups')) return { rows: [{
      failed_backups: 0, active_backups: 0, failed_restore_tests: 0,
      last_successful_restore_test: '2026-12-17T10:00:00Z', active_restore_tests: 0
    }] };
    if (sql.includes('unbalanced_journals')) return { rows: [{ unbalanced_journals: 0, expired_active_sessions: 0, orphan_cards: 0 }] };
    return { rows: [{
      users: 1, devices: 1, clients: 30, areas: 1, machines: 500, maintenance_cycles: 1,
      maintenance_cards: 500, visits: 0, invoices: 150, treasury_entries: 500, workshop_orders: 100,
      sync_operations: 0, pending_conflicts: 0, pending_approvals: 0, open_diagnostics: 0, pending_file_scans: 0
    }] };
  } };
  const report = await getSystemHealthCenter(db, { userId: 'synthetic-admin', permissions: ['users.manage'] });
  assert.equal(report.mode, 'isolated-local-v3');
  assert.equal(report.externalMonitoring, 'disabled');
  assert.equal(report.database.name, 'synthetic_health_test');
  assert.equal(report.counts.clients, 30);
  assert.equal(report.counts.machines, 500);
  assert.equal(report.counts.invoices, 150);
  assert.equal(report.counts.treasury_entries, 500);
  assert.equal(report.counts.workshop_orders, 100);
  assert.equal(report.integrity.unbalanced_journals, 0);
  assert.equal(report.integrity.orphan_cards, 0);
  assert.equal(report.recovery.failed_backups, 0);
  assert.equal(report.checks.find((check) => check.id === 'recovery_readiness')?.status, 'ok');
});
