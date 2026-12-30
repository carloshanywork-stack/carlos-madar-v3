import {
  calculateExactSheetGrid,
  calculateWorkshopPriceV2,
  compareCuttingPlansV2
} from './policy/workshop/owner-policy-v2.mjs';
import { calculateSheetQuote } from './policy/workshop/sheet-quote-pricing.mjs';
import { createPreviewContracts } from './preview-contracts.mjs';
import { ACCOUNT_MAPPING_POLICY } from './policy/finance/account-mapping-policy.mjs';
import { computeWorkshopTargetKpi, cairoBusinessMonth } from './policy/dashboard/workshop-target-kpi.mjs';
import { calculateUnifiedQuote } from './policy/workshop/unified-pricing-engine.mjs';

const STATE_KEY = 'madar-v3-preview-state-v1';
const ROLE_KEY = 'madar-v3-preview-role';
const LAYOUT_KEY = 'madar-v3-preview-layouts-v1';
const TOKEN_KEY = 'madar-v3-web-token';
const SECTION_KEY = 'madar-v3-web-section';

const ADMIN_PERMS = [
  'directory.manage','finance.manage','maintenance.manage','payroll.manage','workshop.production',
  'users.manage','conflicts.manage','approvals.manage','diagnostics.read','diagnostics.manage',
  'devices.manage','audit.read'
];
const OPERATIONS_PERMS = ['workshop.production'];
const REP_PERMS = ['visit.create','maintenance.work.read'];

const DEFAULT_WIDGETS = [
  { id: 'summary', label: 'ملخص الشركة', order: 0, size: 'lg', hidden: false },
  { id: 'attention', label: 'يحتاج تدخلي', order: 1, size: 'lg', hidden: false },
  { id: 'normal', label: 'ماشي طبيعي', order: 2, size: 'lg', hidden: false },
  { id: 'workshop', label: 'داشبورد الورشة', order: 3, size: 'lg', hidden: false },
  { id: 'maintenance', label: 'ملخص الصيانة والمندوبين', order: 4, size: 'lg', hidden: false },
  { id: 'targets', label: 'الأهداف الشهرية', order: 5, size: 'lg', hidden: false }
];

function nowIso() { return new Date().toISOString(); }
function todayCairo() {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo',
      year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(p=>[p.type,p.value]));
    return parts.year + '-' + parts.month + '-' + parts.day;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
function uuid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
function normalizeEgyptianPhone(raw) {
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  const digits = String(raw || '').split('').map((ch) => {
    const i = arabic.indexOf(ch);
    return i >= 0 ? String(i) : ch;
  }).join('').replace(/[^\d]/g, '');
  if (digits.startsWith('0020')) return '+20' + digits.slice(4);
  if (digits.startsWith('20') && digits.length >= 12) return '+20' + digits.slice(2);
  if (digits.startsWith('01') && digits.length === 11) return '+20' + digits.slice(1);
  if (digits.startsWith('1') && digits.length === 10) return '+20' + digits;
  return digits ? '+' + digits : '';
}

function getActiveRole() {
  const stored = localStorage.getItem(ROLE_KEY);
  return ['admin', 'operations', 'rep'].includes(stored) ? stored : 'admin';
}

function getActiveProfile() {
  const role = getActiveRole();
  if (role === 'operations') {
    return { userId: 'prev-user-wk', employeeId: 'prev-emp-2', login: 'preview-workshop', role: 'operations', permissionCodes: OPERATIONS_PERMS, fullName: 'كريم أحمد (مسؤول الورشة)' };
  }
  if (role === 'rep') {
    return { userId: 'prev-user-rep', employeeId: 'prev-emp-3', login: 'preview-rep', role: 'rep', permissionCodes: REP_PERMS, assignedMachineIds: ['mc-1','mc-2'], fullName: 'أحمد محمد (مندوب ميداني)' };
  }
  return { userId: 'prev-user-admin', employeeId: 'prev-emp-1', login: 'preview-owner', role: 'admin', permissionCodes: ADMIN_PERMS, fullName: 'المالك (معاينة)' };
}

function buildInitialState() {
  const today = todayCairo();
  const month = today.slice(0, 7);
  const now = nowIso();

  const clients = [
    { id: 'c-1001', clientCode: 'CIB', code: 'CIB', name: 'بنك تجريبي — القاهرة', nameAr: 'بنك تجريبي — القاهرة', phone: '01012345678', normalizedPhone: '+201012345678', email: 'demo-bank@example.invalid', address: 'التجمع الخامس، القاهرة الجديدة', notes: 'عميل صيانة وتصنيع تجريبي', status: 'active', version: 1,
      phones: [{ raw_phone: '01012345678', normalized_phone: '+201012345678', label: 'أساسي' }, { raw_phone: '01122334455', normalized_phone: '+201122334455', label: 'مدير المرافق' }],
      branches: [{ id: 'br-1', label: 'المقر الرئيسي', address: 'التجمع الخامس — شارع التسعين' }, { id: 'br-2', label: 'فرع المعادي', address: 'شارع 9، المعادي' }] },
    { id: 'c-1002', clientCode: 'CL-002', code: 'CL-002', name: 'شركة دلتا للتجارة', nameAr: 'شركة دلتا للتجارة', phone: '01298765432', normalizedPhone: '+201298765432', email: 'delta@example.invalid', address: 'مدينة نصر، القاهرة', notes: 'طلبات ستاندات أكريليك دورية', status: 'active', version: 1,
      phones: [{ raw_phone: '01298765432', normalized_phone: '+201298765432', label: 'أساسي' }],
      branches: [{ id: 'br-3', label: 'معرض مدينة نصر', address: 'عباس العقاد، مدينة نصر' }] },
    { id: 'c-1003', clientCode: 'CL-003', code: 'CL-003', name: 'معرض النور للديكور', nameAr: 'معرض النور للديكور', phone: '01544556677', normalizedPhone: '+201544556677', email: 'noor@example.invalid', address: 'الشيخ زايد، الجيزة', notes: 'أعمال خشب وواجهات مضيئة', status: 'active', version: 1,
      phones: [{ raw_phone: '01544556677', normalized_phone: '+201544556677', label: 'أساسي' }],
      branches: [{ id: 'br-4', label: 'الفرع الرئيسي', address: 'المحور المركزي، الشيخ زايد' }] },
    { id: 'c-1004', clientCode: 'CL-004', code: 'CL-004', name: 'مطاعم واحة النيل', nameAr: 'مطاعم واحة النيل', phone: '01188990011', normalizedPhone: '+201188990011', email: 'oasis@example.invalid', address: 'الزمالك، القاهرة', notes: 'لافتات داخلية وخشب CNC', status: 'active', version: 1,
      phones: [{ raw_phone: '01188990011', normalized_phone: '+201188990011', label: 'أساسي' }],
      branches: [{ id: 'br-5', label: 'فرع الزمالك', address: 'شارع 26 يوليو، الزمالك' }] }
  ];

  const areas = [
    { id: 'ar-1', clientId: 'c-1001', clientCode: 'CIB', clientName: clients[0].name, name: 'القاهرة الجديدة', status: 'active', version: 1 },
    { id: 'ar-2', clientId: 'c-1001', clientCode: 'CIB', clientName: clients[0].name, name: 'المعادي وحلوان', status: 'active', version: 1 },
    { id: 'ar-3', clientId: 'c-1002', clientCode: 'CL-002', clientName: clients[1].name, name: 'مدينة نصر', status: 'active', version: 1 }
  ];

  const sites = [
    { id: 'st-1', clientId: 'c-1001', clientCode: 'CIB', clientName: clients[0].name, areaId: 'ar-1', areaName: 'القاهرة الجديدة', name: 'فرع التسعين الشمالي', address: 'التجمع الخامس', latitude: 30.0294, longitude: 31.4718 },
    { id: 'st-2', clientId: 'c-1001', clientCode: 'CIB', clientName: clients[0].name, areaId: 'ar-2', areaName: 'المعادي وحلوان', name: 'فرع دجلة المعادي', address: 'المعادي', latitude: 29.9602, longitude: 31.2569 },
    { id: 'st-3', clientId: 'c-1001', clientCode: 'CIB', clientName: clients[0].name, areaId: 'ar-1', areaName: 'القاهرة الجديدة', name: 'مول داون تاون', address: 'القطامية', latitude: 30.0172, longitude: 31.4112 },
    { id: 'st-4', clientId: 'c-1002', clientCode: 'CL-002', clientName: clients[1].name, areaId: 'ar-3', areaName: 'مدينة نصر', name: 'صالة عرض عباس العقاد', address: 'مدينة نصر', latitude: 30.0561, longitude: 31.3301 }
  ];

  const machines = [
    { id: 'mc-1', clientId: 'c-1001', clientCode: 'CIB', clientName: clients[0].name, areaId: 'ar-1', areaName: 'القاهرة الجديدة', siteId: 'st-1', siteName: 'فرع التسعين الشمالي', code: 'ATM-101', nameAr: 'كابينة صراف التسعين 1', status: 'active', version: 1 },
    { id: 'mc-2', clientId: 'c-1001', clientCode: 'CIB', clientName: clients[0].name, areaId: 'ar-1', areaName: 'القاهرة الجديدة', siteId: 'st-1', siteName: 'فرع التسعين الشمالي', code: 'ATM-102', nameAr: 'كابينة صراف التسعين 2', status: 'active', version: 1 },
    { id: 'mc-3', clientId: 'c-1001', clientCode: 'CIB', clientName: clients[0].name, areaId: 'ar-2', areaName: 'المعادي وحلوان', siteId: 'st-2', siteName: 'فرع دجلة المعادي', code: 'ATM-205', nameAr: 'كابينة دجلة الرئيسية', status: 'active', version: 1 },
    { id: 'mc-4', clientId: 'c-1001', clientCode: 'CIB', clientName: clients[0].name, areaId: 'ar-1', areaName: 'القاهرة الجديدة', siteId: 'st-3', siteName: 'مول داون تاون', code: 'ATM-308', nameAr: 'وحدة داون تاون', status: 'active', version: 1 },
    { id: 'mc-5', clientId: 'c-1002', clientCode: 'CL-002', clientName: clients[1].name, areaId: 'ar-3', areaName: 'مدينة نصر', siteId: 'st-4', siteName: 'صالة عرض عباس العقاد', code: 'DSP-01', nameAr: 'ستاند عرض رقمي', status: 'active', version: 1 },
    { id: 'mc-6', clientId: 'c-1002', clientCode: 'CL-002', clientName: clients[1].name, areaId: 'ar-3', areaName: 'مدينة نصر', siteId: 'st-4', siteName: 'صالة عرض عباس العقاد', code: 'DSP-02', nameAr: 'لافتة واجهة مضيئة', status: 'active', version: 1 }
  ];

  const employees = [
    { id: 'prev-emp-1', employee_id: 'prev-emp-1', employee_code: 'EMP-001', code: 'EMP-001', full_name: 'طارق السيد (إدارة)', name: 'طارق السيد (إدارة)', employeeName: 'طارق السيد (إدارة)', departmentName: 'الإدارة', status: 'active' },
    { id: 'prev-emp-2', employee_id: 'prev-emp-2', employee_code: 'EMP-002', code: 'EMP-002', full_name: 'كريم أحمد (مشرف ورشة)', name: 'كريم أحمد (مشرف ورشة)', employeeName: 'كريم أحمد (مشرف ورشة)', departmentName: 'الورشة', status: 'active' },
    { id: 'prev-emp-3', employee_id: 'prev-emp-3', employee_code: 'EMP-003', code: 'EMP-003', full_name: 'أحمد محمد (مندوب)', name: 'أحمد محمد (مندوب)', employeeName: 'أحمد محمد (مندوب)', departmentName: 'الصيانة الميدانية', status: 'active' },
    { id: 'prev-emp-4', employee_id: 'prev-emp-4', employee_code: 'EMP-004', code: 'EMP-004', full_name: 'يوسف حسن (فني تصنيع)', name: 'يوسف حسن (فني تصنيع)', employeeName: 'يوسف حسن (فني تصنيع)', departmentName: 'الورشة', status: 'active' }
  ];

  const materials = [
    { id: 'mat-acr-5', code: 'ACR-5MM', name: 'أكريليك شفاف 5مم (1220×2440)', unit: 'sheet', sheetWidthMm: 1220, sheetLengthMm: 2440 },
    { id: 'mat-mdf-18', code: 'MDF-18MM', name: 'خشب MDF 18مم (1220×2440)', unit: 'sheet', sheetWidthMm: 1220, sheetLengthMm: 2440 },
    { id: 'mat-alu-1', code: 'ALU-PROF', name: 'قطاع ألومنيوم أنودايزد 6م', unit: 'bar' },
    { id: 'mat-cladding', code: 'CLAD-4MM', name: 'كلادينج أبيض 4مم', unit: 'sheet', sheetWidthMm: 1220, sheetLengthMm: 2440 },
    { id: 'mat-led', code: 'LED-MOD', name: 'موديول إضاءة LED أبيض', unit: 'piece' },
    { id: 'mat-tr-24', code: 'TR-24V', name: 'محول كهرباء 24 فولت', unit: 'piece' }
  ];

  const warehouses = [
    { id: 'wh-main', code: 'MAIN', name: 'المخزن الرئيسي (وحدات كاملة)', kind: 'maintenance_stock' },
    { id: 'wh-offcut', code: 'SUB-OFF', name: 'مخزن البواقي الفرعي', kind: 'workshop_offcuts' }
  ];

  const stockBalances = [
    { warehouseKind: 'maintenance_stock', warehouseCode: 'MAIN', warehouseName: warehouses[0].name, materialId: 'mat-acr-5', materialCode: 'ACR-5MM', materialName: materials[0].name, quantity: '24', unit: 'sheet', valuePiasters: '2880000' },
    { warehouseKind: 'maintenance_stock', warehouseCode: 'MAIN', warehouseName: warehouses[0].name, materialId: 'mat-mdf-18', materialCode: 'MDF-18MM', materialName: materials[1].name, quantity: '18', unit: 'sheet', valuePiasters: '1620000' },
    { warehouseKind: 'maintenance_stock', warehouseCode: 'MAIN', warehouseName: warehouses[0].name, materialId: 'mat-alu-1', materialCode: 'ALU-PROF', materialName: materials[2].name, quantity: '32', unit: 'bar', valuePiasters: '1280000' },
    { warehouseKind: 'maintenance_stock', warehouseCode: 'MAIN', warehouseName: warehouses[0].name, materialId: 'mat-cladding', materialCode: 'CLAD-4MM', materialName: materials[3].name, quantity: '12', unit: 'sheet', valuePiasters: '1440000' },
    { warehouseKind: 'maintenance_stock', warehouseCode: 'MAIN', warehouseName: warehouses[0].name, materialId: 'mat-led', materialCode: 'LED-MOD', materialName: materials[4].name, quantity: '220', unit: 'piece', valuePiasters: '440000' },
    { warehouseKind: 'maintenance_stock', warehouseCode: 'MAIN', warehouseName: warehouses[0].name, materialId: 'mat-tr-24', materialCode: 'TR-24V', materialName: materials[5].name, quantity: '45', unit: 'piece', valuePiasters: '675000' }
  ];

  const offcuts = [
    { id: 'ofc-1', materialId: 'mat-acr-5', materialCode: 'ACR-5MM', materialName: materials[0].name, width: '600', length: '1220', remainingArea: '732000', bookValuePiasters: '30000', quality: 'usable', status: 'available', warehouseName: warehouses[1].name },
    { id: 'ofc-2', materialId: 'mat-mdf-18', materialCode: 'MDF-18MM', materialName: materials[1].name, width: '800', length: '1000', remainingArea: '800000', bookValuePiasters: '24000', quality: 'usable', status: 'available', warehouseName: warehouses[1].name },
    { id: 'ofc-3', materialId: 'mat-cladding', materialCode: 'CLAD-4MM', materialName: materials[3].name, width: '500', length: '900', remainingArea: '450000', bookValuePiasters: '22000', quality: 'usable', status: 'reserved', warehouseName: warehouses[1].name }
  ];

  const quotations = [
    { id: 'qt-101', display_number: 'QT-2026-101', client_id: 'c-1002', client_name: clients[1].name, item_description: 'ستاندات عرض أكريليك شفاف 5مم (10 قطع)', quantity: '10', line_total_piasters: 650000, items_count: 1, valid_until: '2027-01-10', status: 'presented', version: 1, work_order_id: null, work_order_number: null, invoice_id: null, invoice_number: null, created_at: now },
    { id: 'qt-102', display_number: 'QT-2026-102', client_id: 'c-1003', client_name: clients[2].name, item_description: 'لوحات خشب MDF محفورة CNC', quantity: '4', line_total_piasters: 840000, items_count: 2, valid_until: '2027-01-15', status: 'draft', version: 1, work_order_id: null, work_order_number: null, invoice_id: null, invoice_number: null, created_at: now },
    { id: 'qt-103', display_number: 'QT-2026-103', client_id: 'c-1001', client_name: clients[0].name, item_description: 'تجديد واجهة كابينة صراف ATM', quantity: '2', line_total_piasters: 1000000, items_count: 1, valid_until: null, status: 'converted', version: 2, work_order_id: 'wo-101', work_order_number: 'WO-2026-101', invoice_id: 'inv-101', invoice_number: 'INV-2026-0101', created_at: now },
    { id: 'qt-104', display_number: 'QT-2026-104', client_id: 'c-1004', client_name: clients[3].name, item_description: 'لافتة مضيئة داخلية + محول 24V', quantity: '1', line_total_piasters: 520000, items_count: 2, valid_until: null, status: 'converted', version: 2, work_order_id: 'wo-102', work_order_number: 'WO-2026-102', invoice_id: 'inv-102', invoice_number: 'INV-2026-0102', created_at: now }
  ];

  const workshopOrders = [
    { id: 'wo-101', display_number: 'WO-2026-101', status: 'in_progress', version: 2, employee_id: 'prev-emp-4', employee_name: employees[3].name, accepted_scope: { itemDescription: 'تجديد واجهة كابينة صراف ATM (أكريليك + كلادينج)', quantity: 2, stageNames: ['design', 'cut', 'assembly', 'finishing', 'packaging'] } },
    { id: 'wo-102', display_number: 'WO-2026-102', status: 'ready', version: 3, employee_id: 'prev-emp-2', employee_name: employees[1].name, accepted_scope: { itemDescription: 'لافتة مضيئة داخلية + محول 24V', quantity: 1, stageNames: ['design', 'cut', 'assembly', 'packaging'] } },
    { id: 'wo-103', display_number: 'WO-2026-103', status: 'queued', version: 1, employee_id: null, employee_name: null, accepted_scope: { itemDescription: 'حامل مطبوعات أكريليك (20 قطعة)', quantity: 20, stageNames: ['design', 'cut', 'finishing'] } },
    { id: 'wo-104', display_number: 'WO-2026-104', status: 'delivered', version: 4, employee_id: 'prev-emp-4', employee_name: employees[3].name, accepted_scope: { itemDescription: 'تجهيز واجهة معرض دلتا (تم التسليم)', quantity: 1, stageNames: ['design', 'cut', 'assembly'] } }
  ];
  workshopOrders[1].quality_approved = true;
  workshopOrders[1].quality_photo_id = 'preview-quality-102';
  workshopOrders[1].invoice_id = 'inv-102';

  const invoices = [
    { id: 'inv-101', client_id: 'c-1001', client_name: clients[0].name, document_number: 'INV-2026-0101', status: 'partially_paid', total_piasters: 1000000, paid_piasters: 400000, remaining_piasters: 600000, due_date: '2026-12-10', issued_at: now, created_at: now, version: 1, items: [{ description: 'تجديد واجهة كابينة صراف ATM', quantity: '2', unit_price_piasters: 500000 }] },
    { id: 'inv-102', client_id: 'c-1004', client_name: clients[3].name, document_number: 'INV-2026-0102', status: 'paid', total_piasters: 520000, paid_piasters: 520000, remaining_piasters: 0, due_date: '2026-12-20', issued_at: now, created_at: now, version: 1, items: [{ description: 'لافتة مضيئة داخلية + محول 24V', quantity: '1', unit_price_piasters: 520000 }] },
    { id: 'inv-103', client_id: 'c-1002', client_name: clients[1].name, document_number: 'INV-2026-0103', status: 'issued', total_piasters: 480000, paid_piasters: 0, remaining_piasters: 480000, due_date: '2026-12-28', issued_at: now, created_at: now, version: 1, items: [{ description: 'أرفف أكريليك شفافة', quantity: '6', unit_price_piasters: 80000 }] },
    { id: 'inv-104', client_id: 'c-1003', client_name: clients[2].name, document_number: 'INV-2026-0104', status: 'paid', total_piasters: 300000, paid_piasters: 300000, remaining_piasters: 0, due_date: '2026-12-05', issued_at: now, created_at: now, version: 1, items: [{ description: 'تقطيع CNC مخصص', quantity: '1', unit_price_piasters: 300000 }] }
  ];
  for (const i of invoices.slice(0, 2)) {
    i.source = 'workshop_quote';
    i.workshop_sales_kpi_piasters = i.total_piasters;
    i.tax_piasters = 0; i.shipping_piasters = 0;
  }

  // Treasury strictly reconciled to invoices:
  // Inflows: 400000 + 520000 + 300000 = 1,220,000 piasters (12,200 EGP)
  // Outflows: 220,000 piasters (2,200 EGP raw materials + paint)
  // Net: 1,000,000 piasters (10,000 EGP)
  const treasuryEntries = [
    { id: 'tr-1', direction: 'in', kind: 'sales_payment', amount_piasters: 400000, status: 'posted', occurred_at: now, description: 'عربون INV-2026-0101 — بنك تجريبي' },
    { id: 'tr-2', direction: 'in', kind: 'sales_payment', amount_piasters: 520000, status: 'posted', occurred_at: now, description: 'سداد INV-2026-0102 — مطاعم واحة النيل' },
    { id: 'tr-3', direction: 'in', kind: 'sales_payment', amount_piasters: 300000, status: 'posted', occurred_at: now, description: 'سداد INV-2026-0104 — معرض النور' },
    { id: 'tr-4', direction: 'out', kind: 'workshop_material_purchase', amount_piasters: 145000, status: 'posted', occurred_at: now, description: 'شراء مباشر أكريليك 5مم (بدون مورد)' },
    { id: 'tr-5', direction: 'out', kind: 'expense', amount_piasters: 75000, status: 'posted', occurred_at: now, description: 'دهان إلكتروستاتيك — WO-2026-101' }
  ];

  const extraCosts = [
    { id: 'ec-1', workOrderId: 'wo-101', workOrderNumber: 'WO-2026-101', category: 'نقل خاص عاجل', amountPiasters: 35000, approved: false, rejected: false, customerSharePiasters: 0, companySharePiasters: 35000, profitImpactPiasters: -35000 }
  ];

  const decisionRules = [
    { id: 'rule-1', ruleKey: 'pricing.default_multiplier', scopeType: 'global', scopeRef: null, priority: 100, value: { multiplier: 3 }, active: true, updatedAt: now },
    { id: 'rule-2', ruleKey: 'pricing.min_margin_pct', scopeType: 'global', scopeRef: null, priority: 100, value: { pct: 25 }, active: true, updatedAt: now },
    { id: 'rule-3', ruleKey: 'sheet.full_charge_threshold_pct', scopeType: 'global', scopeRef: null, priority: 100, value: { pct: 85 }, active: true, updatedAt: now }
  ];

  const approvals = [
    { id: 'apr-1', title: 'اعتماد مصروف نقل خاص عاجل', reason: 'مصروف إضافي مسجل على WO-2026-101', source: 'الورشة', limit: '350.00 ج.م', value: 35000, valueType: 'money', impact: 'خصم من ربح الأمر أو تحميله على العميل', severity: 'warning', state: 'pending', kind: 'approval' }
  ];

  const notifications = [
    { id: 'nt-1', title: 'فاتورة متأخرة: INV-2026-0101', body: 'متبقي 6,000.00 ج.م — بنك تجريبي القاهرة', kind: 'finance', is_read: false, created_at: now },
    { id: 'nt-2', title: 'أمر ورشة جاهز للتسليم: WO-2026-102', body: 'بانتظار تأكيد التسليم وصورة الجودة النهائية.', kind: 'workshop', is_read: false, created_at: now }
  ];

  const workshopPurchases = [
    { id: 'wp-1', material_id: 'mat-acr-5', material_code: 'ACR-5MM', material_name: materials[0].name, quantity: '2.0000', unit: 'sheet', total_piasters: '145000', unit_cost_piasters: '72500', paid_from: 'treasury', status: 'posted', purchased_at: now }
  ];

  return {
    meta: { month, today, seededAt: now },
    clients, areas, sites, machines, employees, materials, warehouses,
    stockBalances, offcuts, quotations, workshopOrders, invoices,
    previewQualityEvidence: [{ id:'preview-quality-102', orderId:'wo-102', accepted:true, synthetic:true }],
    treasuryEntries, extraCosts, decisionRules, approvals, notifications, workshopPurchases,
    auditEvents: [{ action: 'preview.seed.initialized', entityType: 'system', entityId: 'preview', actorId: 'prev-user-admin', occurredAt: now, before: null, after: { mode: 'isolated-preview' } }]
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.clients) && Array.isArray(parsed.invoices)) {
        const seedClient = parsed.clients.find((c) => c.id === 'c-1001' && c.clientCode === 'CL-001');
        if (seedClient) {
          seedClient.clientCode = 'CIB';
          seedClient.code = 'CIB';
          for (const list of [parsed.areas, parsed.sites, parsed.machines]) {
            for (const row of list || []) if (row.clientId === seedClient.id && row.clientCode === 'CL-001') row.clientCode = 'CIB';
          }
          saveState(parsed);
        }
        return parsed;
      }
    }
  } catch {}
  const fresh = buildInitialState();
  saveState(fresh);
  return fresh;
}

function saveState(st) {
  localStorage.setItem(STATE_KEY, JSON.stringify(st));
}

function loadLayouts(role) {
  try {
    const all = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}');
    if (Array.isArray(all[role]) && all[role].length) return all[role];
  } catch {}
  return [{ id: 'layout-default', name: 'الواجهة الافتراضية', deviceScope: 'preview-browser', isActive: true, layout: { widgets: DEFAULT_WIDGETS, filters: { period: 'month', workshopExpanded: false } }, updatedAt: nowIso() }];
}

function saveLayouts(role, layouts) {
  const all = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}');
  all[role] = layouts;
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(all));
}

let db = loadState();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const errJson = (code, message, status = 400) => json({ error: { code, message } }, status);
const binary = () => errJson('PREVIEW_RENDER_UNAVAILABLE', 'إنشاء الملفات غير متاح في المعاينة المعزولة.', 501);

function requireAdminRole(profile, message = 'هذه العملية متاحة للمالك (Administrator) فقط.') {
  if (profile.role !== 'admin') return errJson('FORBIDDEN', message, 403);
  return null;
}

function computeFinanceSummary() {
  const active = db.invoices.filter((i) => i.status !== 'cancelled');
  const cancelled = db.invoices.filter((i) => i.status === 'cancelled');
  const invoiceTotal = active.reduce((s, i) => s + Number(i.total_piasters || 0), 0);
  const invoicePaid = active.reduce((s, i) => s + Number(i.paid_piasters || 0), 0);
  const receivables = active.reduce((s, i) => s + Number(i.remaining_piasters || 0), 0);
  const today = todayCairo();
  const overdue = active.filter((i) => Number(i.remaining_piasters) > 0 && i.due_date && i.due_date < today);
  const overdueTotal = overdue.reduce((s, i) => s + Number(i.remaining_piasters || 0), 0);
  const treasuryIn = db.treasuryEntries.filter((e) => e.direction === 'in' && e.status === 'posted').reduce((s, e) => s + Number(e.amount_piasters), 0);
  const treasuryOut = db.treasuryEntries.filter((e) => e.direction === 'out' && e.status === 'posted').reduce((s, e) => s + Number(e.amount_piasters), 0);
  return {
    invoiceCount: active.length,
    cancelledCount: cancelled.length,
    invoiceTotalPiasters: invoiceTotal,
    invoicePaidPiasters: invoicePaid,
    receivablesPiasters: receivables,
    overdueCount: overdue.length,
    overduePiasters: overdueTotal,
    treasuryInPiasters: treasuryIn,
    treasuryOutPiasters: treasuryOut,
    treasuryNetPiasters: treasuryIn - treasuryOut
  };
}

function workshopKpi(month) {
  const invoices = db.invoices.filter(i => i.source === 'workshop_quote' && !['cancelled','reversed'].includes(i.status)
    && cairoBusinessMonth(i.issued_at) === month);
  const known = invoices.filter(i => i.workshop_sales_kpi_piasters != null);
  const result = computeWorkshopTargetKpi({ month, documents: known.map(i => ({
    activity: 'workshop', issuedAt: i.issued_at, netProductsPiasters: i.workshop_sales_kpi_piasters,
    shippingPiasters: i.shipping_piasters || 0, taxPiasters: i.tax_piasters || 0
  })) });
  return { ...result, targetPiasters: result.monthlySalesTargetPiasters,
    achievementPercent: Number(result.salesAchievementPercent), taxExcludedPiasters: result.taxExcludedPiasters,
    shippingExcludedPiasters: result.shippingRevenueExcludedPiasters, missingSnapshotCount: invoices.length - known.length };
}

function sanitizeWorkshopOrderForRole(order, role) {
  if (role === 'admin') return order;
  const scope = order.accepted_scope || {};
  return {
    id: order.id, display_number: order.display_number, status: order.status, version: order.version,
    employee_id: order.employee_id, employee_name: order.employee_name, received_at:order.received_at,
    manufacturing_started_at:order.manufacturing_started_at, previewStages:order.previewStages,
    production_items: (order.production_items || []).map(i => ({
      id: i.id, description: i.description, required: i.required, quantity: i.quantity, good:i.good||0
    })),
    accepted_scope: {
      itemDescription: scope.itemDescription,
      quantity: scope.quantity,
      stageNames: scope.stageNames || []
    }
  };
}

const contracts = createPreviewContracts({
  getState: () => db,
  commit: next => { localStorage.setItem(STATE_KEY, JSON.stringify(next)); db = next; },
  uuid, now: nowIso, calculateUnifiedQuote, calculateSheetQuote, mappingPolicy: ACCOUNT_MAPPING_POLICY
});
window.madarPreviewMode = true;
// The image is generated locally for the preview and never represents a real uploaded file.
window.madarPreviewQualityImage = (fileId,orderId) => {
  const profile=getActiveProfile(),order=db.workshopOrders.find(o=>o.id===orderId);
  const file=(db.previewQualityEvidence||[]).find(f=>f.id===fileId && f.orderId===orderId && f.synthetic);
  if(!file || !order || !(profile.role==='admin'||profile.role==='operations' && order.employee_id===profile.employeeId))
    throw new Error('صورة المعاينة غير متاحة لهذا الدور.');
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="220" viewBox="0 0 480 220"><rect width="480" height="220" fill="#e5eaf0"/><rect x="80" y="40" width="320" height="110" rx="3" fill="#b6d4de" stroke="#31586b" stroke-width="5"/><rect x="100" y="60" width="280" height="70" fill="#e5eaf0" stroke="#31586b" stroke-width="2"/><text x="240" y="190" text-anchor="middle" font-size="18" fill="#31586b">SYNTHETIC QUALITY SAMPLE</text></svg>');
};
window.madarPreviewCheck = (command, payload = {}) => {
  if (!contracts.supports(command) || (command === 'quotation.clone' && payload.priceMode === 'current' &&
      !db.quotations.find(q=>q.id===payload.sourceQuotationId)?.unified_pricing?.products) ||
      (command === 'finance.catalog.save' && payload.kind !== 'mapping') ||
      (command === 'workshop.delivery.confirm' && (payload.evidenceFileId || payload.requireQualityPhoto)))
    throw new Error('العملية غير متاحة في المعاينة المعزولة. لم يتم تنفيذ أي تغيير.');
};

async function route(url, method = 'GET', rawBody = null) {
  const path = url.pathname;
  const q = url.searchParams;
  const profile = getActiveProfile();
  const body = rawBody ? (typeof rawBody === 'string' ? JSON.parse(rawBody || '{}') : rawBody) : {};
  if (method !== 'GET') {
    const allowed = new Set(['/api/v3/auth/sessions','/api/v3/auth/logout','/api/v3/sync/push',
      '/api/v3/workshop/cut-grid-v2','/api/v3/pricing/calculate-v2','/api/v3/pricing/calculate-unified',
      '/api/v3/workshop/compare-plans-v2','/api/v3/dashboard/layouts','/api/v3/dashboard/layouts/reset',
      '/api/v3/dashboard/rules','/api/v3/clients/quick']);
    if (method !== 'POST' || (!allowed.has(path) && !/^\/api\/v3\/clients\/[^/]+\/merge$/.test(path)))
      return errJson('PREVIEW_OPERATION_UNAVAILABLE', 'هذه العملية غير متاحة في المعاينة المعزولة. لم يتم تنفيذ أي تغيير.', 501);
  }
  const operationsReads = new Set(['/api/v3/health','/api/v3/setup/status','/api/v3/auth/me',
    '/api/v3/dashboard/overview','/api/v3/dashboard/layouts','/api/v3/v5/overview','/api/v3/search',
    '/api/v3/workshop/orders/admin','/api/v3/inventory/overview','/api/v3/inventory/offcuts','/api/v3/files/links',
    '/api/v3/v2-screens/technician','/api/v3/v2-screens/notifications']);
  const repReads = new Set(['/api/v3/health','/api/v3/setup/status','/api/v3/auth/me',
    '/api/v3/dashboard/overview','/api/v3/dashboard/layouts','/api/v3/v5/overview','/api/v3/search',
    '/api/v3/maintenance/directory']);
  const safeCalculations = new Set(['/api/v3/auth/sessions','/api/v3/auth/logout','/api/v3/sync/push',
    '/api/v3/workshop/cut-grid-v2','/api/v3/dashboard/layouts','/api/v3/dashboard/layouts/reset']);
  if (profile.role !== 'admin' && !(method === 'GET' ? (profile.role === 'operations' ? operationsReads : repReads).has(path) : safeCalculations.has(path)))
    return errJson('FORBIDDEN', 'هذا المسار غير متاح لهذا الدور في المعاينة.', 403);

  if (path === '/api/v3/health') return json({ status: 'preview-local', database: 'browser-localStorage', externalConnections: 'disabled' });
  if (path === '/api/v3/setup/status') return json({ setupRequired: false });
  if (path === '/api/v3/auth/sessions' && method === 'POST') return json({ status: 'authenticated', accessToken: 'preview-local-token-' + profile.role });
  if (path === '/api/v3/auth/me') return json({ profile });
  if (path === '/api/v3/auth/logout') return json({ status: 'ok' });

  // Real Owner Policy V2 engines!
  if (path === '/api/v3/workshop/cut-grid-v2' && method === 'POST') {
    try {
      const canSeeFinance = profile.role === 'admin';
      const res = calculateExactSheetGrid(canSeeFinance ? body : { ...body, sheetUnitCostPiasters: 0 });
      if (canSeeFinance) return json(res);
      const { materialChargePiasters: _hidden, ...safe } = res;
      return json(safe);
    } catch (e) {
      return errJson(e.code || 'POLICY_INPUT_INVALID', e.message, e.status || 400);
    }
  }
  if (path === '/api/v3/pricing/calculate-v2' && method === 'POST') {
    const denied = requireAdminRole(profile, 'محرك التسعير V2 متاح للمالك والإدارة المالية فقط.');
    if (denied) return denied;
    try { return json(calculateWorkshopPriceV2(body)); } catch (e) { return errJson(e.code || 'POLICY_INPUT_INVALID', e.message, e.status || 400); }
  }
  if (path === '/api/v3/pricing/calculate-unified' && method === 'POST') {
    const denied = requireAdminRole(profile, 'محرك التسعير الموحد متاح للمالك والإدارة المالية فقط.');
    if (denied) return denied;
    try { return json(calculateUnifiedQuote(body)); } catch (e) { return errJson(e.code || 'PRICING_INPUT_INVALID', e.message, e.status || 400); }
  }
  if (path === '/api/v3/v5/overview' && method === 'GET') {
    const v5 = db.v5 || { revaluations: [], shortages: [], refundObligations: [], attendanceRecords: [], attendanceConflicts: [], salaryCorrections: [], defectCases: [], changeOrders: [], reassignments: [], variances: [], tablePreferences: [], quotationAutosaves: [] };
    const isAdmin = profile.role === 'admin';
    const canOps = isAdmin || profile.role === 'operations';
    const visibleOrder = id => isAdmin || db.workshopOrders.some(o=>o.id===id && o.employee_id===profile.employeeId);
    const synthMaterials = db.materials.map((m) => {
      const bal = db.stockBalances.find((b) => b.materialId === m.id);
      const unitCost = bal && Number(bal.quantity) > 0 ? Math.round(Number(bal.valuePiasters) / Number(bal.quantity)) : 50000;
      return isAdmin
        ? { id: m.id, code: m.code, name: m.name, unit: m.unit, width: m.sheetWidthMm || null, length: m.sheetLengthMm || null, thickness: null, reference_unit_price_piasters: String(unitCost), actual_unit_cost_piasters: String(unitCost) }
        : { id: m.id, code: m.code, name: m.name, unit: m.unit, width: m.sheetWidthMm || null, length: m.sheetLengthMm || null, thickness: null };
    });
    return json({
      role: profile.role,
      revaluations: isAdmin ? (v5.revaluations || []) : [],
      shortages: canOps ? (v5.shortages || []).filter(s=>visibleOrder(s.workshop_order_id)).map((s) => isAdmin ? s : { id: s.id, workshop_order_id: s.workshop_order_id, material_id: s.material_id, shortage_quantity: s.shortage_quantity, cost_status: s.cost_status, status: s.status, recorded_at: s.recorded_at }) : [],
      refundObligations: isAdmin ? (v5.refundObligations || []) : [],
      attendanceRecords: isAdmin ? (v5.attendanceRecords || []) : [],
      attendanceConflicts: isAdmin ? (v5.attendanceConflicts || []) : [],
      salaryCorrections: isAdmin ? (v5.salaryCorrections || []) : [],
      defectCases: canOps ? (v5.defectCases || []).filter(d=>visibleOrder(d.workshop_order_id)).map((d) => isAdmin ? d : { id: d.id, workshop_order_id: d.workshop_order_id, case_kind: d.case_kind, product_label: d.product_label, affected_quantity: d.affected_quantity, reason: d.reason, decision: d.decision, status: d.status, created_at: d.created_at }) : [],
      changeOrders: canOps ? (v5.changeOrders || []).filter(c=>visibleOrder(c.workshop_order_id)).map((c) => isAdmin ? c : { id: c.id, workshop_order_id: c.workshop_order_id, title: c.title, description: c.description, status: c.status, requested_at: c.requested_at, decision_note: c.decision_note }) : [],
      reassignments: isAdmin ? (v5.reassignments || []) : [],
      variances: canOps ? (v5.variances || []).filter(v=>visibleOrder(v.workshop_order_id)).map((v) => isAdmin ? v : { id: v.id, workshop_order_id: v.workshop_order_id, variance_kind: v.variance_kind, quantity: v.quantity, description: v.description, recorded_at: v.recorded_at }) : [],
      tablePreferences: (v5.tablePreferences || []).filter((p) => p.user_id === profile.userId),
      quotationAutosaves: isAdmin ? (v5.quotationAutosaves || []).filter((d) => d.user_id === profile.userId) : [],
      archiveCatalog: isAdmin ? Object.fromEntries([
        ['client',db.clients],['material',db.materials],['employee',db.employees]
      ].map(([kind,rows]) => [kind,rows.filter(r => !r.status || r.status === 'active').map(r => ({
        id:r.id, label:r.name || r.full_name, status:r.status || 'active', version:r.version || 1
      }))])) : {},
      accountCatalog: isAdmin ? (db.previewAccounts || []) : [],
      accountMappings: isAdmin ? (db.previewMappings || Object.entries(ACCOUNT_MAPPING_POLICY).map(([key,d]) => ({
        id:key, mapping_key:key, label:d.label, requiredType:d.type, approved:false, account_id:null
      }))) : [],
      expenseCatalog: [],
      shipmentFinance: isAdmin ? (db.previewShipments || []).map(s => ({
        delivery_id:s.delivery_id, workshop_order_id:s.workshop_order_id, invoice_id:s.invoice_id,
        display_number:db.workshopOrders.find(o=>o.id===s.workshop_order_id)?.display_number,
        carrier_name:s.carrierName, billed:s.billed, declared:s.declared, cost:s.cost,
        events:(s.events || []).map(({id,kind,amount,parentId,caseId,active})=>({id,kind,amount,parentId,caseId,active}))
      })) : [],
      settlementPayments: isAdmin ? (db.previewPayments || []).map(p=>({
        id:p.id,document_number:p.document_number,amount:p.amount_piasters,
        allocations:p.allocations.map(a=>({invoiceId:a.invoiceId,amount:a.amountPiasters}))
      })) : [],
      settlementInvoices: isAdmin ? db.invoices.map(i=>({id:i.id,client_id:i.client_id,document_number:i.document_number,status:i.status,total:i.total_piasters})) : [],
      catalogs: {
        materials: canOps ? synthMaterials : [],
        clients: isAdmin ? db.clients.filter((c) => c.status === 'active').map((c) => ({ id: c.id, client_code: c.clientCode || c.code, name: c.name, phone: c.phone || '' })) : [],
        employees: canOps ? db.employees.map((e) => ({ id: e.id, employee_code: e.employee_code || e.code, full_name: e.full_name || e.name, status: e.status })) : [],
        workshopOrders: canOps ? db.workshopOrders.filter(o=>visibleOrder(o.id)||o.status==='queued').map((o) => ({ id: o.id, display_number: o.display_number, status: o.status })) : []
      }
    });
  }
  if (path.startsWith('/api/v3/clients/') && path.endsWith('/phone-history') && method === 'GET') {
    const denied = requireAdminRole(profile, 'سجل هواتف العميل متاح للمالك فقط.');
    if (denied) return denied;
    const cid = path.split('/')[4];
    const c = db.clients.find((x) => x.id === cid);
    if (!c) return errJson('CLIENT_NOT_FOUND', 'العميل غير موجود.', 404);
    return json({ client: c, phones: c.phones || [], mergeHistory: c.mergeHistory || [] });
  }
  if (path.startsWith('/api/v3/clients/') && path.endsWith('/merge') && method === 'POST') {
    const denied = requireAdminRole(profile, 'دمج العملاء متاح للمالك فقط.');
    if (denied) return denied;
    return json(contracts.mergeClients(path.split('/')[4], body, profile));
  }
  if (path === '/api/v3/search') {
    const qText = String(q.get('q') || '').trim().toLowerCase();
    if (!qText) return json({ query: '', results: [] });
    const out = [];
    if (profile.role === 'admin' || profile.role === 'operations') {
      for (const o of db.workshopOrders.filter(o=>profile.role==='admin' || !o.employee_id || o.employee_id===profile.employeeId || o.status==='queued')) {
        if (String(o.display_number || '').toLowerCase().includes(qText)) out.push({ entityType: 'workshop_order', id: o.id, label: o.display_number, status: o.status });
      }
    }
    if (profile.role === 'admin') {
      for (const c of db.clients) {
        if (c.status === 'active' && (String(c.name || '').toLowerCase().includes(qText) || String(c.code || '').toLowerCase().includes(qText))) out.push({ entityType: 'client', id: c.id, label: (c.code || '') + ' — ' + c.name });
      }
      for (const i of db.invoices) {
        if (String(i.document_number || '').toLowerCase().includes(qText)) out.push({ entityType: 'invoice', id: i.id, label: i.document_number, status: i.status, totalPiasters: String(i.total_piasters) });
      }
      for (const m of db.machines) {
        if (String(m.code || '').toLowerCase().includes(qText) || String(m.nameAr || '').toLowerCase().includes(qText)) out.push({ entityType: 'machine', id: m.id, label: (m.code || '') + ' ' + (m.nameAr || '') });
      }
    } else if (profile.role === 'rep') {
      const assignedIds = new Set(Array.isArray(profile.assignedMachineIds) ? profile.assignedMachineIds : []);
      for (const m of db.machines) {
        if (assignedIds.has(m.id) && (String(m.code || '').toLowerCase().includes(qText) || String(m.nameAr || '').toLowerCase().includes(qText))) out.push({ entityType: 'machine', id: m.id, label: (m.code || '') + ' ' + (m.nameAr || '') });
      }
    }
    return json({ query: qText, results: out.slice(0, 20) });
  }
  if (path === '/api/v3/workshop/compare-plans-v2' && method === 'POST') {
    const denied = requireAdminRole(profile, 'مقارنة خطط الصرف والتكلفة متاحة للمالك والإدارة المالية فقط.');
    if (denied) return denied;
    try { return json(compareCuttingPlansV2(body?.plans)); } catch (e) { return errJson(e.code || 'POLICY_INPUT_INVALID', e.message, e.status || 400); }
  }

  // Stage 03 Command Center & Layouts & Decision Rules
  if (path === '/api/v3/dashboard/command-center') {
    const denied = requireAdminRole(profile, 'مركز القيادة والقرارات متاح للمالك فقط.');
    if (denied) return denied;
    const fin = computeFinanceSummary();
    const selectedMonth = q.get('month') || db.meta.month;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedMonth)) return errJson('MONTH_INVALID', 'الشهر المحدد غير صالح.');
    fin.selectedMonth = selectedMonth;
    fin.debtAlertThresholds = [7, 14, 30];
    fin.workshopTargetKpi = workshopKpi(selectedMonth);
    const wkCounts = {
      queued: db.workshopOrders.filter((o) => o.status === 'queued' || o.status === 'approved').length,
      inProgress: db.workshopOrders.filter((o) => o.status === 'in_progress').length,
      qualityReview: db.workshopOrders.filter((o) => o.status === 'quality_review').length,
      ready: db.workshopOrders.filter((o) => o.status === 'ready').length,
      delivered: db.workshopOrders.filter((o) => o.status === 'delivered').length
    };
    const pendingApprovals = db.approvals.filter((a) => a.state === 'pending');
    const now = nowIso();
    return json({
      generatedAt: now,
      decisionBadgeCount: pendingApprovals.length,
      defaultLayout: { widgets: DEFAULT_WIDGETS, filters: { period: 'month', workshopExpanded: false } },
      layouts: loadLayouts(profile.role),
      attention: pendingApprovals,
      sources: {
        finance: { status: 'ok', checkedAt: now, data: fin },
        workshop: { status: 'ok', checkedAt: now, data: wkCounts },
        maintenance: { status: 'ok', checkedAt: now, data: { clients: db.clients.filter(c=>c.status==='active').length,
          areas: db.areas.length, machines: db.machines.length,
          activeCycles: (db.maintenanceCycles || []).filter(c=>c.status==='published').length,
          openCards: (db.maintenanceCards || []).filter(c=>c.status!=='completed').length,
          completedVisits: (db.maintenanceVisits || []).filter(v=>v.status==='completed').length,
          activeRepsToday: (db.maintenanceDutySessions || []).filter(s=>s.status==='active').length } },
        decisions: { status: 'ok', checkedAt: now, data: { pendingApprovals: pendingApprovals.length, pendingConflicts: 0 } }
      }
    });
  }
  if (path === '/api/v3/dashboard/layouts' && method === 'GET') {
    return json({ layouts: loadLayouts(profile.role) });
  }
  if (path === '/api/v3/dashboard/layouts' && method === 'POST') {
    const layouts = loadLayouts(profile.role);
    const saved = { id: body.id || uuid(), name: body.name || 'واجهة مخصصة', deviceScope: body.deviceScope || 'preview-browser', isActive: true, layout: body.layout || { widgets: DEFAULT_WIDGETS, filters: { period: 'month', workshopExpanded: false } }, updatedAt: nowIso() };
    const next = layouts.map((l) => ({ ...l, isActive: false })).filter((l) => l.id !== saved.id);
    next.unshift(saved);
    saveLayouts(profile.role, next);
    return json({ layout: saved, layouts: next }, 201);
  }
  if (path === '/api/v3/dashboard/layouts/reset' && method === 'POST') {
    const fresh = [{ id: 'layout-default', name: 'الواجهة الافتراضية', deviceScope: 'preview-browser', isActive: true, layout: { widgets: DEFAULT_WIDGETS, filters: { period: 'month', workshopExpanded: false } }, updatedAt: nowIso() }];
    saveLayouts(profile.role, fresh);
    return json({ layouts: fresh });
  }
  if (path === '/api/v3/dashboard/rules' && method === 'GET') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ rules: db.decisionRules });
  }
  if (path === '/api/v3/dashboard/rules' && method === 'POST') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    const conflict = db.decisionRules.find((r) => r.active && r.ruleKey === body.ruleKey && r.scopeType === (body.scopeType || 'global') && Number(r.priority) === Number(body.priority ?? 100) && r.id !== body.id);
    if (conflict) return errJson('RULE_PRIORITY_CONFLICT', 'توجد قاعدة أخرى بنفس النطاق والأولوية؛ يرجى تعديل الأولوية لحسم التعارض.', 409);
    const row = { id: body.id || uuid(), ruleKey: body.ruleKey, scopeType: body.scopeType || 'global', scopeRef: body.scopeRef || null, priority: Number(body.priority ?? 100), value: body.value || {}, active: body.active !== false, updatedAt: nowIso() };
    db.decisionRules = [row, ...db.decisionRules.filter((r) => r.id !== row.id)];
    saveState(db);
    return json({ rule: row }, 201);
  }

  if (path === '/api/v3/dashboard/overview') {
    const wk = {
      wk_queued: db.workshopOrders.filter((o) => o.status === 'queued' || o.status === 'approved').length,
      wk_in_progress: db.workshopOrders.filter((o) => o.status === 'in_progress').length,
      wk_ready: db.workshopOrders.filter((o) => o.status === 'ready').length,
      wk_delivered: db.workshopOrders.filter((o) => o.status === 'delivered').length
    };
    if (profile.role !== 'admin') return json({ operations: wk, finance: null });
    return json({
      operations: { clients: db.clients.length, areas: db.areas.length, machines: db.machines.length, active_cycles: 1, open_cards: 3, completed_visits: 12, ...wk, pending_conflicts: 0, pending_approvals: db.approvals.filter((a) => a.state === 'pending').length },
      finance: computeFinanceSummary()
    });
  }

  // Stage 04 Clients Master
  if (path === '/api/v3/clients/quick' && method === 'POST') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    const norm = normalizeEgyptianPhone(body.phone);
    if (!body.name || !norm) return errJson('CLIENT_INVALID', 'الاسم ورقم الموبايل مطلوبان.', 400);
    if (db.clients.some((c) => c.normalizedPhone === norm || (c.phones || []).some((p) => p.normalized_phone === norm))) {
      return errJson('CLIENT_PHONE_EXISTS', 'رقم الموبايل مسجل بالفعل لعميل آخر.', 409);
    }
    const id = uuid();
    const code = 'CL-' + String(db.clients.length + 1).padStart(3, '0');
    const branches = Array.isArray(body.branches) ? body.branches.map((b) => ({ id: uuid(), label: b.label || 'فرع', address: b.address || '' })) : [];
    const created = { id, clientCode: code, code, name: body.name, nameAr: body.name, phone: body.phone, normalizedPhone: norm, status: 'active', version: 1, phones: [{ raw_phone: body.phone, normalized_phone: norm, label: 'أساسي' }], branches };
    db.clients.unshift(created);
    saveState(db);
    return json(created, 201);
  }
  if (path === '/api/v3/clients/duplicates-review') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ totalGroups: 0, groups: [] });
  }
  const profileMatch = /^\/api\/v3\/clients\/([^/]+)\/profile$/.exec(path);
  if (profileMatch) {
    const c = db.clients.find((x) => x.id === decodeURIComponent(profileMatch[1]));
    if (!c) return errJson('NOT_FOUND', 'العميل غير موجود.', 404);
    const invs = db.invoices.filter((i) => i.client_id === c.id);
    const outstanding = invs.reduce((s, i) => s + Number(i.remaining_piasters || 0), 0);
    return json({
      client: { ...c, client_code: c.clientCode },
      phones: c.phones || [],
      branches: c.branches || [],
      quotations: db.quotations.filter((q) => q.client_id === c.id),
      maintenanceOrders: [],
      finance: profile.role === 'admin' ? { invoices: invs, balanceAlert: { hasBalance: outstanding > 0, outstandingPiasters: outstanding } } : null
    });
  }

  // Maintenance directory
  if (path === '/api/v3/admin/maintenance/cycle-references') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({
      clients: db.clients.filter((c) => c.status === 'active' && c.clientCode === 'CIB')
        .map((c) => ({ clientId: c.id, clientName: c.name })),
      areas: db.areas.filter((a) => a.status === 'active').map((a) => ({ areaId: a.id, areaName: a.name, clientId: a.clientId })),
      representatives: db.employees.filter((e) => e.id === 'prev-emp-3').map((e) => ({ employeeId: e.id, employeeName: e.name }))
    });
  }
  if (path === '/api/v3/admin/maintenance/cycles') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    if (method === 'GET') return json({ cycles: db.maintenanceCycles || [] });
    if (method === 'POST') {
      const client = db.clients.find((c) => c.id === body.clientId && c.status === 'active' && c.clientCode === 'CIB');
      if (!client || !/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(body.month || '')) return errJson('INVALID_CYCLE', 'اختر عميل CIB وشهرًا صحيحًا.');
      db.maintenanceCycles ||= [];
      let cycle = db.maintenanceCycles.find((c) => c.clientId === client.id && c.month === body.month);
      if (!cycle) {
        cycle = { cycleId: body.cycleId, clientId: client.id, clientName: client.name, month: body.month, status: 'draft', version: 1, orderCount: 0, cardCount: 0, publishedAreas: [] };
        db.maintenanceCycles.push(cycle);
        saveState(db);
      }
      return json({ cycle });
    }
  }
  if (path.startsWith('/api/v3/admin/maintenance/cycles/') && path.endsWith('/areas') && method === 'POST') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    const cycle = (db.maintenanceCycles || []).find((c) => c.cycleId === path.split('/')[6]);
    const area = db.areas.find((a) => a.id === body.areaId && a.clientId === cycle?.clientId && a.status === 'active');
    const rep = db.employees.find((e) => e.id === body.repEmployeeId && e.id === 'prev-emp-3');
    if (!cycle || !area || !rep) return errJson('INVALID_AREA', 'تعذر نشر المنطقة.');
    if (!cycle.publishedAreas.some((a) => a.areaId === area.id)) {
      cycle.publishedAreas.push({ areaId: area.id, areaName: area.name, repName: rep.name, orderId: uuid() });
      cycle.orderCount++;
      cycle.cardCount += db.machines.filter((m) => m.areaId === area.id && m.status === 'active').length;
      cycle.version++;
      saveState(db);
    }
    return json({ cycle });
  }
  if (path === '/api/v3/maintenance/directory') {
    const assigned = db.machines.filter(m => (profile.assignedMachineIds || []).includes(m.id));
    const lists = profile.role === 'rep' ? {
      machines: assigned.map(m => ({ id:m.id, code:m.code, nameAr:m.nameAr, clientId:m.clientId, areaId:m.areaId, siteId:m.siteId })),
      clients: db.clients.filter(c => assigned.some(m => m.clientId === c.id)).map(c => ({ id:c.id, code:c.code, name:c.name })),
      areas: db.areas.filter(a => assigned.some(m => m.areaId === a.id)).map(a => ({ id:a.id, clientId:a.clientId, name:a.name })),
      sites: db.sites.filter(s => assigned.some(m => m.siteId === s.id)).map(s => ({ id:s.id, clientId:s.clientId, name:s.name, address:s.address }))
    } : { clients: db.clients.filter(c => c.status === 'active'), areas: db.areas, sites: db.sites, machines: db.machines };
    return json({ items: lists[q.get('entity')] || [], hasMore: false, nextCursor: null });
  }
  if (path.startsWith('/api/v3/maintenance/machines/')) return json({ events: [], hasMore: false, nextCursor: null });
  if (path === '/api/v3/maintenance/reports/clients') return json({ clients: db.clients.map((c) => ({ id: c.id, code: c.clientCode, name: c.name })) });
  if (path === '/api/v3/maintenance/reports/candidates') return json({
    client: db.clients[0],
    cards: [{ cardId: 'card-1', machineCode: 'ATM-101', machineName: 'كابينة صراف التسعين 1', areaName: 'القاهرة الجديدة', visits: [{ visitId: 'visit-1', startedAt: db.meta.seededAt }], photos: [], reasons: [{ reasonVersionId: 'r-1', sourceVisitId: 'visit-1', label: 'فحص وصيانة دورية' }], actions: [{ actionTypeId: 'a-1', sourceVisitId: 'visit-1', label: 'تنظيف وتشغيل' }], internalNotes: [] }]
  });
  if (path === '/api/v3/maintenance/reports') return json({ reports: [] });
  if (path.includes('/maintenance/reports/') && path.endsWith('/export')) return binary('application/pdf');

  // Sales / Quotations / Invoices / Treasury
  if (path === '/api/v3/sales/clients') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ clients: db.clients.filter(c => c.status === 'active').map((c) => ({ id: c.id, client_code: c.clientCode, code: c.clientCode, name: c.name, phone: c.phone })) });
  }
  if (path === '/api/v3/sales/quotations') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    const statusFilter = q.get('status') || '';
    const rows = statusFilter ? db.quotations.filter((x) => x.status === statusFilter) : db.quotations;
    return json({ quotations: rows });
  }
  if (path === '/api/v3/sales/invoices' || path === '/api/v3/sales/invoices/') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ invoices: db.invoices });
  }
  const statementMatch=/^\/api\/v3\/sales\/customers\/([^/]+)\/statement$/.exec(path);
  if(statementMatch && method==='GET') {
    const denied=requireAdminRole(profile);if(denied)return denied;
    const client=db.clients.find(c=>c.id===decodeURIComponent(statementMatch[1]));
    if(!client)return errJson('NOT_FOUND','العميل غير موجود.',404);
    const invoices=db.invoices.filter(i=>i.client_id===client.id && !['cancelled','reversed'].includes(i.status));
    const sum=key=>invoices.reduce((s,i)=>s+Number(i[key]||0),0);
    return json({client,invoices,totals:{invoicedPiasters:sum('total_piasters'),paidPiasters:sum('paid_piasters'),
      refundedPiasters:0,remainingPiasters:sum('remaining_piasters')}});
  }
  if (path === '/api/v3/sales/overdue') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    const today = todayCairo();
    const list = db.invoices.filter((i) => i.status !== 'cancelled' && Number(i.remaining_piasters) > 0 && i.due_date && i.due_date < today)
      .map((i) => ({ clientId: i.client_id, clientName: i.client_name, documentNumber: i.document_number, dueDate: i.due_date, totalPiasters: i.total_piasters, remainingPiasters: i.remaining_piasters }));
    return json({ invoices: list });
  }
  if (path.endsWith('/pdf')) return binary('application/pdf');
  if (path === '/api/v3/treasury/overview') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    const fin = computeFinanceSummary();
    return json({ totals: { totalInPiasters: fin.treasuryInPiasters, totalOutPiasters: fin.treasuryOutPiasters, netPiasters: fin.treasuryNetPiasters, totalEntries: db.treasuryEntries.length }, entries: db.treasuryEntries });
  }
  if (path === '/api/v3/finance/profitability') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    const fin = computeFinanceSummary();
    return json({
      profitAndLoss: { revenuePiasters: fin.invoiceTotalPiasters, expensePiasters: fin.treasuryOutPiasters, netProfitPiasters: fin.invoiceTotalPiasters - fin.treasuryOutPiasters, profitMarginPercent: fin.invoiceTotalPiasters ? Number((((fin.invoiceTotalPiasters - fin.treasuryOutPiasters) / fin.invoiceTotalPiasters) * 100).toFixed(1)) : 0, markupOnCostPercent: 185 },
      treasury: { inflowPiasters: fin.treasuryInPiasters, outflowPiasters: fin.treasuryOutPiasters, netMovementPiasters: fin.treasuryNetPiasters },
      receivables: { invoicedPiasters: fin.invoiceTotalPiasters, allocatedPiasters: fin.invoicePaidPiasters, remainingPiasters: fin.receivablesPiasters, customerCreditPiasters: 0 },
      costCenters: [{ name: 'الورشة والتصنيع', revenuePiasters: fin.invoiceTotalPiasters, expensePiasters: fin.treasuryOutPiasters, allocatedAdminPiasters: 50000, profitBeforeAdminPiasters: fin.invoiceTotalPiasters - fin.treasuryOutPiasters, profitAfterAdminPiasters: fin.invoiceTotalPiasters - fin.treasuryOutPiasters - 50000, profitMarginPercent: 85, profitMarginAfterAdminPercent: 78 }],
      orderProfitability: [ ...db.workshopOrders.filter(o=>o.previewFinalCost).map(o=>{
        const inv=db.invoices.find(i=>i.id===o.invoice_id),revenue=Number(inv?.total_piasters||0)-Number(inv?.tax_piasters||0);
        const cost=Number(o.previewFinalCost.piasters),profit=revenue-cost;
        return {displayNumber:o.display_number,status:o.status,revenuePiasters:revenue,directCostPiasters:cost,
          directProfitPiasters:profit,profitMarginPercent:revenue?Number((profit/revenue*100).toFixed(2)):0,
          estimatedCostPiasters:o.previewFinalCost.estimatedPiasters};
      }),{ displayNumber: 'WO-2026-101', status: 'in_progress', revenuePiasters: 1000000, directCostPiasters: 350000, directProfitPiasters: 650000, profitMarginPercent: 65 }]
    });
  }

  // Workshop
  if (path === '/api/v3/workshop/orders/admin') {
    const statusFilter = q.get('status') || '';
    const list = (statusFilter ? db.workshopOrders.filter((o) => o.status === statusFilter) : db.workshopOrders)
      .filter(o => profile.role === 'admin' || !o.employee_id || o.employee_id === profile.employeeId || o.status === 'queued')
      .map((o) => sanitizeWorkshopOrderForRole(o, profile.role));
    return json({ orders: list });
  }
  if (path === '/api/v3/workshop/extra-costs') {
    const denied = requireAdminRole(profile, 'المصروفات الإضافية متاحة للمالك والإدارة المالية فقط.');
    if (denied) return denied;
    return json({ extraCosts: db.extraCosts });
  }
  if (path === '/api/v3/workshop/cut-plans/propose' && method === 'POST') {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 260"><rect x="10" y="10" width="580" height="240" fill="#f8f9ff" stroke="#003548" stroke-width="2"/><rect x="20" y="20" width="130" height="100" fill="#0e4d64" opacity="0.25" stroke="#003548"/><rect x="155" y="20" width="130" height="100" fill="#0e4d64" opacity="0.25" stroke="#003548"/><rect x="290" y="20" width="130" height="100" fill="#0e4d64" opacity="0.25" stroke="#003548"/><text x="300" y="220" text-anchor="middle" font-size="14" fill="#003548">معاينة تخطيط قص تجريبية — للعرض فقط</text></svg>';
    return json({ previews: [svg], dxfReviewFiles: ['0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n'] });
  }

  // Inventory & Custody
  if (path === '/api/v3/inventory/overview') {
    const admin = profile.role === 'admin';
    const safeMaterials = db.materials.filter(m => !m.status || m.status === 'active').map(m => admin ? m : ({
      id:m.id, code:m.code, name:m.name, unit:m.unit, sheetWidthMm:m.sheetWidthMm, sheetLengthMm:m.sheetLengthMm
    }));
    return json({
      stockBalances: admin ? db.stockBalances : db.stockBalances.map(b => ({ materialId:b.materialId, quantity:b.quantity, unit:b.unit, warehouseKind:b.warehouseKind })),
      lastActualPrices: admin ? db.stockBalances.filter((b) => b.unit === 'sheet' && Number(b.quantity) > 0).map((b) => ({ materialId: b.materialId, pricePiasters: Math.round(Number(b.valuePiasters) / Number(b.quantity)) })) : [],
      lastReferencePrices: admin ? db.stockBalances.filter((b) => b.unit === 'sheet' && Number(b.quantity) > 0).map((b) => ({ materialId: b.materialId, pricePiasters: Math.round(Number(b.valuePiasters) / Number(b.quantity)) })) : [],
      workshopMaterialPurchases: profile.role === 'admin' ? db.workshopPurchases : [],
      custodyAccounts: [],
      custodyMaterials: [],
      custodySettlements: [],
      offcuts: admin ? db.offcuts : db.offcuts.map(({ id, materialId, width, length, remainingArea, quality, status }) => ({ id, materialId, width, length, remainingArea, quality, status })),
      offcutCutConfirmations: [],
      recentStockMovements: admin ? (db.previewStockMovements||[]) : [],
      recentCustodyMovements: [],
      references: { truncated: {}, materials: safeMaterials, warehouses: db.warehouses,
        employees: admin ? db.employees : [], maintenanceOrders: [],
        workshopOrders: db.workshopOrders.filter(o=>admin || !o.employee_id || o.employee_id===profile.employeeId || o.status==='queued')
          .map(o => sanitizeWorkshopOrderForRole(o, profile.role)), costCenters: [] },
      truncated: {}
    });
  }
  if (path === '/api/v3/inventory/offcuts') return json({ candidates: profile.role === 'admin' ? db.offcuts :
    db.offcuts.map(({ id, materialId, width, length, remainingArea, quality, status }) => ({ id, materialId, width, length, remainingArea, quality, status })) });

  // Payroll
  if (path === '/api/v3/payroll/overview') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ runs: [{ id: 'run-1', month: db.meta.month, status: 'draft', employee_count: db.employees.length, total_net_piasters: 3400000 }], advances: [{ id: 'adv-1', employee_code: 'EMP-004', employee_name: db.employees[3].name, amount_piasters: 150000, status: 'open', issue_date: db.meta.today }], employees: db.employees });
  }
  if (path === '/api/v3/payroll/cost-centers') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ month: db.meta.month, costCenters: [{ code: 'WK', name: 'الورشة', employeeCount: 2, basicPiasters: 1800000, additionsPiasters: 100000, deductionsPiasters: 0, advancePiasters: 150000, netPiasters: 1750000 }] });
  }

  // Admin / Settings / Radar / V2 Screens
  if (path === '/api/v3/admin/users' || path === '/api/v3/admin/users/') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ users: [
      { id: 'prev-user-admin', login: 'preview-owner', employeeName: db.employees[0].name, roleLabel: ['مالك'], assignments: [{ role: 'admin', appCode: 'web' }], apps: ['web'], status: 'active', lastLoginAt: nowIso(), version: 1 },
      { id: 'prev-user-wk', login: 'preview-workshop', employeeName: db.employees[1].name, roleLabel: ['مسؤول ورشة'], assignments: [{ role: 'operations', appCode: 'web' }], apps: ['web'], status: 'active', lastLoginAt: nowIso(), version: 1 }
    ], hasMore: false, nextCursor: null });
  }
  if (path === '/api/v3/admin/devices') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ devices: [{ id: 'dev-preview', userLogin: 'preview-owner', appCode: 'web', platform: 'web', status: 'approved', registeredAt: db.meta.seededAt, version: 1 }], hasMore: false, nextCursor: null });
  }
  if (path === '/api/v3/admin/approvals') return json({ approvals: db.approvals, hasMore: false, nextCursor: null });
  if (path === '/api/v3/admin/conflicts') return json({ conflicts: [], hasMore: false, nextCursor: null });
  if (path === '/api/v3/admin/diagnostics') return json({ diagnostics: [], hasMore: false, nextCursor: null });
  if (path === '/api/v3/admin/releases') return json({ releases: [], hasMore: false, nextCursor: null });
  if (path === '/api/v3/admin/audit') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ events: db.auditEvents, hasMore: false, nextCursor: null });
  }
  if (path === '/api/v3/admin/health-center') return json({ checks: [{ label: 'وضع المعاينة التجريبية', status: 'synthetic', detail: 'تخزين محلي داخل المتصفح — لا يوجد خادم أو قاعدة بيانات.' }] });
  if (path === '/api/v3/admin/emergency/status') return json({ status: 'inactive', active: false });
  if (path === '/api/v3/admin/files/unlinked' || path === '/api/v3/admin/files/pending-scan') return json({ files: [] });
  if (path === '/api/v3/admin/employees/options') return json({ employees: db.employees.map((e) => ({ id: e.id, employeeCode: e.code, fullName: e.name, departmentName: e.departmentName })) });

  if (path === '/api/v3/supervisor/radar') return json({
    businessDate: db.meta.today,
    reps: [{ repId: 'prev-emp-3', employeeCode: 'EMP-003', repName: 'أحمد محمد (مندوب)', dutySessionId: 'duty-1', onDuty: true, signalStatus: 'fresh', motionStatus: 'moving', lastSignal: nowIso(), speedKmh: 26.4, lastLocation: { lat: 30.0294, lng: 31.4718, accuracy: 9 } }],
    overdueAttendance: [],
    maintenanceLocations: db.machines.slice(0, 4).map((m, i) => ({ machineId: m.id, machineCode: m.code, machineName: m.nameAr, areaName: m.areaName, clientCode: 'CIB', reviewStatus: 'approved', lat: sitesCoords(i)[0], lng: sitesCoords(i)[1] }))
  });
  if (path === '/api/v3/supervisor/location-confirmations') return json({ items: [] });
  if (path === '/api/v3/supervisor/qa/queue') return json({ items: [] });

  if (path === '/api/v3/v2-screens/notifications') return json({ notifications: profile.role === 'admin' ? db.notifications : db.notifications.filter((n) => n.kind === 'workshop') });
  if (path === '/api/v3/v2-screens/cut-templates') return json({ templates: [], workshopPurchases: profile.role === 'admin' ? db.workshopPurchases : [] });
  if (path === '/api/v3/v2-screens/purchases') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ purchases: db.workshopPurchases, suppliers: [] });
  }
  if (path === '/api/v3/v2-screens/accounting') {
    const denied = requireAdminRole(profile);
    if (denied) return denied;
    return json({ entries: [], accounts: [], periods: [{ month: db.meta.month, status: 'open' }] });
  }
  if (path === '/api/v3/v2-screens/settings') return json({ settings: { companyName: 'مدار — معاينة تجريبية', currency: 'EGP', timezone: 'Africa/Cairo' } });
  if (path === '/api/v3/v2-screens/attendance') return json({ records: [] });
  if (path === '/api/v3/v2-screens/archive-employees') return json({ orders: [], employees: db.employees, incidents: [] });
  if (path === '/api/v3/v2-screens/photo-review') return json({ queue: [] });
  if (path === '/api/v3/v2-screens/technician') return json({ orders: db.workshopOrders
    .filter(o=>profile.role==='admin' || !o.employee_id || o.employee_id===profile.employeeId || o.status==='queued')
    .map((o) => sanitizeWorkshopOrderForRole(o, 'operations')) });
  if (path === '/api/v3/v2-screens/maintenance/catalog') return json({ categories: [], reasons: [], actionTypes: [] });

  if (path === '/api/v3/erp/finance/targets') {
    const fin = computeFinanceSummary();
    const kpi = workshopKpi(db.meta.month);
    return json({
      targets: [{ id: 'tgt-1', effectiveMonth: db.meta.month, salesTargetPiasters: '150000000', fixedExpenseBudgetPiasters: '50000000', notes: 'مستهدف الورشة الشهري (معاينة)', version: 1 }],
      achievement: { month: db.meta.month, configured: true, salesTargetPiasters: '150000000', billedSalesPiasters: kpi.netWorkshopSalesPiasters, collectedCashPiasters: String(fin.invoicePaidPiasters), salesAchievementPercent: kpi.achievementPercent, collectionAchievementPercent: Number(((fin.invoicePaidPiasters / 150000000) * 100).toFixed(2)), fixedExpenseBudgetPiasters: '50000000', actualExpensesPiasters: String(fin.treasuryOutPiasters), expenseUsagePercent: Number(((fin.treasuryOutPiasters / 50000000) * 100).toFixed(2)), notes: 'بيانات معاينة صناعية' }
    });
  }
  if (path === '/api/v3/erp/workshop/cost-comparison') {
    const denied=requireAdminRole(profile);if(denied)return denied;
    return json({orders:db.workshopOrders.filter(o=>o.previewFinalCost).map(o=>({id:o.id,displayNumber:o.display_number,...o.previewFinalCost}))});
  }
  if (path === '/api/v3/files/links') {
    const order=db.workshopOrders.find(o=>o.id===q.get('entityId'));
    if(q.get('entityType')!=='workshop_order'||!order||!(profile.role==='admin'||profile.role==='operations'&&order.employee_id===profile.employeeId))
      return errJson('FORBIDDEN','الملفات غير متاحة لهذا الدور.',403);
    return json({links:(db.previewQualityEvidence||[]).filter(f=>f.orderId===order.id)});
  }
  if (path === '/api/v3/erp/workshop/job-templates') return json({ templates: [] });
  if (path === '/api/v3/erp/inventory/stock-counts') return json({ counts: [] });
  if (path === '/api/v3/erp/inventory/custody') return json({ accounts: [] });
  if (path === '/api/v3/erp/finance/workshop-service-expenses') return json({ expenses: [], totalPostedPiasters: '0' });
  if (path === '/api/v3/erp/operations/n8n/status') return json({ enabled: false, targetHost: null, secretConfigured: false, recentDeliveries: [] });
  if (path === '/api/v3/erp/operations/support-reports') return json({ reports: [] });

  if (path === '/api/v3/sync/push' && method === 'POST') {
    if (!Array.isArray(body.operations) || !body.operations.length) return errJson('SYNC_ENVELOPE_INVALID', 'أرسل قائمة عمليات صالحة.');
    const results = body.operations.map((op, index) => ({ index, operationId: op?.envelope?.operationId,
      response: contracts.dispatch(op, profile) }));
    return json({ results });
  }

  return errJson('PREVIEW_ENDPOINT_UNAVAILABLE', 'هذا المسار غير متاح في وضع المعاينة الثابتة.', 501);
}

function sitesCoords(i) {
  return [[30.0294, 31.4718], [30.0294, 31.4718], [29.9602, 31.2569], [30.0172, 31.4112]][i] || [30.0444, 31.2357];
}

// Intercept ALL /api/v3/* calls + hard-block accidental external calls
window.fetch = async (input, init = {}) => {
  let url;
  try { url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, location.href); }
  catch { return errJson('PREVIEW_REQUEST_INVALID', 'طلب المعاينة غير صالح.', 400); }
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/v3/'))
    return errJson('PREVIEW_EXTERNAL_BLOCKED', 'المعاينة معزولة ولا ترسل طلبات خارجها.', 503);
  try {
    const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    if (typeof input === 'object' && !(input instanceof URL) && input.body && init.body === undefined)
      return errJson('PREVIEW_REQUEST_UNAVAILABLE', 'صيغة الطلب غير مدعومة في المعاينة.', 501);
    const before = method === 'GET' ? null : structuredClone(db);
    try {
      const response = await route(url, method, init.body || null);
      if (!response.ok && before) db = before;
      return response;
    } catch (e) {
      if (before) db = before;
      throw e;
    }
  } catch (e) {
    return json({ error: { code:e.code || 'PREVIEW_REQUEST_INVALID',
      message:e.code ? e.message : 'تعذر تنفيذ الطلب التجريبي.',
      ...(e.mergeConflicts ? {details:{mergeConflicts:e.mergeConflicts}} : {}) } }, e.status || 400);
  }
};

// Wire Preview Banner controls (Role Switcher + Reset Data)
function initBanner() {
  const select = document.querySelector('#preview-role-switch');
  const reset = document.querySelector('#preview-reset-btn');
  if (select) {
    select.value = getActiveRole();
    select.addEventListener('change', () => {
      const next = select.value;
      localStorage.setItem(ROLE_KEY, next);
      localStorage.setItem(TOKEN_KEY, 'preview-local-token-' + next);
      localStorage.removeItem(SECTION_KEY);
      if (window.history?.replaceState) window.history.replaceState({}, '', '/');
      location.reload();
    });
  }
  if (reset) {
    reset.addEventListener('click', () => {
      localStorage.removeItem(STATE_KEY);
      localStorage.removeItem(LAYOUT_KEY);
      localStorage.removeItem(SECTION_KEY);
      location.reload();
    });
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBanner);
else initBanner();

// Auto-login demo session on first arrival
if (!localStorage.getItem(TOKEN_KEY)) {
  localStorage.setItem(TOKEN_KEY, 'preview-local-token-' + getActiveRole());
}

const loginAutomation = new MutationObserver(() => {
  const form = document.querySelector('#login-form');
  if (!form || form.dataset.previewAutofill) return;
  form.dataset.previewAutofill = 'true';
  const login = form.querySelector('#login');
  const password = form.querySelector('#password');
  if (login) login.value = getActiveProfile().login;
  if (password) password.value = 'preview-only';
  const note = document.createElement('p');
  note.className = 'login-tip';
  note.textContent = 'دخول تجريبي تلقائي — جميع البيانات صناعية ومحفوظة في متصفحك فقط.';
  form.querySelector('button[type="submit"]')?.before(note);
  queueMicrotask(() => form.requestSubmit());
});
loginAutomation.observe(document.documentElement, { childList: true, subtree: true });
