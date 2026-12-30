import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createSession, resolveBearerPrincipal, revokeCurrentSession } from '../../src/auth/sessions.mjs';
import { DomainError } from '../../src/core/api-errors.mjs';
import { listAuditEvents } from '../../src/auth/audit-service.mjs';
import { getOperationReceipt } from '../../src/sync/operation-receipt-service.mjs';
import { pullOperationOutcomes, pullSharedEntitySnapshots } from '../../src/sync/change-feed-service.mjs';
import { createV3OperationDispatcher } from '../../src/sync/v3-operation-dispatcher.mjs';
import { listMaintenanceDirectory } from '../../src/maintenance/directory-query-service.mjs';
import { listAssignedMaintenanceWork } from '../../src/maintenance/assigned-work-service.mjs';
import { listMachineIdentityHistory } from '../../src/maintenance/machine-history-service.mjs';
import {
  createMonthlyMaintenanceCycle,
  listMaintenanceCycleReferences,
  listMonthlyMaintenanceCycles,
  publishMaintenanceArea
} from '../../src/maintenance/cycle-service.mjs';
import { createMaintenanceReportVersion, getMaintenanceReportVersion, getMaintenanceReportCandidates, listMaintenanceReportClients, listMaintenanceReportVersions } from '../../src/maintenance/report-version-service.mjs';
import { buildMaintenanceDocx, prepareMaintenanceReportPhotos, renderMaintenanceReportPhotoThumbnail, renderMaintenanceReportPdf, renderMaintenanceReportPowerpoint } from '../../src/maintenance/report-document-service.mjs';
import { importTripZip, linkUnmatchedFolder, listUnmatchedFolders } from '../../src/maintenance/trip-folder-service.mjs';
import { buildMaintenanceAnalysisWorkbook, getAreaAnalysis, getAreaNotes, getMachineNoteHistory, getMaintenanceAnalysisRecords } from '../../src/maintenance/area-analysis-service.mjs';
import { applyMachineImport, previewMachineImport } from '../../src/maintenance/machine-import-service.mjs';
import { listDutyGpsPlayback } from '../../src/maintenance/gps-session-service.mjs';
import { proposeRemainingMaintenanceRoute } from '../../src/maintenance/route-proposal-service.mjs';
import { getInventoryOverview, getOffcutCandidates } from '../../src/finance/inventory-query-service.mjs';
import { generateOffcutBarcode } from '../../src/finance/offcut-barcode.mjs';
import { approveStockCountAdjustment, createStockCountSession, listStockCounts } from '../../src/finance/stock-count-service.mjs';
import { getMonthlyTargetAchievement, listBusinessTargets, upsertBusinessTarget } from '../../src/finance/business-targets-service.mjs';
import { listWorkshopServiceExpenses, recordWorkshopServiceExpense } from '../../src/finance/workshop-service-expenses-service.mjs';
import { calculateWorkshopPriceForAdmin, estimatePackagingForAdmin, previewQuoteReferenceChangesForAdmin, saveWorkshopQuotePricingForAdmin } from '../../src/workshop/pricing-service.mjs';
import { proposeWorkshopCutPlan } from '../../src/workshop/cut-plan-service.mjs';
import { calculateProfileCutPlan } from '../../src/workshop/profile-cut-planner.mjs';
import { getWorkshopCostComparison } from '../../src/workshop/cost-comparison-service.mjs';
import { listJobTemplates, saveJobTemplate } from '../../src/workshop/job-templates-service.mjs';
import { dispatchN8nWebhookEvent, getN8nWebhookStatus } from '../../src/operations/n8n-webhook-service.mjs';
import { listRepCustodyBalances, listSupportIncidentReports } from '../../src/operations/custody-and-support-service.mjs';
import { listWorkerOrders } from '../../src/workshop/work-order-service.mjs';
import { listQuotationsOverview } from '../../src/workshop/quotation-approval-service.mjs';
import { listPayrollOverview } from '../../src/payroll/payroll-query-service.mjs';
import {
  exportPayrollCostCenterExcel,
  exportPayrollPayslipExcel,
  exportPayrollRunExcel,
  getPayrollCostCenterReport,
  getPayrollEmployeeFile,
  getPayrollPayslip,
  getPayrollRunReport,
  renderPayrollCostCenterPdf,
  renderPayrollPayslipPdf,
  renderPayrollRunPdf
} from '../../src/payroll/payroll-admin-service.mjs';
import { createFirstAdmin, getFirstAdminSetupStatus } from '../../src/auth/first-admin-setup.mjs';
import { changeAdminUserStatus, createAdminUser, listAdminDevices, listAdminUsers, listLinkableEmployees } from '../../src/auth/admin-access-service.mjs';
import { decideAdminConflict, listAdminConflicts } from '../../src/sync/conflict-review-service.mjs';
import { decideAdminApproval, listAdminApprovals } from '../../src/sync/approval-review-service.mjs';
import {
  appendFileUploadChunk,
  completeFileUploadTransfer,
  createFileDownloadTransfer,
  createFileUploadTransfer,
  getFileDownloadTransfer,
  getFileUploadTransfer,
  readFileDownloadChunk
} from '../../src/files/file-transfer-service.mjs';
import {
  attachFileLink,
  detachFileLink,
  listFileIntegrityIssues,
  listFileLinks,
  listQuarantinedFileBlobs,
  previewOrphanFileBlobs,
  previewUnlinkedFileRecords,
  previewDeletedFileLinks,
  quarantineOrphanFileBlob,
  restoreQuarantinedFileBlob,
  restoreFileLink
} from '../../src/files/file-link-service.mjs';
import {
  listPendingFileContentReviews,
  reviewPendingFileContent
} from '../../src/files/file-content-review-service.mjs';
import { listCustomerSalesStatement, listOverdueSalesInvoices, listSalesClients } from '../../src/finance/sales-invoice-service.mjs';
import { getFinanceProfitabilityReport, listFinanceReportSnapshots } from '../../src/finance/finance-report-service.mjs';
import {
  getSalesInvoiceDocument, recordManualInvoiceResend,
  listSalesInvoiceVersions, renderCustomerSalesStatementPdf, renderSalesInvoicePdf
} from '../../src/finance/invoice-document-service.mjs';
import { getSystemHealthCenter } from '../../src/system/health-center-service.mjs';
import { renderQuotationPdf } from '../../src/workshop/quotation-document-service.mjs';
import { createEmergencyCoordinatorRuntime } from '../../src/sync/emergency-coordinator.mjs';
import {
  addClientBranch,
  addClientPhone,
  changeClientPrimaryPhone,
  getClientUnifiedProfile,
  listClientPhoneHistory,
  mergeClients,
  quickCreateClient,
  reviewDuplicateLegacyPhones
} from '../../src/maintenance/client-master-service.mjs';
import { calculateExactSheetGrid, calculateWorkshopPriceV2, compareCuttingPlansV2 } from '../../src/workshop/owner-policy-v2.mjs';
import { calculateUnifiedQuote } from '../../src/workshop/unified-pricing-engine.mjs';
import { resolveWorkshopOverheadBasis } from '../../src/workshop/overhead-basis-service.mjs';
import { getPricingPolicy, applyPricingPolicy } from '../../src/workshop/pricing-policy-service.mjs';
import { executeGlobalSearch } from '../../src/dashboard/global-search-service.mjs';
import { getV5WorkflowsOverview } from '../../src/finance/v5-persistence-service.mjs';
import { parseAttendanceXlsxBuffer } from '../../src/payroll/xlsx-attendance-parser.mjs';
import { getDashboardOverview, getTreasuryOverview, listSalesInvoicesOverview, listWorkshopExtraCosts, listWorkshopOrdersAdmin } from '../../src/dashboard/overview-query-service.mjs';
import {
  activateDashboardLayout,
  deleteDashboardLayout,
  duplicateDashboardLayout,
  getCommandCenterSummary,
  listDashboardLayouts,
  listDecisionRules,
  resetDashboardLayouts,
  saveDashboardLayout,
  saveDecisionRule
} from '../../src/dashboard/command-center-service.mjs';
import {
  listMaintenanceCatalog,
  saveCardPublicNote,
  saveCardReasons,
  saveReason,
  upsertActionType,
  upsertReasonCategory
} from '../../src/maintenance/maintenance-catalog-service.mjs';
import {
  approveAllSupervisorVisits,
  decideLocationCorrection,
  exportApprovedVisitsExcel,
  getSupervisorMapStatus,
  getSupervisorMapTile,
  getSupervisorQaQueue,
  getSupervisorRadarOverview,
  getSupervisorRepRoute,
  listLocationConfirmations,
  reviewCardPhoto,
  reviewSupervisorVisit
} from '../../src/maintenance/supervisor-radar-service.mjs';
import {
  getSupervisorRadar, getGeneralLedgerOverview, getPurchasesOverview, getAttendanceOverview,
  getTechnicianWorkspace, getPhotoReviewOverview, reviewVisitDecision, decideMachineChangeRequest,
  getArchiveAndEmployeesOverview, getNotificationsOverview, markNotificationRead,
  getSystemSettingsOverview, upsertSystemSetting, getCutPlanTemplatesOverview,
  getMaintenanceOrderDetail, reorderOrderPhotos
} from '../../src/dashboard/v2-screens-service.mjs';
import {
  changeAdminDiagnosticStatus,
  importAdminDiagnostic,
  listAdminDiagnostics
} from '../../src/diagnostics/admin-diagnostics-service.mjs';
import {
  changeAdminReleaseStatus,
  createAdminRelease,
  listAdminReleases
} from '../../src/system/release-management-service.mjs';

async function readVerifiedReportPhoto(tx, fileStore, photo) {
  if (!fileStore || typeof fileStore.get !== 'function') {
    throw new DomainError('REPORT_PHOTO_STORE_UNAVAILABLE', 503, 'مخزن صور V3 المحلي غير متاح لعرض الصورة.');
  }
  const relativeKey = `${String(photo.sha256).slice(0, 2)}/${photo.sha256}.m3f`;
  const result = await tx.query(`
    SELECT f.sha256, f.byte_size, f.mime_type, l.role
    FROM files f
    JOIN file_links l ON l.file_id=f.id AND l.entity_type=$5 AND l.entity_id=$6 AND l.role=$7 AND l.deleted_at IS NULL
    JOIN file_locations fl ON fl.file_id=f.id AND fl.storage_target='v3_local_encrypted'
      AND fl.relative_key=$8 AND fl.status='verified' AND fl.verified_sha256=f.sha256
    WHERE f.id=$1 AND f.sha256=$2 AND f.byte_size=$3 AND f.mime_type=$4 AND f.scan_state='accepted'
    ORDER BY l.created_at, l.id, fl.verified_at DESC LIMIT 1
    FOR SHARE OF f, l, fl
  `, [photo.fileId, photo.sha256, photo.byteSize, photo.mimeType, photo.sourceType, photo.sourceId, photo.role, relativeKey]);
  const row = result.rows[0];
  if (!row || !/^[0-9a-f]{64}$/.test(row.sha256 ?? '') || Number(row.byte_size) !== photo.byteSize
      || row.mime_type !== photo.mimeType || row.role !== photo.role) {
    throw new DomainError('REPORT_PHOTO_NOT_READY', 409, 'الصورة لم تعد مقبولة أو لم يعد لها ربط وموقع تخزين متحقق في V3.');
  }
  const bytes = await fileStore.get(relativeKey, { sha256: row.sha256, byteSize: Number(row.byte_size) });
  if (!bytes || bytes.length !== photo.byteSize || createHash('sha256').update(bytes).digest('hex') !== photo.sha256) {
    throw new DomainError('REPORT_PHOTO_INTEGRITY_FAILED', 422, 'تعذر مطابقة بصمة الصورة بمحتواها المحلي.');
  }
  return Object.freeze({ bytes, mimeType: row.mime_type });
}

function maintenanceCycleActor(principal, entityType, operationId, entityId) {
  if (!principal || principal.role !== 'admin' || !Array.isArray(principal.permissionCodes)
      || !principal.permissionCodes.includes('maintenance.manage')) {
    throw new DomainError('FORBIDDEN', 403, 'إدارة دورات الصيانة متاحة للأدمن ذي صلاحية الصيانة فقط.');
  }
  return {
    role: principal.role,
    requiredPermission: 'maintenance.manage',
    entityType,
    userId: principal.userId,
    operationId,
    entityId
  };
}

export function resolveDeviceApprovalCode(env = process.env) {
  const mode = String(env?.MADAR_V3_MODE || 'local-test').trim();
  const configured = String(env?.MADAR_DEVICE_APPROVAL_CODE || '').trim();
  if (mode === 'local-test') {
    return configured || '8563';
  }
  if (!configured || !/^\d{6,}$/.test(configured)) {
    throw new DomainError('AUTH_NOT_CONFIGURED', 503, 'كود اعتماد الأجهزة غير مهيأ على الخادم.');
  }
  return configured;
}

export function matchesDeviceApprovalCode(provided, expected) {
  const expectedText = String(expected ?? '');
  if (!expectedText) return false;
  const left = createHash('sha256').update(String(provided ?? '').trim(), 'utf8').digest();
  const right = createHash('sha256').update(expectedText.trim(), 'utf8').digest();
  return timingSafeEqual(left, right);
}

export function createV3ApiIntegrations(db, { fileStore = null, transferStagingStore = null, contentScanner = null, env = process.env } = {}) {
  if (!db || typeof db.query !== 'function' || typeof db.transaction !== 'function') {
    throw new TypeError('V3 API integrations require an explicitly injected database adapter');
  }
  const dispatchOperations = createV3OperationDispatcher(db);
  const emergencyRuntime = createEmergencyCoordinatorRuntime();
  const fileApi = fileStore && transferStagingStore ? {
    createFileUploadTransfer: (principal, input) => createFileUploadTransfer(db, principal, transferStagingStore, fileStore, input),
    getFileUploadTransfer: (principal, transferId) => getFileUploadTransfer(db, principal, transferId),
    appendFileUploadChunk: (principal, transferId, offset, bytes) => appendFileUploadChunk(db, principal, transferStagingStore, fileStore, transferId, offset, bytes),
    completeFileUploadTransfer: (principal, transferId) => completeFileUploadTransfer(db, principal, transferStagingStore, fileStore, transferId),
    createFileDownloadTransfer: (principal, input) => createFileDownloadTransfer(db, principal, input),
    getFileDownloadTransfer: (principal, transferId, entityType, entityId) => getFileDownloadTransfer(db, principal, transferId, entityType, entityId),
    readFileDownloadChunk: (principal, transferId, entityType, entityId, offset, size) => readFileDownloadChunk(db, principal, fileStore, transferId, entityType, entityId, offset, size),
    attachFileLink: (principal, input) => attachFileLink(db, principal, input),
    listFileLinks: (principal, entityType, entityId) => listFileLinks(db, principal, entityType, entityId),
    detachFileLink: (principal, linkId, operationId) => detachFileLink(db, principal, linkId, operationId),
    previewDeletedFileLinks: (principal, limit) => previewDeletedFileLinks(db, principal, fileStore, limit),
    restoreFileLink: (principal, linkId, operationId) => restoreFileLink(db, principal, fileStore, linkId, operationId),
    listFileIntegrityIssues: (principal, limit) => listFileIntegrityIssues(db, principal, fileStore, limit)
  } : {};
  async function exportMaintenanceReport(principal, reportVersionId, format) {
    const report = await getMaintenanceReportVersion(db, principal, reportVersionId);
    if (!['pdf', 'powerpoint', 'docx'].includes(format)) throw new DomainError('REPORT_FORMAT_INVALID', 400, 'صيغة تصدير التقرير غير صالحة.');
    if (report.reportKind !== format) throw new DomainError('REPORT_FORMAT_MISMATCH', 409, 'صيغة التصدير لازم تطابق نوع النسخة المحفوظة.');
    const snapshot = format === 'pdf'
      ? report.snapshot?.pdfSnapshot
      : format === 'docx'
        ? report.snapshot?.docxSnapshot
        : report.snapshot?.powerpointSnapshot;
    if (!snapshot || snapshot.reportKind !== format) throw new DomainError('REPORT_SNAPSHOT_INVALID', 422, 'محتوى نسخة التقرير غير مكتمل أو نوعه غير مطابق.');
    const photos = (snapshot.areas ?? []).flatMap((area) => (area.cards ?? []).flatMap((card) => card.photos ?? []));
    if (photos.length && (!fileStore || typeof fileStore.get !== 'function')) {
      throw new DomainError('REPORT_PHOTO_STORE_UNAVAILABLE', 503, 'مخزن صور V3 المحلي غير متاح لتصدير التقرير.');
    }
    const preparedPhotos = photos.length ? await db.transaction(async (tx) => prepareMaintenanceReportPhotos(snapshot, async (photo) => {
      const result = await readVerifiedReportPhoto(tx, fileStore, photo);
      return result.bytes;
    })) : new Map();
    const bytes = format === 'pdf'
      ? await renderMaintenanceReportPdf(snapshot, preparedPhotos)
      : format === 'docx'
        ? await buildMaintenanceDocx(snapshot, preparedPhotos)
        : await renderMaintenanceReportPowerpoint(snapshot, preparedPhotos);
    return Object.freeze({ bytes, reportKind: format, month: report.month, version: report.version });
  }
  async function getMaintenanceReportPhotoPreview(principal, clientId, month, fileId, sourceType, sourceId) {
    const candidates = await getMaintenanceReportCandidates(db, principal, clientId, month);
    const photo = candidates.cards.flatMap((card) => card.photos).find((item) => item.fileId === fileId
      && item.sourceType === sourceType && item.sourceId === sourceId);
    if (!photo) throw new DomainError('REPORT_PHOTO_NOT_FOUND', 404, 'الصورة مش من الاختيارات المؤهلة للشهر ده.');
    const result = await db.transaction((tx) => readVerifiedReportPhoto(tx, fileStore, photo));
    return renderMaintenanceReportPhotoThumbnail(result.bytes);
  }
  return Object.freeze({
    createSession: (input) => createSession(db, input),
    approveDeviceByCode: async (input) => {
      const expectedCode = resolveDeviceApprovalCode(env);
      if (!matchesDeviceApprovalCode(input?.approvalCode, expectedCode)) {
        throw new DomainError('INVALID_DEVICE_APPROVAL_CODE', 403, 'كود اعتماد الجهاز غير صحيح.');
      }
      const loginKey = String(input?.login || '').normalize('NFKC').trim().toLocaleLowerCase('en');
      const devId = String(input?.deviceId || '').trim();
      const appCode = input?.appCode || 'web';
      const platform = input?.platform || 'web';
      if (!loginKey || !devId) throw new DomainError('INVALID_DEVICE_APPROVAL', 400, 'بيانات اعتماد الجهاز غير مكتملة.');
      // Verify password and role/app authorization via createSession first (returns device_pending or authenticated).
      const check = await createSession(db, {
        login: input.login,
        password: input.password,
        appCode,
        platform,
        installationId: input.installationId
      });
      if (check.status === 'authenticated') return check;
      if (check.status !== 'device_pending' || check.deviceId !== devId) {
        throw new DomainError('DEVICE_NOT_PENDING', 409, 'الجهاز غير متاح للاعتماد بهذا الكود.');
      }
      await db.transaction(async (tx) => {
        const userRes = await tx.query('SELECT id FROM users WHERE login_key = $1 AND deleted_at IS NULL', [loginKey]);
        if (userRes.rows.length === 0) throw new DomainError('LOGIN_REJECTED', 401, 'بيانات الدخول غير صحيحة.');
        const uid = userRes.rows[0].id;
        const approved = await tx.query(`
          UPDATE devices SET status = 'approved', approved_by = $2, approved_at = NOW(), version = version + 1
          WHERE id = $1 AND owner_user_id = $2 AND app_code = $3 AND status = 'pending'
          RETURNING id
        `, [devId, uid, appCode]);
        if (approved.rows.length !== 1) {
          throw new DomainError('DEVICE_NOT_PENDING', 409, 'الجهاز غير متاح للاعتماد بهذا الكود.');
        }
        await tx.query(`
          INSERT INTO audit_log (id, actor_id, device_id, action, entity_type, entity_id, occurred_at, after_data)
          VALUES (gen_random_uuid(), $1, $2, 'device.approved_by_code', 'device', $2, NOW(), '{"method":"pin_code"}'::jsonb)
        `, [uid, devId]);
      });
      return createSession(db, {
        login: input.login,
        password: input.password,
        appCode,
        platform,
        installationId: input.installationId
      });
    },
    getFirstAdminSetupStatus: () => getFirstAdminSetupStatus(db),
    createFirstAdmin: (input) => createFirstAdmin(db, input),
    listAdminUsers: (principal, filters) => listAdminUsers(db, principal, filters),
    listLinkableEmployees: (principal, filters) => listLinkableEmployees(db, principal, filters),
    createAdminUser: (principal, input) => createAdminUser(db, principal, input),
    changeAdminUserStatus: (principal, userId, input) => changeAdminUserStatus(db, principal, userId, input),
    listAdminDevices: (principal, filters) => listAdminDevices(db, principal, filters),
    listAdminConflicts: (principal, filters) => listAdminConflicts(db, principal, filters),
    decideAdminConflict: (principal, conflictId, input) => decideAdminConflict(db, principal, conflictId, input),
    listAdminApprovals: (principal, filters) => listAdminApprovals(db, principal, filters),
    decideAdminApproval: (principal, approvalId, input) => decideAdminApproval(db, principal, approvalId, input),
    resolvePrincipal: (request) => resolveBearerPrincipal(db, request),
    revokeSession: (principal) => revokeCurrentSession(db, principal),
    listAuditEvents: (principal, filters) => listAuditEvents(db, principal, filters),
    importAdminDiagnostic: (principal, input) => importAdminDiagnostic(db, principal, input),
    listAdminDiagnostics: (principal, filters) => listAdminDiagnostics(db, principal, filters),
    changeAdminDiagnosticStatus: (principal, diagnosticId, input) => changeAdminDiagnosticStatus(db, principal, diagnosticId, input),
    listAdminReleases: (principal, filters) => listAdminReleases(db, principal, filters),
    createAdminRelease: (principal, input) => createAdminRelease(db, principal, input),
    changeAdminReleaseStatus: (principal, releaseId, input) => changeAdminReleaseStatus(db, principal, releaseId, input),
    getOperationReceipt: (principal, operationId) => getOperationReceipt(db, principal, operationId),
    pullOperationOutcomes: (principal, filters) => pullOperationOutcomes(db, principal, filters),
    pullSharedEntitySnapshots: (principal, filters) => pullSharedEntitySnapshots(db, principal, filters),
    listMaintenanceDirectory: (principal, filters) => listMaintenanceDirectory(db, principal, filters),
    listAssignedMaintenanceWork: (principal, filters) => listAssignedMaintenanceWork(db, principal, filters),
    listMachineIdentityHistory: (principal, machineId, filters) => listMachineIdentityHistory(db, principal, machineId, filters),
    createMonthlyMaintenanceCycle: (principal, input) => createMonthlyMaintenanceCycle(db, {
      ...maintenanceCycleActor(principal, 'maintenance_cycle', input?.operationId, input?.cycleId)
    }, input),
    listMonthlyMaintenanceCycles: (principal, limit) => listMonthlyMaintenanceCycles(db, principal, limit),
    listMaintenanceCycleReferences: (principal) => listMaintenanceCycleReferences(db, principal),
    publishMaintenanceArea: (principal, cycleId, input) => publishMaintenanceArea(db, maintenanceCycleActor(
      principal, 'maintenance_order', input?.operationId, input?.orderId ?? randomUUID()
    ), { ...input, cycleId }),
    createMaintenanceReportVersion: (principal, input) => createMaintenanceReportVersion(db, principal, input),
    getMaintenanceReportVersion: (principal, reportVersionId) => getMaintenanceReportVersion(db, principal, reportVersionId),
    listMaintenanceReportClients: (principal) => listMaintenanceReportClients(db, principal),
    getMaintenanceReportCandidates: (principal, clientId, month) => getMaintenanceReportCandidates(db, principal, clientId, month),
    getMaintenanceReportPhotoPreview,
    listMaintenanceReportVersions: (principal, clientId, month, reportKind) => listMaintenanceReportVersions(db, principal, clientId, month, reportKind),
    exportMaintenanceReport,
    importTripZip: (principal, input) => importTripZip(db, fileStore, principal, input),
    listUnmatchedFolders: (principal, orderId) => listUnmatchedFolders(db, principal, orderId),
    linkUnmatchedFolder: (principal, folderId, input) => linkUnmatchedFolder(db, principal, folderId, input),
    getAreaAnalysis: (principal, filters) => getAreaAnalysis(db, principal, filters),
    getAreaNotes: (principal, filters) => getAreaNotes(db, principal, filters),
    getMachineNoteHistory: (principal, machineId) => getMachineNoteHistory(db, principal, machineId),
    getMaintenanceAnalysisRecords: (principal, filters) => getMaintenanceAnalysisRecords(db, principal, filters),
    buildMaintenanceAnalysisWorkbook: (principal, filters) => buildMaintenanceAnalysisWorkbook(db, principal, filters),
    previewMachineImport: (principal, input) => previewMachineImport(db, principal, input),
    applyMachineImport: (principal, input) => applyMachineImport(db, principal, input),
    listDutyGpsPlayback: (principal, filters) => listDutyGpsPlayback(db, principal, filters),
    proposeRemainingMaintenanceRoute: (principal, dutySessionId) => proposeRemainingMaintenanceRoute(db, principal, dutySessionId),
    getInventoryOverview: (principal) => getInventoryOverview(db, principal),
    getOffcutCandidates: (principal, filters) => getOffcutCandidates(db, principal, filters),
    calculateWorkshopPrice: (principal, input) => calculateWorkshopPriceForAdmin(principal, input),
    estimatePackaging: (principal, input) => estimatePackagingForAdmin(principal, input),
    saveWorkshopQuotePricing: (principal, input) => saveWorkshopQuotePricingForAdmin(db, principal, input),
    previewQuoteReferenceChanges: (principal, quotationId) => previewQuoteReferenceChangesForAdmin(db, principal, quotationId),
    proposeWorkshopCutPlan: (principal, input) => proposeWorkshopCutPlan(db, principal, input),
    listCustomerSalesStatement: (principal, clientId) => listCustomerSalesStatement(db, principal, clientId),
    renderCustomerSalesStatementPdf: (principal, clientId) => renderCustomerSalesStatementPdf(db, principal, clientId),
    listOverdueSalesInvoices: (principal, filters) => listOverdueSalesInvoices(db, principal, filters),
    listSalesClients: (principal) => listSalesClients(db, principal),
    getFinanceProfitabilityReport: (principal, filters) => getFinanceProfitabilityReport(db, principal, filters),
    listFinanceReportSnapshots: (principal) => listFinanceReportSnapshots(db, principal),
    renderSalesInvoicePdf: (principal, invoiceId, version) => renderSalesInvoicePdf(db, principal, invoiceId, version),
    getSalesInvoiceDocument: (principal, invoiceId, version) => getSalesInvoiceDocument(db, principal, invoiceId, version),
    listSalesInvoiceVersions: (principal, invoiceId) => listSalesInvoiceVersions(db, principal, invoiceId),
    recordManualInvoiceResend: (principal, invoiceId) => recordManualInvoiceResend(db, principal, invoiceId),
    listWorkshopExtraCosts: (principal, filters) => listWorkshopExtraCosts(db, principal, filters),
    listWorkerOrders: (principal) => listWorkerOrders(db, principal),
    listWorkshopOrdersAdmin: (principal, filters) => listWorkshopOrdersAdmin(db, principal, filters),
    calculateExactSheetGridV2: (principal, input) => {
      const perms = new Set(principal?.permissionCodes ?? []);
      if (!perms.has('workshop.production') && !perms.has('finance.manage') && !perms.has('users.manage')) {
        throw new DomainError('FORBIDDEN', 403, 'حاسبة الرص متاحة لإدارة الورشة والمالك فقط.');
      }
      const canSeeFinance = principal.role === 'admin' && (perms.has('finance.manage') || perms.has('users.manage'));
      const res = calculateExactSheetGrid(canSeeFinance ? input : { ...input, sheetUnitCostPiasters: 0 });
      if (canSeeFinance) return res;
      const { materialChargePiasters: _hidden, ...safe } = res;
      return Object.freeze(safe);
    },
    calculateWorkshopPriceV2: (principal, input) => {
      const perms = new Set(principal?.permissionCodes ?? []);
      if (principal?.role !== 'admin' || (!perms.has('finance.manage') && !perms.has('users.manage'))) {
        throw new DomainError('FORBIDDEN', 403, 'محرك التسعير V2 متاح للمالك والإدارة المالية فقط.');
      }
      return calculateWorkshopPriceV2(input);
    },
    compareCuttingPlansV2: (principal, input) => {
      const perms = new Set(principal?.permissionCodes ?? []);
      if (principal?.role !== 'admin' || (!perms.has('finance.manage') && !perms.has('users.manage'))) {
        throw new DomainError('FORBIDDEN', 403, 'مقارنة خطط الصرف والتكلفة متاحة للمالك والإدارة المالية فقط.');
      }
      return compareCuttingPlansV2(input?.plans);
    },
    calculateUnifiedQuote: async (principal, input) => {
      const perms = new Set(principal?.permissionCodes ?? []);
      if (principal?.role !== 'admin' || (!perms.has('finance.manage') && !perms.has('users.manage'))) {
        throw new DomainError('FORBIDDEN', 403, 'محرك التسعير الموحد متاح للمالك والإدارة المالية فقط.');
      }
      return calculateUnifiedQuote(await resolveWorkshopOverheadBasis(db,applyPricingPolicy(input, await getPricingPolicy(db))));
    },
    globalSearch: (principal, query, options) => executeGlobalSearch(db, principal, query, options),
    getV5WorkflowsOverview: (principal) => getV5WorkflowsOverview(db, principal),
    parseAttendanceXlsx: async (principal, input) => {
      if (!principal || principal.role !== 'admin') throw new DomainError('FORBIDDEN', 403, 'استيراد Excel متاح للأدمن فقط.');
      const b64 = String(input?.base64 ?? '').trim();
      if (!b64) throw new DomainError('XLSX_EMPTY', 400, 'محتوى ملف Excel مطلوب.');
      return parseAttendanceXlsxBuffer(Buffer.from(b64, 'base64'));
    },
    getDashboardOverview: (principal) => getDashboardOverview(db, principal),
    quickCreateClient: (principal, input) => quickCreateClient(db, principal, input),
    addClientPhone: (principal, clientId, input) => addClientPhone(db, principal, clientId, input),
    changeClientPrimaryPhone: (principal, clientId, input) => changeClientPrimaryPhone(db, principal, clientId, input),
    addClientBranch: (principal, clientId, input) => addClientBranch(db, principal, clientId, input),
    getClientUnifiedProfile: (principal, clientId) => getClientUnifiedProfile(db, principal, clientId),
    listClientPhoneHistory: (principal, clientId) => listClientPhoneHistory(db, principal, clientId),
    mergeClients: (principal, targetClientId, input) => mergeClients(db, principal, targetClientId, input),
    reviewDuplicateLegacyPhones: (principal) => reviewDuplicateLegacyPhones(db, principal),
    getCommandCenterSummary: (principal, options) => getCommandCenterSummary(db, principal, options),
    listDashboardLayouts: (principal, options) => listDashboardLayouts(db, principal, options),
    saveDashboardLayout: (principal, input) => saveDashboardLayout(db, principal, input),
    duplicateDashboardLayout: (principal, id, input) => duplicateDashboardLayout(db, principal, id, input),
    activateDashboardLayout: (principal, id, input) => activateDashboardLayout(db, principal, id, input),
    deleteDashboardLayout: (principal, id, input) => deleteDashboardLayout(db, principal, id, input),
    resetDashboardLayouts: (principal, options) => resetDashboardLayouts(db, principal, options),
    listDecisionRules: (principal, filters) => listDecisionRules(db, principal, filters),
    saveDecisionRule: (principal, input) => saveDecisionRule(db, principal, input),
    listSalesInvoicesOverview: (principal, filters) => listSalesInvoicesOverview(db, principal, filters),
    listQuotationsOverview: (principal, filters) => listQuotationsOverview(db, principal, filters),
    renderQuotationPdf: (principal, quotationId) => renderQuotationPdf(db, principal, quotationId),
    listPayrollOverview: (principal) => listPayrollOverview(db, principal),
    getPayrollRunReport: (principal, runId) => getPayrollRunReport(db, principal, runId),
    renderPayrollRunPdf: (principal, runId) => renderPayrollRunPdf(db, principal, runId),
    exportPayrollRunExcel: (principal, runId) => exportPayrollRunExcel(db, principal, runId),
    getPayrollPayslip: (principal, employeeId, month) => getPayrollPayslip(db, principal, employeeId, month),
    renderPayrollPayslipPdf: (principal, employeeId, month) => renderPayrollPayslipPdf(db, principal, employeeId, month),
    exportPayrollPayslipExcel: (principal, employeeId, month) => exportPayrollPayslipExcel(db, principal, employeeId, month),
    getPayrollEmployeeFile: (principal, employeeId) => getPayrollEmployeeFile(db, principal, employeeId),
    getPayrollCostCenterReport: (principal, filters) => getPayrollCostCenterReport(db, principal, filters),
    renderPayrollCostCenterPdf: (principal, filters) => renderPayrollCostCenterPdf(db, principal, filters),
    exportPayrollCostCenterExcel: (principal, filters) => exportPayrollCostCenterExcel(db, principal, filters),
    getTreasuryOverview: (principal, filters) => getTreasuryOverview(db, principal, filters),
    getSystemHealthCenter: (principal) => getSystemHealthCenter(db, principal),
    getSupervisorRadar: (principal) => getSupervisorRadar(db, principal),
    getGeneralLedgerOverview: (principal, filters) => getGeneralLedgerOverview(db, principal, filters),
    getPurchasesOverview: (principal) => getPurchasesOverview(db, principal),
    getAttendanceOverview: (principal, filters) => getAttendanceOverview(db, principal, filters),
    getTechnicianWorkspace: (principal) => getTechnicianWorkspace(db, principal),
    getPhotoReviewOverview: (principal) => getPhotoReviewOverview(db, principal),
    reviewVisitDecision: (principal, visitId, input) => reviewVisitDecision(db, principal, visitId, input),
    decideMachineChangeRequest: (principal, requestId, input) => decideMachineChangeRequest(db, principal, requestId, input),
    getArchiveAndEmployeesOverview: (principal) => getArchiveAndEmployeesOverview(db, principal),
    getNotificationsOverview: (principal) => getNotificationsOverview(db, principal),
    markNotificationRead: (principal, notificationId) => markNotificationRead(db, principal, notificationId),
    getSystemSettingsOverview: (principal) => getSystemSettingsOverview(db, principal),
    upsertSystemSetting: (principal, input) => upsertSystemSetting(db, principal, input),
    getCutPlanTemplatesOverview: (principal) => getCutPlanTemplatesOverview(db, principal),
    getMaintenanceOrderDetail: (principal, orderId) => getMaintenanceOrderDetail(db, principal, orderId),
    reorderOrderPhotos: (principal, orderId, items) => reorderOrderPhotos(db, principal, orderId, items),
    listMaintenanceCatalog: (principal) => listMaintenanceCatalog(db, principal),
    upsertReasonCategory: (principal, input) => upsertReasonCategory(db, principal, input),
    upsertActionType: (principal, input) => upsertActionType(db, principal, input),
    saveReason: (principal, input) => saveReason(db, principal, input),
    saveCardReasons: (principal, cardId, items) => saveCardReasons(db, principal, cardId, items),
    saveCardPublicNote: (principal, cardId, input) => saveCardPublicNote(db, principal, cardId, input),
    getSupervisorRadarOverview: (principal) => getSupervisorRadarOverview(db, principal),
    getSupervisorRepRoute: (principal, repId, filters) => getSupervisorRepRoute(db, principal, repId, filters),
    listLocationConfirmations: (principal, filters) => listLocationConfirmations(db, principal, filters),
    decideLocationCorrection: (principal, requestId, input) => decideLocationCorrection(db, principal, requestId, input),
    getSupervisorQaQueue: (principal) => getSupervisorQaQueue(db, principal),
    reviewSupervisorVisit: (principal, visitId, input) => reviewSupervisorVisit(db, principal, visitId, input),
    reviewCardPhoto: (principal, linkId, input) => reviewCardPhoto(db, principal, linkId, input),
    approveAllSupervisorVisits: (principal, input) => approveAllSupervisorVisits(db, principal, input),
    exportApprovedVisitsExcel: (principal, filters) => exportApprovedVisitsExcel(db, principal, filters),
    getSupervisorMapStatus: () => getSupervisorMapStatus({ dataRoot: env?.MADAR_V3_DATA_ROOT || '.local-data', env }),
    getSupervisorMapTile: (z, x, y) => getSupervisorMapTile(z, x, y, env?.MADAR_V3_DATA_ROOT || '.local-data', env),
    getOffcutBarcode: async (principal, offcutId) => {
      if (!principal || principal.role !== 'admin') throw new DomainError('FORBIDDEN', 403, 'باركود البواقي متاح للإدارة فقط.');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(offcutId ?? ''))) {
        throw new DomainError('INVALID_OFFCUT_ID', 400, 'معرّف الباقي غير صالح.');
      }
      const res = await db.query(`
        SELECT o.id, o.width::float AS width_mm, o.length::float AS length_mm, o.book_value_piasters::text AS book_value_piasters,
               m.code AS material_code, m.name AS material_name, o.shape
        FROM offcuts o
        JOIN materials m ON m.id = o.material_id
        WHERE o.id = $1
      `, [offcutId]);
      const row = res.rows[0];
      if (!row) throw new DomainError('OFFCUT_NOT_FOUND', 404, 'الباقي غير موجود.');
      return generateOffcutBarcode({
        id: row.id,
        materialCode: row.material_code,
        thicknessMm: Number(row.shape?.thicknessMm ?? 0),
        widthMm: row.width_mm,
        lengthMm: row.length_mm,
        bookValuePiasters: row.book_value_piasters
      });
    },
    listStockCounts: (principal, filters) => listStockCounts(db, principal, filters),
    createStockCountSession: (principal, input) => createStockCountSession(db, principal, input),
    approveStockCountAdjustment: (principal, countId, input) => approveStockCountAdjustment(db, principal, countId, input),
    listRepCustodyBalances: (principal) => listRepCustodyBalances(db, principal),
    calculateProfileCutPlan: (principal, input) => {
      if (!principal || !Array.isArray(principal.permissionCodes)
          || !(principal.role === 'admin' || principal.permissionCodes.includes('workshop.production'))) {
        throw new DomainError('FORBIDDEN', 403, 'تخطيط القص الطولي متاح للورشة والإدارة فقط.');
      }
      return calculateProfileCutPlan(input);
    },
    getWorkshopCostComparison: (principal, filters) => getWorkshopCostComparison(db, principal, filters),
    listJobTemplates: (principal, filters) => listJobTemplates(db, principal, filters),
    saveJobTemplate: (principal, input) => saveJobTemplate(db, principal, input),
    listBusinessTargets: (principal, filters) => listBusinessTargets(db, principal, filters),
    upsertBusinessTarget: (principal, input) => upsertBusinessTarget(db, principal, input),
    getMonthlyTargetAchievement: (principal, filters) => getMonthlyTargetAchievement(db, principal, filters),
    listWorkshopServiceExpenses: (principal, filters) => listWorkshopServiceExpenses(db, principal, filters),
    recordWorkshopServiceExpense: (principal, input) => recordWorkshopServiceExpense(db, principal, input),
    getN8nWebhookStatus: (principal) => getN8nWebhookStatus(db, principal, { env }),
    dispatchN8nWebhookEvent: (principal, input) => dispatchN8nWebhookEvent(db, principal, input, { env }),
    listSupportIncidentReports: (principal, filters) => listSupportIncidentReports(db, principal, filters),
    getEmergencyStatus: (principal) => {
      if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
      return emergencyRuntime.getStatus();
    },
    registerEmergencyHeartbeat: (principal, input) => {
      if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
      return emergencyRuntime.registerHeartbeat({
        deviceId: principal.deviceId || 'unknown',
        platform: input?.platform === 'windows' ? 'windows' : 'android',
        role: principal.roleCode || principal.role || input?.role || 'rep',
        approved: principal.deviceApproved !== false,
        priority: input?.priority,
        host: input?.host,
        port: input?.port,
        currentEpoch: input?.currentEpoch
      });
    },
    planEmergencyReconciliation: (principal, input) => {
      if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
      const perms = new Set(principal.permissionCodes ?? principal.permissions ?? []);
      if (!perms.has('users.manage') && !perms.has('conflicts.manage')) {
        throw new DomainError('FORBIDDEN', 403, 'تخطيط المصالحة متاح للإدارة فقط.');
      }
      const versions = new Map(Object.entries(input?.serverEntityVersions ?? {}));
      return emergencyRuntime.planReconciliation(input?.localOperations ?? [], input?.knownServerOperationIds ?? [], versions);
    },
    ...fileApi,
    previewUnlinkedFileRecords: (principal, limit) => previewUnlinkedFileRecords(db, principal, limit),
    previewOrphanFileBlobs: (principal, limit) => previewOrphanFileBlobs(db, principal, fileStore, limit),
    quarantineOrphanFileBlob: (principal, sha256) => quarantineOrphanFileBlob(db, principal, fileStore, sha256),
    listQuarantinedFileBlobs: (principal) => listQuarantinedFileBlobs(db, principal, fileStore),
    restoreQuarantinedFileBlob: (principal, quarantineId) => restoreQuarantinedFileBlob(db, principal, fileStore, quarantineId),
    listPendingFileContentReviews: (principal, limit) => listPendingFileContentReviews(db, principal, limit),
    reviewPendingFileContent: (principal, fileId) => reviewPendingFileContent(db, principal, fileStore, contentScanner, fileId),
    dispatchOperations
  });
}



