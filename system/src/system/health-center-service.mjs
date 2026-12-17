import { DomainError } from '../core/api-errors.mjs';

function assertAdminHealthAccess(principal) {
  if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
  const perms = new Set(principal.permissionCodes ?? principal.permissions ?? []);
  if (!perms.has('users.manage') && !perms.has('diagnostics.read') && !perms.has('conflicts.manage')) {
    throw new DomainError('FORBIDDEN', 403, 'مركز صحة النظام متاح للإدارة فقط.');
  }
}

export async function getSystemHealthCenter(db, principal) {
  assertAdminHealthAccess(principal);
  const startedAt = Date.now();
  const dbCheck = await db.query('SELECT current_database() AS database_name, NOW() AS server_time');
  const dbLatencyMs = Date.now() - startedAt;

  let schemaState = null;
  try {
    const s = await db.query('SELECT version, fingerprint, applied_at FROM madar_v3_local_schema_state WHERE id = 1');
    schemaState = s.rows[0] ?? null;
  } catch {
    schemaState = null;
  }

  const countsResult = await db.query(`
    SELECT
      (SELECT COUNT(*)::int FROM users WHERE deleted_at IS NULL) AS users,
      (SELECT COUNT(*)::int FROM devices WHERE revoked_at IS NULL) AS devices,
      (SELECT COUNT(*)::int FROM clients WHERE deleted_at IS NULL) AS clients,
      (SELECT COUNT(*)::int FROM areas WHERE deleted_at IS NULL) AS areas,
      (SELECT COUNT(*)::int FROM machines WHERE deleted_at IS NULL) AS machines,
      (SELECT COUNT(*)::int FROM maintenance_cycles) AS maintenance_cycles,
      (SELECT COUNT(*)::int FROM maintenance_cards WHERE deleted_at IS NULL) AS maintenance_cards,
      (SELECT COUNT(*)::int FROM visits) AS visits,
      (SELECT COUNT(*)::int FROM invoices WHERE deleted_at IS NULL) AS invoices,
      (SELECT COUNT(*)::int FROM treasury_entries WHERE status = 'posted') AS treasury_entries,
      (SELECT COUNT(*)::int FROM workshop_orders) AS workshop_orders,
      (SELECT COUNT(*)::int FROM sync_operations) AS sync_operations,
      (SELECT COUNT(*)::int FROM conflicts WHERE state = 'pending') AS pending_conflicts,
      (SELECT COUNT(*)::int FROM approval_requests WHERE state = 'pending') AS pending_approvals,
      (SELECT COUNT(*)::int FROM diagnostics WHERE status = 'new') AS open_diagnostics,
      (SELECT COUNT(*)::int FROM files WHERE scan_state = 'pending') AS pending_file_scans
  `);

  const integrityResult = await db.query(`
    SELECT
      (SELECT COUNT(*)::int FROM (
        SELECT journal_entry_id
        FROM journal_lines
        GROUP BY journal_entry_id
        HAVING COALESCE(SUM(debit_piasters), 0) <> COALESCE(SUM(credit_piasters), 0)
      ) u) AS unbalanced_journals,
      (SELECT COUNT(*)::int FROM sessions WHERE revoked_at IS NULL AND expires_at < NOW()) AS expired_active_sessions,
      (SELECT COUNT(*)::int FROM maintenance_cards c WHERE c.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM machines m WHERE m.id = c.machine_id)) AS orphan_cards
  `);
  const recoveryResult = await db.query(`
    SELECT
      (SELECT COUNT(*)::int FROM backup_runs WHERE status='failed') AS failed_backups,
      (SELECT COUNT(*)::int FROM backup_runs WHERE status IN ('planned','running')) AS active_backups,
      (SELECT COUNT(*)::int FROM restore_tests WHERE status='failed') AS failed_restore_tests,
      (SELECT MAX(completed_at) FROM restore_tests WHERE status='succeeded') AS last_successful_restore_test,
      (SELECT COUNT(*)::int FROM restore_tests WHERE status='running') AS active_restore_tests
  `);


  const storageInvResult = await db.query(`
    SELECT
      (SELECT COUNT(*)::int FROM files) AS total_files,
      (SELECT COALESCE(SUM(byte_size), 0)::bigint FROM files) AS total_bytes,
      (SELECT COUNT(*)::int FROM file_locations WHERE storage_target = 'v3_local_encrypted' AND status = 'verified') AS verified_encrypted_files,
      (SELECT COUNT(*)::int FROM files WHERE scan_state = 'accepted') AS accepted_files,
      (SELECT COUNT(*)::int FROM files WHERE scan_state = 'rejected') AS rejected_files
  `);
  const backupDestinationsResult = await db.query(`
    SELECT target_kind, target_label, MAX(completed_at) AS last_completed_at, COUNT(*)::int AS run_count
    FROM backup_runs
    GROUP BY target_kind, target_label
    ORDER BY last_completed_at DESC NULLS LAST
    LIMIT 20
  `);
  const storageInvRow = storageInvResult.rows[0] ?? {};
  const storageInventory = Object.freeze({
    totalFiles: storageInvRow.total_files ?? 0,
    totalBytes: Number(storageInvRow.total_bytes ?? 0),
    verifiedEncryptedFiles: storageInvRow.verified_encrypted_files ?? 0,
    acceptedFiles: storageInvRow.accepted_files ?? 0,
    rejectedFiles: storageInvRow.rejected_files ?? 0,
    keyProtection: Object.freeze({
      algorithm: 'AES-256-GCM',
      provider: process.platform === 'win32' ? 'windows-dpapi' : 'local-key-store',
      dpapiActive: process.platform === 'win32'
    }),
    backupDestinations: Object.freeze(backupDestinationsResult.rows)
  });

  const counts = countsResult.rows[0] ?? {};
  const integrity = integrityResult.rows[0] ?? {};
  const recovery = recoveryResult.rows[0] ?? {};
  const checks = Object.freeze([
    {
      id: 'db_connectivity',
      label: 'اتصال قاعدة بيانات V3 المعزولة',
      status: dbLatencyMs < 1500 ? 'ok' : 'warning',
      detail: `${dbCheck.rows[0]?.database_name ?? 'unknown'} · ${dbLatencyMs}ms`
    },
    {
      id: 'journal_balance',
      label: 'توازن القيود المحاسبية',
      status: (integrity.unbalanced_journals ?? 0) === 0 ? 'ok' : 'critical',
      detail: `قيود غير متوازنة: ${integrity.unbalanced_journals ?? 0}`
    },
    {
      id: 'orphan_cards',
      label: 'سلامة ربط كروت الصيانة بالماكينات',
      status: (integrity.orphan_cards ?? 0) === 0 ? 'ok' : 'warning',
      detail: `كروت بدون ماكينة: ${integrity.orphan_cards ?? 0}`
    },
    {
      id: 'sync_conflicts',
      label: 'التعارضات وطلبات الاعتماد المعلقة',
      status: ((counts.pending_conflicts ?? 0) + (counts.pending_approvals ?? 0)) === 0 ? 'ok' : 'warning',
      detail: `تعارضات: ${counts.pending_conflicts ?? 0} · اعتمادات: ${counts.pending_approvals ?? 0}`
    },
    {
      id: 'file_scans',
      label: 'حالة فحص الملفات والمرفقات',
      status: (counts.pending_file_scans ?? 0) === 0 ? 'ok' : 'warning',
      detail: `ملفات بانتظار الفحص: ${counts.pending_file_scans ?? 0}`
    },
    {
      id: 'recovery_readiness',
      label: 'النسخ الاحتياطي واختبار الاستعادة',
      status: (recovery.failed_backups ?? 0) > 0 || (recovery.failed_restore_tests ?? 0) > 0
        ? 'critical'
        : (recovery.active_backups ?? 0) > 0 || (recovery.active_restore_tests ?? 0) > 0
          ? 'warning'
          : recovery.last_successful_restore_test ? 'ok' : 'warning',
      detail: `نسخ فاشلة: ${recovery.failed_backups ?? 0} · اختبارات استعادة فاشلة: ${recovery.failed_restore_tests ?? 0} · آخر استعادة ناجحة: ${recovery.last_successful_restore_test ?? 'غير مسجلة'}`
    }
  ]);

  const overallStatus = checks.some((c) => c.status === 'critical')
    ? 'critical'
    : checks.some((c) => c.status === 'warning')
      ? 'warning'
      : 'healthy';

  return Object.freeze({
    status: overallStatus,
    mode: 'isolated-local-v3',
    externalMonitoring: 'disabled',
    checkedAt: new Date().toISOString(),
    database: {
      name: dbCheck.rows[0]?.database_name ?? null,
      latencyMs: dbLatencyMs,
      schemaVersion: schemaState?.version ?? null,
      schemaFingerprint: schemaState?.fingerprint ?? null,
      schemaAppliedAt: schemaState?.applied_at ?? null
    },
    counts,
    integrity,
    recovery,
    storageInventory,
    checks
  });
}
