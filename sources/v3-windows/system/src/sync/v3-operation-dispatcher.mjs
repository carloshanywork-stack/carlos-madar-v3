import { applyDeviceDecision } from '../auth/device-approval.mjs';
import { archiveMasterRecord } from '../maintenance/master-archive-service.mjs';
import { decideWorkshopFinalCost } from '../workshop/cost-approval-service.mjs';
import { savePricingPolicy } from '../workshop/pricing-policy-service.mjs';
import { saveFinanceReportSnapshot } from '../finance/finance-report-service.mjs';
import { reversePayment, reallocatePayment, returnSalesInvoice, payReturnRefund, recordTreasuryCount, approveTreasuryCount } from '../finance/financial-settlement-service.mjs';
import { settleWorkshopShipment } from '../finance/workshop-shipment-finance-service.mjs';
import { requestPostStockValuation, postOffcutValuation } from '../finance/stock-valuation-service.mjs';
import { createPayrollRecovery } from '../payroll/overpayment-recovery-service.mjs';
import { reviseAdvanceSchedule } from '../payroll/advance-revision-service.mjs';
import { saveAttendanceCalendarRule } from '../payroll/attendance-calendar-service.mjs';
import { requestEmployeeExit, decideEmployeeExit, closeEmployeeExit } from '../payroll/employee-exit-service.mjs';
import { approveAttendancePayroll, saveAttendancePolicy } from '../payroll/attendance-approval-service.mjs';
import { DomainError } from '../core/api-errors.mjs';
import { reportMaterialQuality, decideMaterialQuality } from '../finance/material-quality-service.mjs';
import { saveAccountCatalogEntry, initializeAccountCatalog } from '../finance/account-catalog-service.mjs';
import { reassignWorkshopServiceExpense } from '../finance/workshop-service-expenses-service.mjs';
import {
  createRecurringExpense, changeRecurringExpenseRate, generateRecurringExpenseObligations, payRecurringExpense
} from '../finance/recurring-expense-service.mjs';
import {
  advanceCashCustody,
  consumeMaterialCustody,
  createInventoryMaterial,
  createMaintenanceWarehouse,
  createInventoryPurchase,
  issueMaterialCustody,
  openCustodyAccount,
  returnCashCustody,
  returnMaterialCustody,
  setReferenceMaterialPrice
} from '../finance/inventory-custody-service.mjs';
import { createManualOffcut, reviewOffcutOutline, releaseOffcutReservation, reserveOffcut, sellOffcutAndDeposit } from '../finance/offcut-service.mjs';
import { createCustodySettlementDraft, postCustodySettlement } from '../finance/custody-settlement-service.mjs';
import { allocateWorkshopMaterialCost, createWorkshopMaterialPurchase } from '../finance/workshop-material-service.mjs';
import { confirmOffcutCut } from '../workshop/offcut-cut-service.mjs';
import { reconcileWorkshopMaterialIssue } from '../workshop/material-issue-service.mjs';
import { recordProduction, mapProductionScope, reviewReworkCost, reviewProductionExcess } from '../workshop/production-tracking-service.mjs';
import { settleWorkshopSheet } from '../workshop/sheet-settlement-service.mjs';
import { saveWorkshopCutPlan, rejectWorkshopCutPlan, confirmWorkshopCutPlanSheet } from '../workshop/saved-cut-plan-service.mjs';
import { settlePlannedOffcut } from '../workshop/planned-offcut-settlement.mjs';
import { postOffcutCutCost } from '../workshop/offcut-cost-review-service.mjs';
import {
  acceptWorkshopOrder,
  assignWorkshopOrder,
  approveWorkshopExtraCost,
  cancelWorkshopOrderWithSettlement,
  completeWorkshopOrder,
  completeWorkshopStage,
  decideWorkshopQuality,
  startWorkshopOrder,
  confirmWorkshopDelivery,
  decideWorkshopOrderHold,
  pauseWorkshopSession,
  requestWorkshopOrderHold,
  resumeWorkshopSession,
  setWorkshopOrderDeadline,
  setWorkshopOrderUrgency,
  startWorkshopSession,
  startWorkshopStage,
  submitWorkshopExtraCost,
  rejectWorkshopExtraCost
} from '../workshop/work-order-service.mjs';
import { recordMainAccountTransfer, recordMaintenanceCibRevenue, recordTreasuryExpense, recordTreasuryReceipt } from '../finance/treasury-service.mjs';
import { issueEmployeeAdvance, payPayrollLine } from '../payroll/database-service.mjs';
import { approvePayrollRun, preparePayrollRun } from '../payroll/run-service.mjs';
import { approveSalaryHistory, recordPayrollAdjustment, settlePayrollLine } from '../payroll/payroll-admin-service.mjs';
import { cancelOfflineInvoiceNumber, consumeOfflineInvoiceNumber, reserveOfflineInvoiceNumberRange } from '../finance/offline-invoice-numbers.mjs';
import {
  cancelSalesInvoice, collectSalesPayment, issueAdditionalSalesInvoice,
  generateOverdueSalesReminders, issueDirectSalesInvoice, issueSalesInvoice,
  revisePaidSalesInvoice
} from '../finance/sales-invoice-service.mjs';
import {
  createMonthlyMaintenanceCycle,
  finishMaintenanceVisit,
  publishMaintenanceArea,
  reopenMaintenanceCard,
  startMaintenanceVisit
} from '../maintenance/cycle-service.mjs';
import { appendDutyGpsPoints, startDutySession, stopDutySession } from '../maintenance/gps-session-service.mjs';
import {
  changeDirectoryMachineCode,
  changeDirectoryMachineSite,
  createDirectoryArea,
  createDirectoryClient,
  createDirectoryMachine,
  createDirectorySite
} from '../maintenance/directory-service.mjs';
import {
  approveQuotationAndConvert,
  cloneQuotation,
  createQuickQuotation,
  presentQuotation,
  rejectQuotation,
  reviseQuotation,
  saveQuotationDraft,
  updateQuotationClient
} from '../workshop/quotation-approval-service.mjs';
import {
  createDefectReviewCase,
  createRefundObligation,
  createWorkshopChangeOrder,
    priceWorkshopChangeOrder,
  decideDefectReviewCase,
  decideWorkshopChangeOrder,
  importAttendanceBatch,
  persistInventoryRevaluation,
  recordMaterialShortage,
  recordProductionVariance,
  recordWorkerReassignment,
  recordWorkshopChangeOrderCustomerDecision,
  resolveAttendanceConflict,
  saveQuotationAutosave,
  saveUserTablePreference,
  settleRefundObligation
} from '../finance/v5-persistence-service.mjs';
import { createOperationDispatcher } from './operation-dispatcher.mjs';

export function getV3OperationRegistry() {
  return Object.freeze({
    'directory.client.archive': { requiredPermission: 'directory.manage', handle: (tx,a,p) => archiveMasterRecord(tx,a,{kind:'client',reason:p?.reason}) },
    'inventory.material.archive': { requiredPermission: 'finance.manage', handle: (tx,a,p) => archiveMasterRecord(tx,a,{kind:'material',reason:p?.reason}) },
    'payroll.employee.archive': { requiredPermission: 'payroll.manage', handle: (tx,a,p) => archiveMasterRecord(tx,a,{kind:'employee',reason:p?.reason}) },
    'device.approve': { requiredPermission: 'devices.manage', handle: applyDeviceDecision },
    'maintenance.cycle.create': { requiredPermission: 'maintenance.manage', handle: createMonthlyMaintenanceCycle },
    'maintenance.area.publish': { requiredPermission: 'maintenance.manage', handle: publishMaintenanceArea },
    'maintenance.visit.start': { requiredPermission: 'visit.create', handle: startMaintenanceVisit },
    'maintenance.visit.finish': { requiredPermission: 'visit.create', handle: finishMaintenanceVisit },
    'maintenance.card.reopen': { requiredPermission: 'maintenance.manage', handle: reopenMaintenanceCard },
    'gps.duty.start': { requiredPermission: 'visit.create', handle: startDutySession },
    'gps.duty.stop': { requiredPermission: 'visit.create', handle: stopDutySession },
    'gps.points.append': { requiredPermission: 'visit.create', handle: appendDutyGpsPoints },
    'directory.client.create': { requiredPermission: 'directory.manage', handle: createDirectoryClient },
    'directory.area.create': { requiredPermission: 'directory.manage', handle: createDirectoryArea },
    'directory.site.create': { requiredPermission: 'directory.manage', handle: createDirectorySite },
    'directory.machine.create': { requiredPermission: 'directory.manage', handle: createDirectoryMachine },
    'directory.machine.code.change': { requiredPermission: 'directory.manage', handle: changeDirectoryMachineCode },
    'directory.machine.site.change': { requiredPermission: 'directory.manage', handle: changeDirectoryMachineSite },
    'employee.advance.issue': { requiredPermission: 'payroll.manage', handle: issueEmployeeAdvance },
    'treasury.receipt.create': { requiredPermission: 'finance.manage', handle: recordTreasuryReceipt },
    'treasury.transfer.create': { requiredPermission: 'finance.manage', handle: recordMainAccountTransfer },
    'treasury.expense.create': { requiredPermission: 'finance.manage', handle: recordTreasuryExpense },
    'maintenance.cib-revenue.record': { requiredPermission: 'finance.manage', handle: recordMaintenanceCibRevenue },
    'custody.account.open': { requiredPermission: 'finance.manage', handle: openCustodyAccount },
    'custody.cash.advance': { requiredPermission: 'finance.manage', handle: advanceCashCustody },
    'custody.cash.return': { requiredPermission: 'finance.manage', handle: returnCashCustody },
    'custody.settlement.create': { requiredPermission: 'finance.manage', handle: createCustodySettlementDraft },
    'custody.settlement.post': { requiredPermission: 'finance.manage', handle: postCustodySettlement },
    'inventory.material.create': { requiredPermission: 'finance.manage', handle: createInventoryMaterial },
    'inventory.warehouse.create': { requiredPermission: 'finance.manage', handle: createMaintenanceWarehouse },
    'inventory.reference-price.set': { requiredPermission: 'finance.manage', handle: setReferenceMaterialPrice },
    'inventory.offcut.create': { requiredPermission: 'finance.manage', handle: createManualOffcut },
    'inventory.offcut.outline.review': { requiredPermission: 'finance.manage', handle: reviewOffcutOutline },
    'inventory.quality.report': { requiredPermission: 'workshop.production', handle: reportMaterialQuality },
    'inventory.quality.decide': { requiredPermission: 'finance.manage', handle: decideMaterialQuality },
    'finance.catalog.save': { requiredPermission: 'finance.manage', handle: saveAccountCatalogEntry },
    'finance.catalog.initialize': { requiredPermission: 'finance.manage', handle: initializeAccountCatalog },
    'pricing.policy.save': { requiredPermission: 'finance.manage', handle: savePricingPolicy },
    'finance.report.snapshot': { requiredPermission: 'finance.manage', handle: saveFinanceReportSnapshot },
    'inventory.offcut.reserve': { requiredPermission: 'finance.manage', handle: reserveOffcut },
    'inventory.offcut.release': { requiredPermission: 'finance.manage', handle: releaseOffcutReservation },
    'inventory.offcut.sell': { requiredPermission: 'finance.manage', handle: sellOffcutAndDeposit },
    'workshop.offcut.confirm-cut': { requiredPermission: 'workshop.production', handle: confirmOffcutCut },
    'workshop.offcut.cost.post': { requiredPermission: 'finance.manage', handle: postOffcutCutCost },
    'workshop.material-purchase.create': { requiredPermission: 'finance.manage', handle: createWorkshopMaterialPurchase },
    'workshop.material-cost.allocate': { requiredPermission: 'finance.manage', handle: allocateWorkshopMaterialCost },
    'inventory.purchase.create': { requiredPermission: 'finance.manage', handle: createInventoryPurchase },
    'custody.material.issue': { requiredPermission: 'finance.manage', handle: issueMaterialCustody },
    'custody.material.consume': { requiredPermission: 'finance.manage', handle: consumeMaterialCustody },
    'custody.material.return': { requiredPermission: 'finance.manage', handle: returnMaterialCustody },
    'payroll.payment.create': { requiredPermission: 'payroll.manage', handle: payPayrollLine },
    'payroll.run.prepare': { requiredPermission: 'payroll.manage', handle: preparePayrollRun },
    'payroll.run.approve': { requiredPermission: 'payroll.manage', handle: approvePayrollRun },
    'payroll.salary.approve': { requiredPermission: 'payroll.manage', handle: approveSalaryHistory },
    'payroll.adjustment.record': { requiredPermission: 'payroll.manage', handle: recordPayrollAdjustment },
    'payroll.line.settle': { requiredPermission: 'payroll.manage', handle: settlePayrollLine },
    'invoice.number-range.reserve': { requiredPermission: 'finance.manage', handle: reserveOfflineInvoiceNumberRange },
    'invoice.number.consume': { requiredPermission: 'finance.manage', handle: consumeOfflineInvoiceNumber },
    'invoice.number.cancel': { requiredPermission: 'finance.manage', handle: cancelOfflineInvoiceNumber },
    'sales.invoice.issue': { requiredPermission: 'finance.manage', handle: issueSalesInvoice },
    'sales.invoice.quick-issue': { requiredPermission: 'finance.manage', handle: issueDirectSalesInvoice },
    'sales.invoice.additional-issue': { requiredPermission: 'finance.manage', handle: issueAdditionalSalesInvoice },
    'sales.invoice.document-revise': { requiredPermission: 'finance.manage', handle: revisePaidSalesInvoice },
    'sales.payment.collect': { requiredPermission: 'finance.manage', handle: collectSalesPayment },
    'finance.settlement.reverse': { requiredPermission: 'finance.manage', handle: reversePayment },
    'workshop.shipment.finance': { requiredPermission: 'finance.manage', handle: settleWorkshopShipment },
    'finance.settlement.reallocate': { requiredPermission: 'finance.manage', handle: reallocatePayment },
    'finance.settlement.return': { requiredPermission: 'finance.manage', handle: returnSalesInvoice },
    'finance.treasury-count.record': { requiredPermission: 'finance.manage', handle: recordTreasuryCount },
    'finance.treasury-count.approve': { requiredPermission: 'finance.manage', handle: approveTreasuryCount },
    'sales.invoice.cancel': { requiredPermission: 'finance.manage', handle: cancelSalesInvoice },
    'sales.overdue.reminders.generate': { requiredPermission: 'finance.manage', handle: generateOverdueSalesReminders },
    'workshop.order.accept': { requiredPermission: 'workshop.production', handle: acceptWorkshopOrder },
    'workshop.order.start': { requiredPermission: 'workshop.production', handle: startWorkshopOrder },
    'workshop.material-issue.reconcile': { requiredPermission: 'finance.manage', handle: reconcileWorkshopMaterialIssue },
    'workshop.order.assign': { requiredPermission: 'workshop.production', handle: assignWorkshopOrder },
    'workshop.session.start': { requiredPermission: 'workshop.production', handle: startWorkshopSession },
    'workshop.session.pause': { requiredPermission: 'workshop.production', handle: pauseWorkshopSession },
    'workshop.session.resume': { requiredPermission: 'workshop.production', handle: resumeWorkshopSession },
    'workshop.stage.start': { requiredPermission: 'workshop.production', handle: startWorkshopStage },
    'workshop.stage.complete': { requiredPermission: 'workshop.production', handle: completeWorkshopStage },
    'workshop.order.complete': { requiredPermission: 'workshop.production', handle: completeWorkshopOrder },
    'workshop.quality.decide': { requiredPermission: 'workshop.production', handle: decideWorkshopQuality },
    'workshop.order.cancel': { requiredPermission: 'finance.manage', handle: cancelWorkshopOrderWithSettlement },
    'workshop.extra-cost.submit': { requiredPermission: 'workshop.production', handle: submitWorkshopExtraCost },
    'workshop.extra-cost.approve': { requiredPermission: 'finance.manage', handle: approveWorkshopExtraCost },
    'workshop.extra-cost.reject': { requiredPermission: 'finance.manage', handle: rejectWorkshopExtraCost },
    'workshop.delivery.confirm': { requiredPermission: 'workshop.production', handle: confirmWorkshopDelivery },
    'workshop.order.deadline.set': { requiredPermission: 'workshop.production', handle: setWorkshopOrderDeadline },
    'workshop.order.urgency.change': { requiredPermission: 'workshop.production', handle: setWorkshopOrderUrgency },
    'workshop.order.hold.request': { requiredPermission: 'workshop.production', handle: requestWorkshopOrderHold },
    'workshop.order.hold.decide': { requiredPermission: 'finance.manage', handle: decideWorkshopOrderHold },
    'workshop.cost.decide': { requiredPermission: 'finance.manage', handle: decideWorkshopFinalCost },
    'workshop.expense.reassign': { requiredPermission: 'finance.manage', handle: reassignWorkshopServiceExpense },
    'finance.recurring.create': { requiredPermission: 'finance.manage', handle: createRecurringExpense },
    'finance.recurring.rate': { requiredPermission: 'finance.manage', handle: changeRecurringExpenseRate },
    'finance.recurring.generate': { requiredPermission: 'finance.manage', handle: generateRecurringExpenseObligations },
    'finance.recurring.pay': { requiredPermission: 'finance.manage', handle: payRecurringExpense },
    'quotation.create': { requiredPermission: 'finance.manage', handle: createQuickQuotation },
    'quotation.draft.save': { requiredPermission: 'finance.manage', handle: saveQuotationDraft },
    'quotation.client.change': { requiredPermission: 'finance.manage', handle: updateQuotationClient },
    'quotation.present': { requiredPermission: 'finance.manage', handle: presentQuotation },
    'quotation.revise': { requiredPermission: 'finance.manage', handle: reviseQuotation },
    'quotation.clone': { requiredPermission: 'finance.manage', handle: cloneQuotation },
    'quotation.reject': { requiredPermission: 'finance.manage', handle: rejectQuotation },
    'quotation.approve': { requiredPermission: 'finance.manage', handle: approveQuotationAndConvert },
    'inventory.revaluation.record': { requiredPermission: 'finance.manage', handle: persistInventoryRevaluation },
    'inventory.valuation.post': { requiredPermission: 'finance.manage', handle: requestPostStockValuation },
    'inventory.offcut-valuation.post': { requiredPermission: 'finance.manage', handle: (tx,actor) => postOffcutValuation(tx,actor,actor.entityId,true) },
    'workshop.shortage.record': { requiredPermission: 'workshop.production', handle: recordMaterialShortage },
    'finance.refund-obligation.create': { requiredPermission: 'finance.manage', handle: () => {
      throw new DomainError('REFUND_SOURCE_REQUIRED',409,'سجّل الرد من مرتجع الفاتورة أو إلغاء أمر الورشة المرتبط بقيده.');
    } },
    'finance.refund-obligation.settle': { requiredPermission: 'finance.manage', handle: payReturnRefund },
    'payroll.attendance.import': { requiredPermission: 'payroll.manage', handle: async (tx,actor,p) => ({
      status:'applied',entityVersion:1,details:await importAttendanceBatch(tx,actor,p) }) },
    'payroll.attendance.approve': { requiredPermission: 'payroll.manage', handle: approveAttendancePayroll },
    'payroll.attendance.policy.save': { requiredPermission: 'payroll.manage', handle: saveAttendancePolicy },
    'payroll.attendance.calendar.save': { requiredPermission: 'payroll.manage', handle: saveAttendanceCalendarRule },
    'payroll.attendance.conflict.resolve': { requiredPermission: 'payroll.manage', handle: async (tx,actor,p) => ({
      ...await resolveAttendanceConflict(tx,actor,p),entityVersion:1 }) },
    'payroll.salary-correction.record': { requiredPermission: 'payroll.manage', handle: () => {
      throw new DomainError('PAYROLL_CORRECTION_REQUIRES_ORIGIN',409,'استخدم تسوية الزيادة من سطر الراتب المصروف وحدد طريقة التسوية.');
    } },
    'payroll.overpayment.create': { requiredPermission: 'payroll.manage', handle: createPayrollRecovery },
    'payroll.advance.schedule.revise': { requiredPermission: 'payroll.manage', handle: reviseAdvanceSchedule },
    'payroll.employee-exit.request': { requiredPermission: 'payroll.manage', handle: requestEmployeeExit },
    'payroll.employee-exit.decide': { requiredPermission: 'payroll.manage', handle: decideEmployeeExit },
    'payroll.employee-exit.close': { requiredPermission: 'payroll.manage', handle: closeEmployeeExit },
    'workshop.defect-case.create': { requiredPermission: 'workshop.production', handle: createDefectReviewCase },
    'workshop.defect-case.decide': { requiredPermission: 'finance.manage', handle: decideDefectReviewCase },
    'workshop.change-order.create': { requiredPermission: 'workshop.production', handle: createWorkshopChangeOrder },
    'workshop.change-order.price': { requiredPermission: 'finance.manage', handle: priceWorkshopChangeOrder },
    'workshop.change-order.customer-decision': { requiredPermission: 'workshop.production', handle: recordWorkshopChangeOrderCustomerDecision },
    'workshop.change-order.decide': { requiredPermission: 'finance.manage', handle: decideWorkshopChangeOrder },
    'workshop.worker.reassign': { requiredPermission: 'workshop.production', handle: recordWorkerReassignment },
    'workshop.variance.record': { requiredPermission: 'workshop.production', handle: recordProductionVariance },
'workshop.production.record': { requiredPermission: 'workshop.production', handle: recordProduction },
'workshop.sheet.settle': { requiredPermission: 'finance.manage', handle: settleWorkshopSheet },
'workshop.cut-plan.save': { requiredPermission: 'finance.manage', handle: saveWorkshopCutPlan },
'workshop.cut-plan.reject': { requiredPermission: 'finance.manage', handle: rejectWorkshopCutPlan },
'workshop.cut-plan.confirm': { requiredPermission: 'workshop.production', handle: confirmWorkshopCutPlanSheet },
'workshop.cut-plan.offcut.settle': { requiredPermission: 'finance.manage', handle: settlePlannedOffcut },
'workshop.production.scope': { requiredPermission: 'finance.manage', handle: mapProductionScope },
'workshop.rework.cost.review': { requiredPermission: 'finance.manage', handle: reviewReworkCost },
'workshop.production.excess.review': { requiredPermission: 'finance.manage', handle: reviewProductionExcess },
    'ui.table-pref.save': { requiredPermission: 'workshop.production', handle: (tx, actor, p) => saveUserTablePreference(tx, actor, p?.tableKey, p?.columns) },
    'quotation.draft.autosave': {
      requiredPermission: 'finance.manage',
      handle: (tx, actor, p) => saveQuotationAutosave(tx, actor, p?.draftKey, p?.payload, {
        expectedVersion: p?.expectedVersion ?? null,
        operationId: actor?.operationId ?? p?.operationId ?? null
      })
    }
  });
}

export function createV3OperationDispatcher(db) {
  return createOperationDispatcher(db, getV3OperationRegistry());
}

