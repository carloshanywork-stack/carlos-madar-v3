import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = resolve(root, 'apps/web');
const src = resolve(root, 'src');
const previewName = process.env.MADAR_PREVIEW_NAME;
if (previewName && !/^[a-z0-9-]+$/.test(previewName)) throw new Error('Invalid local preview name');
const output = resolve(root, '.artifacts', previewName || 'vercel-preview');

// Named verification outputs are created separately and never replace existing work.
if (previewName) {
  await mkdir(resolve(root, '.artifacts'), { recursive: true });
  await mkdir(output);
} else {
  await rm(output, { recursive: true, force: true });
}
await mkdir(resolve(output, 'assets/fonts'), { recursive: true });
await mkdir(resolve(output, 'assets/policy/core'), { recursive: true });
await mkdir(resolve(output, 'assets/policy/workshop'), { recursive: true });

// 1. Copy every web asset (including navigation.mjs and preview-mode.css)
const webAssets = [
  'index.html',
  'assets/app.css',
  'assets/app.mjs',
  'assets/navigation.mjs',
  'assets/gps-track-presentation.mjs',
  'assets/command-source-status.mjs',
  'assets/supervisor-map.mjs',
  'assets/v2-screens.mjs',
  'assets/erp-panels.mjs',
  'assets/v5-workflows.mjs',
  'assets/quote-draft-recovery.mjs',
  'assets/preview-mode.css',
  'assets/favicon.svg'
];
for (const file of webAssets) {
  await copyFile(resolve(web, file), resolve(output, file));
}
await copyFile(resolve(web, 'assets/favicon.svg'), resolve(output, 'favicon.ico'));
for (const font of await readdir(resolve(web, 'assets/fonts'))) {
  if (font.endsWith('.woff2')) {
    await copyFile(resolve(web, 'assets/fonts', font), resolve(output, 'assets/fonts', font));
  }
}

// 2. Copy REAL pure calculation engines (zero duplication, browser-safe ES modules)
await copyFile(resolve(src, 'core/api-errors.mjs'), resolve(output, 'assets/policy/core/api-errors.mjs'));
await copyFile(resolve(src, 'workshop/owner-policy-v2.mjs'), resolve(output, 'assets/policy/workshop/owner-policy-v2.mjs'));
await copyFile(resolve(src, 'workshop/mixed-sheet-allocation.mjs'), resolve(output, 'assets/policy/workshop/mixed-sheet-allocation.mjs'));
await copyFile(resolve(src, 'workshop/rectangular-remainders.mjs'), resolve(output, 'assets/policy/workshop/rectangular-remainders.mjs'));
await copyFile(resolve(src, 'workshop/packaging-calculator.mjs'), resolve(output, 'assets/policy/workshop/packaging-calculator.mjs'));
await copyFile(resolve(src, 'workshop/unified-pricing-engine.mjs'), resolve(output, 'assets/policy/workshop/unified-pricing-engine.mjs'));
await copyFile(resolve(src, 'workshop/sheet-quote-pricing.mjs'), resolve(output, 'assets/policy/workshop/sheet-quote-pricing.mjs'));

// 3. Inject Preview Mode stylesheet + banner + localStorage-backed shim into index.html
const htmlPath = resolve(output, 'index.html');
let html = await readFile(htmlPath, 'utf8');
html = html.replace(
  '<link rel="stylesheet" href="/assets/app.css">',
  '<link rel="stylesheet" href="/assets/app.css">\n    <link rel="stylesheet" href="/assets/preview-mode.css">'
);
html = html.replace(
  '<body>',
  '<body class="has-preview-banner">'
);
const previewHeader = `    <aside id="preview-banner" role="status" dir="rtl" aria-label="وضع المعاينة التجريبية">
      <div class="preview-meta">
        <span class="preview-pill">● وضع المعاينة التجريبية (Preview Mode)</span>
        <span class="preview-desc">بيانات صناعية مترابطة محفوظة بالمتصفح فقط — لا يوجد اتصال بالسيرفر الرئيسي أو الإنتاج.</span>
      </div>
      <div class="preview-controls">
        <label class="preview-role-label" for="preview-role-switch">الدور التجريبي:</label>
        <select id="preview-role-switch" class="preview-role-select" aria-label="اختيار الدور التجريبي">
          <option value="admin">مالك (Administrator)</option>
          <option value="operations">مسؤول ورشة (Workshop Supervisor)</option>
          <option value="rep">مندوب ميداني (Representative)</option>
        </select>
        <button id="preview-reset-btn" class="preview-reset-btn" type="button">إعادة البيانات الأصلية</button>
      </div>
    </aside>`;
const updatedHtml = html.replace(
  '    <script type="module" src="/assets/app.mjs"></script>',
  `    <script type="module" src="/assets/preview-shim.mjs"></script>\n    <script type="module" src="/assets/app.mjs"></script>`
).replace(
  '<body class="has-preview-banner">',
  `<body class="has-preview-banner">\n${previewHeader}`
);
if (updatedHtml === html) throw new Error('Could not inject preview banner and shim into index.html.');
await writeFile(htmlPath, updatedHtml);

await writeFile(resolve(output, 'README.txt'), [
  'MADAR V3 — Isolated Preview Mode (Vercel Preview)',
  'This deployment is a 100% browser-local synthetic preview.',
  'It reuses the real web shell (system/apps/web) and the real owner-policy-v2.mjs calculation engine.',
  'There is NO connection to any backend API, Ubuntu server, database, MADAR V2, or production environment.',
  'All interactive changes persist strictly in your browser localStorage and can be reset at any time.',
  ''
].join('\n'));

const previewShim = `import {
  calculateExactSheetGrid,
  calculateWorkshopPriceV2,
  compareCuttingPlansV2
} from './policy/workshop/owner-policy-v2.mjs';
import { calculateSheetQuote } from './policy/workshop/sheet-quote-pricing.mjs';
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
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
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
  }).join('').replace(/[^\\d]/g, '');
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
    return { userId: 'prev-user-rep', employeeId: 'prev-emp-3', login: 'preview-rep', role: 'rep', permissionCodes: REP_PERMS, fullName: 'أحمد محمد (مندوب ميداني)' };
  }
  return { userId: 'prev-user-admin', employeeId: 'prev-emp-1', login: 'preview-owner', role: 'admin', permissionCodes: ADMIN_PERMS, fullName: 'المالك (معاينة)' };
}

function buildInitialState() {
  const today = todayCairo();
  const month = today.slice(0, 7);
  const now = '2026-12-24T10:30:00.000Z';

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

  const invoices = [
    { id: 'inv-101', client_id: 'c-1001', client_name: clients[0].name, document_number: 'INV-2026-0101', status: 'partially_paid', total_piasters: 1000000, paid_piasters: 400000, remaining_piasters: 600000, due_date: '2026-12-10', issued_at: now, created_at: now, version: 1, items: [{ description: 'تجديد واجهة كابينة صراف ATM', quantity: '2', unit_price_piasters: 500000 }] },
    { id: 'inv-102', client_id: 'c-1004', client_name: clients[3].name, document_number: 'INV-2026-0102', status: 'paid', total_piasters: 520000, paid_piasters: 520000, remaining_piasters: 0, due_date: '2026-12-20', issued_at: now, created_at: now, version: 1, items: [{ description: 'لافتة مضيئة داخلية + محول 24V', quantity: '1', unit_price_piasters: 520000 }] },
    { id: 'inv-103', client_id: 'c-1002', client_name: clients[1].name, document_number: 'INV-2026-0103', status: 'issued', total_piasters: 480000, paid_piasters: 0, remaining_piasters: 480000, due_date: '2026-12-28', issued_at: now, created_at: now, version: 1, items: [{ description: 'أرفف أكريليك شفافة', quantity: '6', unit_price_piasters: 80000 }] },
    { id: 'inv-104', client_id: 'c-1003', client_name: clients[2].name, document_number: 'INV-2026-0104', status: 'paid', total_piasters: 300000, paid_piasters: 300000, remaining_piasters: 0, due_date: '2026-12-05', issued_at: now, created_at: now, version: 1, items: [{ description: 'تقطيع CNC مخصص', quantity: '1', unit_price_piasters: 300000 }] }
  ];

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
  try { localStorage.setItem(STATE_KEY, JSON.stringify(st)); } catch {}
}

function loadLayouts(role) {
  try {
    const all = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}');
    if (Array.isArray(all[role]) && all[role].length) return all[role];
  } catch {}
  return [{ id: 'layout-default', name: 'الواجهة الافتراضية', deviceScope: 'preview-browser', isActive: true, layout: { widgets: DEFAULT_WIDGETS, filters: { period: 'month', workshopExpanded: false } }, updatedAt: nowIso() }];
}

function saveLayouts(role, layouts) {
  try {
    const all = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}');
    all[role] = layouts;
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(all));
  } catch {}
}

let db = loadState();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const errJson = (code, message, status = 400) => json({ error: { code, message } }, status);
const binary = (type) => new Response(new Uint8Array([37,80,68,70,45,49,46,52,10,37,83,89,78,84,72,69,84,73,67,10]), { headers: { 'content-type': type } });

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

function sanitizeWorkshopOrderForRole(order, role) {
  if (role === 'admin') return order;
  const scope = order.accepted_scope || {};
  return {
    ...order,
    accepted_scope: {
      itemDescription: scope.itemDescription,
      quantity: scope.quantity,
      stageNames: scope.stageNames || []
    }
  };
}

function applySyncOp(op, profile) {
  const cmd = op?.command || op?.type;
  const payload = op?.payload || {};
  const today = todayCairo();
  const now = nowIso();

  if (cmd === 'quotation.create') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'إنشاء عروض الأسعار للمالك فقط.' };
    const items = Array.isArray(payload.items) && payload.items.length ? payload.items : [{ description: payload.description || 'بند تجريبي', quantity: payload.quantity || 1, unitPricePiasters: payload.unitPricePiasters || 100000 }];
    const total = items.reduce((s, it) => s + Math.round(Number(it.quantity) * Number(it.unitPricePiasters)), 0);
    let sheetCalculation = null;
    if (payload.sheetPricing !== undefined) {
      sheetCalculation = calculateSheetQuote(payload.sheetPricing);
      if (items.length !== 1 || Number(items[0].quantity) !== payload.sheetPricing.quantity
          || Number(items[0].unitPricePiasters) !== sheetCalculation.unitPricePiasters
          || payload.sheetPricing.materials.some((m) => !db.materials.some((c) => c.id === m.materialId && c.unit === 'sheet'))) {
        throw { code: 'QUOTE_SHEET_PRICE_MISMATCH', status: 400, message: 'راجع حساب الخامات قبل الحفظ.' };
      }
    }
    let unifiedCalculation = null;
    if (payload.unifiedPricing !== undefined) {
      unifiedCalculation = calculateUnifiedQuote(payload.unifiedPricing);
      if (payload.expectedTotals) {
        for (const k of ['netSaleBeforeTaxPiasters', 'grandTotalWithTaxPiasters', 'shippingContributionPiasters', 'workshopSalesKpiPiasters']) {
          if (payload.expectedTotals[k] !== undefined && String(payload.expectedTotals[k]) !== String(unifiedCalculation[k])) {
            throw { code: 'QUOTE_CALC_MISMATCH', status: 409, message: 'القيم المحسوبة لم تعد مطابقة لآخر مدخلات العرض؛ أعد الحساب قبل الحفظ.' };
          }
        }
      }
      if (unifiedCalculation.belowMarginThreshold && (!payload.lowMarginApproval?.approved || String(payload.lowMarginApproval?.reason || '').trim().length < 3)) {
        throw { code: 'MARGIN_APPROVAL_REQUIRED', status: 409, message: 'الهامش أقل من 25%؛ يلزم اعتماد صريح من المالك مع سبب موثق.' };
      }
    }
    const client = db.clients.find((c) => c.id === payload.clientId) || null;
    const row = {
      id: op.entityId || uuid(),
      display_number: payload.displayNumber || ('QT-' + Math.floor(1000 + Math.random() * 9000)),
      client_id: client?.id || null,
      client_name: client?.name || 'عميل نقدي',
      item_description: items[0].description,
      quantity: String(items[0].quantity),
      items: items.map((it) => ({ description: it.description, quantity: String(it.quantity), unit_price_piasters: Number(it.unitPricePiasters) })),
      ...(sheetCalculation ? { sheet_pricing: payload.sheetPricing, sheet_calculation: sheetCalculation } : {}),
      line_total_piasters: total,
      items_count: items.length,
      valid_until: payload.validUntil || null,
      status: 'draft',
      version: 1,
      work_order_id: null, work_order_number: null,
      invoice_id: null, invoice_number: null,
      created_at: now
    };
    db.quotations.unshift(row);
    saveState(db);
    return { status: 'applied', entityVersion: 1, quotationId: row.id, displayNumber: row.display_number };
  }

  if (cmd === 'quotation.present') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'تقديم العروض للمالك فقط.' };
    const q = db.quotations.find((x) => x.id === (payload.quotationId || op.entityId));
    if (!q) throw { code: 'QUOTE_NOT_FOUND', status: 404, message: 'العرض غير موجود.' };
    q.status = 'presented'; q.version += 1;
    saveState(db);
    return { status: 'applied', entityVersion: q.version, quotationId: q.id };
  }

  if (cmd === 'quotation.approve') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'اعتماد العروض للمالك فقط.' };
    const q = db.quotations.find((x) => x.id === (payload.quotationId || op.entityId));
    if (!q) throw { code: 'QUOTE_NOT_FOUND', status: 404, message: 'العرض غير موجود.' };
    if (q.work_order_id) return { status: 'applied', duplicate: true, workOrderId: q.work_order_id, documentNumber: q.invoice_number };
    const woId = uuid();
    const invId = uuid();
    let invoiceSequence = 101;
    while (db.invoices.some((i) => i.document_number === 'INV-2026-' + String(invoiceSequence).padStart(4, '0'))) invoiceSequence++;
    const docNum = 'INV-2026-' + String(invoiceSequence).padStart(4, '0');
    let orderSequence = 101;
    while (db.workshopOrders.some((o) => o.display_number === 'WO-2026-' + orderSequence)) orderSequence++;
    const woNum = 'WO-2026-' + orderSequence;
    const deposit = Math.max(0, Number(payload.depositAmountPiasters || 0));
    if (deposit === 0 && !String(payload.depositExemptionReason || '').trim()) throw { code: 'QUOTE_EXEMPTION_REQUIRED', status: 400, message: 'سجل سبب الاستثناء بدون عربون.' };
    const invoiceTotal = Number(q.sheet_calculation?.totalPiasters ?? q.line_total_piasters);
    if (deposit > invoiceTotal) throw { code: 'QUOTE_DEPOSIT_EXCEEDS_TOTAL', status: 400, message: 'قيمة العربون أكبر من إجمالي الفاتورة.' };

    const wo = {
      id: woId, display_number: woNum, status: 'queued', version: 1,
      employee_id: null, employee_name: null,
      accepted_scope: { itemDescription: q.item_description, quantity: Number(q.quantity || 1), stageNames: ['design', 'cut', 'assembly', 'finishing', 'packaging'] }
    };
    const inv = {
      id: invId, client_id: q.client_id || db.clients[0].id, client_name: q.client_name,
      quotation_id: q.id, quotation_number: q.display_number, work_order_id: woId,
      source: 'workshop_quote',
      document_number: docNum,
      status: deposit === 0 ? 'issued' : (deposit >= invoiceTotal ? 'paid' : 'partially_paid'),
      total_piasters: invoiceTotal, paid_piasters: deposit,
      tax_piasters: invoiceTotal - q.line_total_piasters,
      remaining_piasters: invoiceTotal - deposit,
      due_date: today, issued_at: now, created_at: now, version: 1,
      items: q.items || [{ description: q.item_description, quantity: String(q.quantity || 1), unit_price_piasters: Math.round(q.line_total_piasters / Math.max(1, Number(q.quantity || 1))) }]
    };
    let receiptNumber = null;
    if (deposit > 0) {
      receiptNumber = 'REC-' + docNum;
      db.treasuryEntries.unshift({ id: uuid(), direction: 'in', kind: 'sales_payment', amount_piasters: deposit, status: 'posted', occurred_at: now, description: 'عربون ' + docNum + ' — ' + q.client_name });
    }
    q.status = 'converted'; q.version += 1;
    q.work_order_id = woId; q.work_order_number = woNum;
    q.invoice_id = invId; q.invoice_number = docNum;
    db.workshopOrders.unshift(wo);
    db.invoices.unshift(inv);
    saveState(db);
    return { status: 'applied', workOrderId: woId, workOrderNumber: woNum, invoiceId: invId, documentNumber: docNum, depositAmountPiasters: deposit, depositReceiptNumber: receiptNumber, details: { documentNumber: docNum, depositReceiptNumber: receiptNumber } };
  }

  if (cmd === 'sales.payment.collect') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'التحصيل للمالك فقط.' };
    const amt = Number(payload.amountPiasters || 0);
    if (!Number.isSafeInteger(amt) || amt <= 0) throw { code: 'SALES_AMOUNT_INVALID', status: 400, message: 'المبلغ لازم يكون أكبر من صفر.' };
    const allocations = Array.isArray(payload.allocations) ? payload.allocations : [];
    if (allocations.length === 0) throw { code: 'SALES_ALLOCATION_REQUIRED', status: 400, message: 'اختيار الفواتير المخصصة يدويًا مطلوب.' };
    let allocSum = 0;
    const targets = [];
    for (const alloc of allocations) {
      const inv = db.invoices.find((i) => i.id === alloc.invoiceId);
      const a = Number(alloc.amountPiasters || 0);
      if (!inv) throw { code: 'SALES_INVOICE_NOT_FOUND', status: 404, message: 'إحدى الفواتير المحددة غير موجودة.' };
      if (!Number.isSafeInteger(a) || a <= 0) throw { code: 'SALES_AMOUNT_INVALID', status: 400, message: 'مبلغ التخصيص غير صالح.' };
      if (a > Number(inv.remaining_piasters || 0)) throw { code: 'SALES_OVERPAYMENT_FORBIDDEN', status: 409, message: 'لا يُسمح بتحصيل أكبر من المتبقي على الفاتورة.' };
      allocSum += a;
      targets.push({ inv, a });
    }
    if (allocSum !== amt) throw { code: 'SALES_ALLOCATION_MISMATCH', status: 400, message: 'مجموع التخصيصات لازم يساوي مبلغ السند.' };
    for (const { inv, a } of targets) {
      inv.paid_piasters += a;
      inv.remaining_piasters = Math.max(0, inv.total_piasters - inv.paid_piasters);
      inv.status = inv.remaining_piasters === 0 ? 'paid' : 'partially_paid';
    }
    db.treasuryEntries.unshift({ id: uuid(), direction: 'in', kind: 'sales_payment', amount_piasters: amt, status: 'posted', occurred_at: now, description: 'سند تحصيل تجريبي' });
    saveState(db);
    return { status: 'applied', amountPiasters: amt, entityVersion: 1 };
  }

  if (cmd === 'sales.invoice.quick-issue') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'إصدار الفواتير للمالك فقط.' };
    const items = Array.isArray(payload.items) && payload.items.length ? payload.items : [{ description: 'فاتورة مباشرة', quantity: '1', unitPricePiasters: 100000 }];
    const subtotal = items.reduce((s, it) => s + Math.round(Number(it.quantity) * Number(it.unitPricePiasters)), 0);
    const disc = Number(payload.discountPiasters || 0);
    const total = Math.max(100, subtotal - disc);
    const client = db.clients.find((c) => c.id === payload.clientId) || db.clients[0];
    const docNum = 'INV-2026-' + String(db.invoices.length + 101).padStart(4, '0');
    const inv = { id: op.entityId || uuid(), client_id: client.id, client_name: client.name, document_number: docNum, status: 'issued', total_piasters: total, paid_piasters: 0, remaining_piasters: total, due_date: payload.dueDate || today, issued_at: now, created_at: now, version: 1, items };
    db.invoices.unshift(inv);
    saveState(db);
    return { status: 'applied', invoiceId: inv.id, documentNumber: docNum, totalPiasters: total, details: { documentNumber: docNum } };
  }

  if (cmd === 'workshop.order.assign') {
    const o = db.workshopOrders.find((x) => x.id === (payload.workOrderId || op.entityId));
    const emp = db.employees.find((e) => e.id === payload.employeeId);
    if (!o || !emp) throw { code: 'WORKSHOP_ORDER_NOT_FOUND', status: 404, message: 'الأمر أو الموظف غير موجود.' };
    o.employee_id = emp.id; o.employee_name = emp.name; o.status = 'queued'; o.version += 1;
    saveState(db);
    return { status: 'applied', entityVersion: o.version };
  }

  if (cmd === 'workshop.order.accept') {
    const o = db.workshopOrders.find((x) => x.id === op.entityId);
    if (!o) throw { code: 'WORKSHOP_ORDER_NOT_FOUND', status: 404, message: 'الأمر غير موجود.' };
    o.status = 'in_progress'; o.version += 1;
    saveState(db);
    return { status: 'applied', entityVersion: o.version };
  }

  if (cmd === 'workshop.order.complete') {
    const o = db.workshopOrders.find((x) => x.id === op.entityId);
    if (!o) throw { code: 'WORKSHOP_ORDER_NOT_FOUND', status: 404, message: 'الأمر غير موجود.' };
    o.status = 'ready'; o.version += 1;
    saveState(db);
    return { status: 'applied', entityVersion: o.version };
  }

  if (cmd === 'workshop.delivery.confirm') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'اعتماد التسليم للمالك فقط.' };
    const o = db.workshopOrders.find((x) => x.id === op.entityId);
    if (!o || o.status !== 'ready') throw { code: 'WORKSHOP_ORDER_NOT_READY', status: 409, message: 'أمر الورشة لازم يكون جاهز قبل التسليم.' };
    if (payload.requireQualityPhoto === true && !payload.evidenceFileId) {
      throw { code: 'WORKSHOP_QUALITY_PHOTO_REQUIRED', status: 409, message: 'لازم إرفاق معرّف صورة جودة نهائية أو اختيار استثناء موثق قبل اعتماد التسليم.' };
    }
    o.status = 'delivered'; o.version += 1;
    saveState(db);
    return { status: 'applied', entityVersion: o.version };
  }

  if (cmd === 'workshop.order.cancel') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'الإلغاء والتسوية للمالك فقط.' };
    const o = db.workshopOrders.find((x) => x.id === op.entityId);
    if (!o) throw { code: 'WORKSHOP_ORDER_NOT_FOUND', status: 404, message: 'الأمر غير موجود.' };
    const started = ['in_progress', 'quality_review', 'ready'].includes(o.status);
    const inv = db.invoices.find((i) => i.work_order_id === o.id || (o.invoice_id && i.id === o.invoice_id));
    const paid = Number(inv?.paid_piasters || 0);
    const remaining = Number(inv?.remaining_piasters || 0);
    let refunded = 0, retained = 0, waived = 0;
    if (inv) {
      if (!started) {
        refunded = paid;
        if (refunded > 0) db.treasuryEntries.unshift({ id: uuid(), direction: 'out', kind: 'sales_refund', amount_piasters: refunded, status: 'posted', occurred_at: now, description: 'رد إلغاء قبل البدء — ' + inv.document_number });
      } else {
        retained = paid;
        waived = remaining;
      }
      inv.status = 'cancelled'; inv.remaining_piasters = 0;
    }
    o.status = 'cancelled'; o.version += 1;
    saveState(db);
    const details = { phase: started ? 'after_start' : 'before_start', refundedPiasters: refunded, retainedPiasters: retained, waivedRemainingPiasters: waived, releasedOffcutsCount: started ? 0 : 1 };
    return { status: 'applied', ...details, details };
  }

  if (cmd === 'workshop.extra-cost.approve') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'اعتماد المصروف للمالك فقط.' };
    const ec = db.extraCosts.find((e) => e.id === (payload.extraCostId || op.entityId));
    if (ec) {
      ec.approved = true;
      ec.customerSharePiasters = Number(payload.customerSharePiasters || 0);
      ec.companySharePiasters = ec.amountPiasters - ec.customerSharePiasters;
      ec.profitImpactPiasters = -ec.companySharePiasters;
    }
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }

  if (cmd === 'workshop.extra-cost.reject') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'رفض المصروف للمالك فقط.' };
    const ec = db.extraCosts.find((e) => e.id === (payload.extraCostId || op.entityId));
    if (ec) { ec.rejected = true; ec.rejectionReason = payload.reason || 'مرفوض'; }
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }

  if (cmd === 'treasury.receipt.create' || cmd === 'treasury.expense.create') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'حركات الخزنة للمالك فقط.' };
    const amt = Number(payload.amountPiasters || 0);
    if (!Number.isSafeInteger(amt) || amt <= 0) throw { code: 'FINANCE_AMOUNT_INVALID', status: 400, message: 'المبلغ لازم يكون أكبر من صفر.' };
    if (cmd === 'treasury.expense.create') {
      const available = db.treasuryEntries.filter((e) => e.status === 'posted').reduce((s, e) => s + (e.direction === 'in' ? Number(e.amount_piasters) : -Number(e.amount_piasters)), 0);
      if (amt > available) throw { code: 'TREASURY_INSUFFICIENT', status: 409, message: 'رصيد الخزنة غير كافٍ للصرف.' };
    }
    db.treasuryEntries.unshift({ id: uuid(), direction: cmd === 'treasury.receipt.create' ? 'in' : 'out', kind: cmd === 'treasury.receipt.create' ? 'receipt' : 'expense', amount_piasters: amt, status: 'posted', occurred_at: now, description: payload.description || 'حركة تجريبية' });
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }

  if (cmd === 'directory.client.create') {
    const code = payload.code || ('CL-' + String(db.clients.length + 1).padStart(3, '0'));
    const row = { id: op.entityId || uuid(), clientCode: code, code, name: payload.name, nameAr: payload.name, phone: payload.phone || '', normalizedPhone: normalizeEgyptianPhone(payload.phone), email: payload.email || '', address: payload.address || '', notes: payload.notes || '', status: 'active', version: 1, phones: payload.phone ? [{ raw_phone: payload.phone, normalized_phone: normalizeEgyptianPhone(payload.phone), label: 'أساسي' }] : [], branches: payload.address ? [{ id: uuid(), label: 'الرئيسي', address: payload.address }] : [] };
    db.clients.unshift(row);
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }

  // V5.3 persistent workflow commands (isolated browser state, no fake success for unknown ops)
  db.v5 = db.v5 || { revaluations: [], shortages: [], refundObligations: [], attendanceRecords: [], attendanceConflicts: [], salaryCorrections: [], defectCases: [], tablePreferences: [], quotationAutosaves: [] };
  if (cmd === 'inventory.revaluation.record') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'إعادة التقييم متاحة للأدمن فقط.' };
    const off = (payload.remainingOffcuts || [])[0] || { originalCostPiasters: 0, currentValuePiasters: 0, fractionNumerator: 1, fractionDenominator: 1 };
    const newVal = Math.round(Number(payload.newLastPurchasePricePiasters || 0) * Number(off.fractionNumerator || 1) / Math.max(1, Number(off.fractionDenominator || 1)));
    const prevVal = Number(off.currentValuePiasters || 0);
    db.v5.revaluations.unshift({ id: uuid(), material_id: payload.materialId, offcut_id: off.offcutId || null, original_cost_piasters: String(off.originalCostPiasters || 0), previous_value_piasters: String(prevVal), revalued_value_piasters: String(newVal), delta_piasters: String(newVal - prevVal), last_purchase_price_piasters: String(payload.newLastPurchasePricePiasters || 0), revalued_at: now });
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'workshop.shortage.record') {
    if (!['admin', 'operations'].includes(profile.role)) throw { code: 'FORBIDDEN', status: 403, message: 'غير مصرح.' };
    const hasCost = payload.latestKnownUnitCostPiasters !== null && payload.latestKnownUnitCostPiasters !== undefined && payload.latestKnownUnitCostPiasters !== '';
    db.v5.shortages.unshift({ id: op.entityId || uuid(), workshop_order_id: payload.workshopOrderId || null, material_id: payload.materialId, shortage_quantity: String(payload.shortageQuantity || '0'), cost_status: hasCost ? 'estimated_last_known' : 'unknown', estimated_cost_piasters: hasCost ? String(Math.round(Number(payload.latestKnownUnitCostPiasters) * Number(payload.shortageQuantity || 1))) : null, status: 'open', recorded_at: now });
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'finance.refund-obligation.create') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'متاح للأدمن فقط.' };
    db.v5.refundObligations.unshift({ id: op.entityId || uuid(), invoice_id: payload.invoiceId || null, workshop_order_id: payload.workshopOrderId || null, amount_piasters: String(payload.amountPiasters || '0'), paid_piasters: '0', status: 'pending', reason: payload.reason || 'رد مستحق', created_at: now });
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'finance.refund-obligation.settle') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'متاح للأدمن فقط.' };
    const ob = db.v5.refundObligations.find((r) => r.id === payload.obligationId);
    if (!ob || ob.status !== 'pending') throw { code: 'REFUND_OBLIGATION_UNAVAILABLE', status: 409, message: 'التزام الرد غير متاح أو تمت تسويته.' };
    const pay = Number(payload.amountPiasters || 0);
    const rem = Number(ob.amount_piasters) - Number(ob.paid_piasters);
    if (pay <= 0 || pay > rem) throw { code: 'REFUND_AMOUNT_INVALID', status: 400, message: 'مبلغ الصرف يتجاوز المستحق.' };
    const fin = computeFinanceSummary();
    if (pay > fin.treasuryNetPiasters) throw { code: 'TREASURY_INSUFFICIENT', status: 409, message: 'رصيد الخزنة لا يكفي.' };
    db.treasury.unshift({ id: uuid(), direction: 'out', kind: 'refund_obligation_payout', amount_piasters: pay, status: 'posted', occurred_at: now, description: 'صرف التزام رد أموال' });
    ob.paid_piasters = String(Number(ob.paid_piasters) + pay);
    if (Number(ob.paid_piasters) >= Number(ob.amount_piasters)) ob.status = 'settled';
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'payroll.attendance.import') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'متاح للأدمن فقط.' };
    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    for (const r of rows) {
      const existing = db.v5.attendanceRecords.find((x) => x.employee_id === r.employeeId && x.work_date === r.workDate);
      if (existing) {
        if (existing.check_in !== r.checkIn || existing.check_out !== r.checkOut) {
          db.v5.attendanceConflicts.unshift({ id: uuid(), employee_id: r.employeeId, work_date: r.workDate, existing_check_in: existing.check_in, existing_check_out: existing.check_out, imported_check_in: r.checkIn, imported_check_out: r.checkOut, status: 'pending_review', created_at: now });
        }
      } else {
        db.v5.attendanceRecords.unshift({ id: uuid(), employee_id: r.employeeId, work_date: r.workDate, check_in: r.checkIn, check_out: r.checkOut, day_status: r.checkIn ? 'present' : 'absent', proposed_absence_piasters: '0', proposed_late_piasters: '0', proposed_overtime_minutes: 0 });
      }
    }
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'payroll.attendance.conflict.resolve') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'متاح للأدمن فقط.' };
    const c = db.v5.attendanceConflicts.find((x) => x.id === payload.conflictId);
    if (!c || c.status !== 'pending_review') throw { code: 'ATTENDANCE_CONFLICT_UNAVAILABLE', status: 409, message: 'التعارض غير متاح.' };
    if (payload.resolution === 'accepted_imported') {
      const rec = db.v5.attendanceRecords.find((x) => x.employee_id === c.employee_id && x.work_date === c.work_date);
      if (rec) { rec.check_in = c.imported_check_in; rec.check_out = c.imported_check_out; }
    }
    c.status = payload.resolution;
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'payroll.salary-correction.record') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'متاح للأدمن فقط.' };
    const amt = Number(payload.amountPiasters || 0);
    if (amt <= 0) throw { code: 'CORRECTION_AMOUNT_INVALID', status: 400, message: 'المبلغ يجب أن يكون موجبًا.' };
    db.v5.salaryCorrections.unshift({ id: op.entityId || uuid(), employee_id: payload.employeeId, adjustment_date: payload.adjustmentDate || today, amount_piasters: String(amt), reason: '[' + (payload.direction === 'debit' ? 'خصم تصحيحي' : 'مستحق تصحيحي') + '] ' + (payload.reason || ''), created_at: now });
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'workshop.defect-case.create') {
    if (!['admin', 'operations'].includes(profile.role)) throw { code: 'FORBIDDEN', status: 403, message: 'غير مصرح.' };
    db.v5.defectCases.unshift({ id: op.entityId || uuid(), workshop_order_id: payload.workshopOrderId, case_kind: payload.caseKind || 'post_delivery_complaint', product_label: payload.productLabel, affected_quantity: String(payload.affectedQuantity || 1), reason: payload.reason || '', decision: null, company_cost_piasters: '0', status: 'open', created_at: now });
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'workshop.defect-case.decide') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'متاح للأدمن فقط.' };
    const dc = db.v5.defectCases.find((x) => x.id === payload.caseId);
    if (!dc || dc.status !== 'open') throw { code: 'DEFECT_CASE_UNAVAILABLE', status: 409, message: 'الحالة غير متاحة.' };
    dc.decision = payload.decision || 'repair';
    dc.company_cost_piasters = String(payload.companyCostPiasters || 0);
    dc.status = 'decided';
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'ui.table-pref.save') {
    db.v5.tablePreferences = db.v5.tablePreferences.filter((p) => !(p.user_id === profile.userId && p.table_key === payload.tableKey));
    db.v5.tablePreferences.push({ user_id: profile.userId, table_key: payload.tableKey, columns_json: payload.columns || [], updated_at: now });
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'workshop.change-order.create') {
    if (!['admin', 'operations'].includes(profile.role)) throw { code: 'FORBIDDEN', status: 403, message: 'غير مصرح.' };
    db.v5.changeOrders = db.v5.changeOrders || [];
    const row = {
      id: op.entityId || uuid(),
      workshop_order_id: payload.workshopOrderId,
      title: payload.title,
      description: payload.description,
      price_delta_piasters: profile.role === 'admin' ? String(payload.priceDeltaPiasters || 0) : '0',
      cost_delta_piasters: profile.role === 'admin' ? String(payload.costDeltaPiasters || 0) : '0',
      status: 'pending',
        customer_approval_status: 'pending',
      requested_at: now,
      decision_note: null
    };
    db.v5.changeOrders.unshift(row);
    saveState(db);
    return { status: 'applied', entityVersion: 1, id: row.id };
  }
  if (cmd === 'workshop.change-order.customer-decision') {
    if (!['admin','operations'].includes(profile.role)) throw { code:'FORBIDDEN', status:403, message:'غير مصرح.' };
    const co=(db.v5.changeOrders || []).find((x) => x.id===payload.changeOrderId);
    if (!co || co.status!=='pending' || co.customer_approval_status!=='pending'
        || !['approved','rejected'].includes(payload.decision)) throw {code:'CHANGE_ORDER_UNAVAILABLE',status:409,message:'أمر التغيير غير متاح.'};
    co.customer_approval_status=payload.decision;
    if(payload.decision==='rejected') co.status='rejected';
    saveState(db);
    return {status:'applied',entityVersion:1};
  }
  if (cmd === 'workshop.change-order.decide') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'اعتماد أمر التغيير متاح للمالك فقط.' };
    db.v5.changeOrders = db.v5.changeOrders || [];
    const co = db.v5.changeOrders.find((x) => x.id === payload.changeOrderId);
    if (!co || co.status !== 'pending' || (payload.decision==='approved' && co.customer_approval_status!=='approved')) throw { code: 'CHANGE_ORDER_UNAVAILABLE', status: 409, message: 'أمر التغيير غير متاح.' };
    co.status = payload.decision;
    co.decision_note = payload.note || null;
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'workshop.worker.reassign') {
    if (!['admin', 'operations'].includes(profile.role)) throw { code: 'FORBIDDEN', status: 403, message: 'غير مصرح.' };
    db.v5.reassignments = db.v5.reassignments || [];
    db.v5.reassignments.unshift({
      id: op.entityId || uuid(),
      workshop_order_id: payload.workshopOrderId,
      from_employee_id: payload.fromEmployeeId || null,
      to_employee_id: payload.toEmployeeId,
      reason: payload.reason,
      reassigned_at: now
    });
    const wk = db.workshopOrders.find((o) => o.id === payload.workshopOrderId);
    const emp = db.employees.find((e) => e.id === payload.toEmployeeId);
    if (wk && emp) { wk.employee_id = emp.id; wk.employee_name = emp.name; }
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'workshop.variance.record') {
    if (!['admin', 'operations'].includes(profile.role)) throw { code: 'FORBIDDEN', status: 403, message: 'غير مصرح.' };
    db.v5.variances = db.v5.variances || [];
    db.v5.variances.unshift({
      id: op.entityId || uuid(),
      workshop_order_id: payload.workshopOrderId,
      variance_kind: payload.varianceKind,
      quantity: String(payload.quantity || 1),
      description: payload.description,
      company_cost_piasters: profile.role === 'admin' ? String(payload.companyCostPiasters || 0) : '0',
      recorded_at: now
    });
    saveState(db);
    return { status: 'applied', entityVersion: 1 };
  }
  if (cmd === 'quotation.draft.autosave') {
    if (profile.role !== 'admin') throw { code: 'FORBIDDEN', status: 403, message: 'متاح للمالك فقط.' };
    const safeKey = String(payload.draftKey || 'new-quote');
    const existing = db.v5.quotationAutosaves.find((d) => d.user_id === profile.userId && d.draft_key === safeKey);
    const opId = payload.operationId || op.operationId || null;
    if (existing && opId && existing.last_operation_id === opId) {
      return { status: 'applied', entityVersion: existing.version || 1, version: existing.version || 1, duplicate: true, updatedAt: existing.updated_at };
    }
    if (existing && payload.expectedVersion !== undefined && payload.expectedVersion !== null && Number(payload.expectedVersion) !== Number(existing.version || 1)) {
      throw { code: 'AUTOSAVE_CONFLICT', status: 409, message: 'تم تحديث المسودة من جلسة أخرى؛ حدّث الصفحة أو استعد أحدث نسخة.' };
    }
    const nextVer = existing ? Number(existing.version || 1) + 1 : 1;
    db.v5.quotationAutosaves = db.v5.quotationAutosaves.filter((d) => !(d.user_id === profile.userId && d.draft_key === safeKey));
    db.v5.quotationAutosaves.unshift({ user_id: profile.userId, draft_key: safeKey, payload_json: payload.payload || {}, version: nextVer, last_operation_id: opId, updated_at: now });
    saveState(db);
    return { status: 'applied', entityVersion: nextVer, version: nextVer, updatedAt: now };
  }

  throw { code: 'PREVIEW_UNSUPPORTED_OPERATION', status: 501, message: 'هذه العملية غير مدعومة في وضع المعاينة الثابتة.' };
}

async function route(url, method = 'GET', rawBody = null) {
  const path = url.pathname;
  const q = url.searchParams;
  const profile = getActiveProfile();
  const body = rawBody ? (typeof rawBody === 'string' ? JSON.parse(rawBody || '{}') : rawBody) : {};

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
      shortages: canOps ? (v5.shortages || []).map((s) => isAdmin ? s : { id: s.id, workshop_order_id: s.workshop_order_id, material_id: s.material_id, shortage_quantity: s.shortage_quantity, cost_status: s.cost_status, status: s.status, recorded_at: s.recorded_at }) : [],
      refundObligations: isAdmin ? (v5.refundObligations || []) : [],
      attendanceRecords: isAdmin ? (v5.attendanceRecords || []) : [],
      attendanceConflicts: isAdmin ? (v5.attendanceConflicts || []) : [],
      salaryCorrections: isAdmin ? (v5.salaryCorrections || []) : [],
      defectCases: canOps ? (v5.defectCases || []).map((d) => isAdmin ? d : { id: d.id, workshop_order_id: d.workshop_order_id, case_kind: d.case_kind, product_label: d.product_label, affected_quantity: d.affected_quantity, reason: d.reason, decision: d.decision, status: d.status, created_at: d.created_at }) : [],
      changeOrders: canOps ? (v5.changeOrders || []).map((c) => isAdmin ? c : { id: c.id, workshop_order_id: c.workshop_order_id, title: c.title, description: c.description, status: c.status, requested_at: c.requested_at, decision_note: c.decision_note }) : [],
      reassignments: canOps ? (v5.reassignments || []) : [],
      variances: canOps ? (v5.variances || []).map((v) => isAdmin ? v : { id: v.id, workshop_order_id: v.workshop_order_id, variance_kind: v.variance_kind, quantity: v.quantity, description: v.description, recorded_at: v.recorded_at }) : [],
      tablePreferences: (v5.tablePreferences || []).filter((p) => p.user_id === profile.userId),
      quotationAutosaves: isAdmin ? (v5.quotationAutosaves || []).filter((d) => d.user_id === profile.userId) : [],
      catalogs: {
        materials: canOps ? synthMaterials : [],
        clients: isAdmin ? db.clients.filter((c) => c.status !== 'inactive').map((c) => ({ id: c.id, client_code: c.clientCode || c.code, name: c.name, phone: c.phone || '' })) : [],
        employees: canOps ? db.employees.map((e) => ({ id: e.id, employee_code: e.employee_code || e.code, full_name: e.full_name || e.name, status: e.status })) : [],
        workshopOrders: canOps ? db.workshopOrders.map((o) => ({ id: o.id, display_number: o.display_number, status: o.status })) : []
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
    const targetId = path.split('/')[4];
    const sourceId = String(body?.sourceClientId || '').trim();
    const reason = String(body?.reason || '').trim();
    if (!targetId || !sourceId || targetId === sourceId || reason.length < 3) return errJson('CLIENT_MERGE_INVALID', 'بيانات دمج العميلين غير صالحة.', 400);
    const target = db.clients.find((c) => c.id === targetId && c.status !== 'inactive');
    const source = db.clients.find((c) => c.id === sourceId && c.status !== 'inactive');
    if (!target || !source) return errJson('CLIENT_NOT_FOUND', 'أحد العميلين غير موجود.', 404);
    target.phones = [...(target.phones || []), ...(source.phones || [])];
    target.branches = [...(target.branches || []), ...(source.branches || [])];
    db.quotations.forEach((qt) => { if (qt.client_id === sourceId) { qt.client_id = targetId; qt.client_name = target.name; } });
    db.invoices.forEach((inv) => { if (inv.client_id === sourceId) { inv.client_id = targetId; inv.client_name = target.name; } });
    source.status = 'inactive';
    saveState(db);
    return json({ status: 'merged', targetClientId: targetId, sourceClientId: sourceId, reason });
  }
  if (path === '/api/v3/search') {
    const qText = String(q.get('q') || '').trim().toLowerCase();
    if (!qText) return json({ query: '', results: [] });
    const out = [];
    if (profile.role === 'admin' || profile.role === 'operations') {
      for (const o of db.workshopOrders) {
        if (String(o.display_number || '').toLowerCase().includes(qText)) out.push({ entityType: 'workshop_order', id: o.id, label: o.display_number, status: o.status });
      }
    }
    if (profile.role === 'admin') {
      for (const c of db.clients) {
        if (c.status !== 'inactive' && (String(c.name || '').toLowerCase().includes(qText) || String(c.code || '').toLowerCase().includes(qText))) out.push({ entityType: 'client', id: c.id, label: (c.code || '') + ' — ' + c.name });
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
    const workshopNetSales = db.invoices.filter((i) => i.status !== 'cancelled' && i.status !== 'reversed').reduce((s, i) => s + Number(i.total_piasters || 0), 0);
    fin.selectedMonth = selectedMonth;
    fin.debtAlertThresholds = [7, 14, 30];
    fin.workshopTargetKpi = {
      month: selectedMonth,
      netWorkshopSalesPiasters: String(workshopNetSales),
      taxExcludedPiasters: '0',
      shippingExcludedPiasters: '0',
      targetPiasters: '150000000',
      achievementPercent: Number(((workshopNetSales / 150000000) * 100).toFixed(2))
    };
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
        maintenance: { status: 'ok', checkedAt: now, data: { clients: db.clients.length, areas: db.areas.length, machines: db.machines.length, activeCycles: 1, openCards: 3, completedVisits: 12, activeRepsToday: 1 } },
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
  const profileMatch = /^\\/api\\/v3\\/clients\\/([^/]+)\\/profile$/.exec(path);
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
    const lists = { clients: db.clients, areas: db.areas, sites: db.sites, machines: db.machines };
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
    return json({ clients: db.clients.map((c) => ({ id: c.id, client_code: c.clientCode, code: c.clientCode, name: c.name, phone: c.phone })) });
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
      orderProfitability: [{ displayNumber: 'WO-2026-101', status: 'in_progress', revenuePiasters: 1000000, directCostPiasters: 350000, directProfitPiasters: 650000, profitMarginPercent: 65 }]
    });
  }

  // Workshop
  if (path === '/api/v3/workshop/orders/admin') {
    const statusFilter = q.get('status') || '';
    const list = (statusFilter ? db.workshopOrders.filter((o) => o.status === statusFilter) : db.workshopOrders)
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
    return json({ previews: [svg], dxfReviewFiles: ['0\\nSECTION\\n2\\nHEADER\\n0\\nENDSEC\\n0\\nEOF\\n'] });
  }

  // Inventory & Custody
  if (path === '/api/v3/inventory/overview') {
    return json({
      stockBalances: db.stockBalances,
      lastActualPrices: db.stockBalances.filter((b) => b.unit === 'sheet').map((b) => ({ materialId: b.materialId, pricePiasters: Math.round(Number(b.valuePiasters) / Number(b.quantity)) })),
      lastReferencePrices: db.stockBalances.filter((b) => b.unit === 'sheet').map((b) => ({ materialId: b.materialId, pricePiasters: Math.round(Number(b.valuePiasters) / Number(b.quantity)) })),
      workshopMaterialPurchases: profile.role === 'admin' ? db.workshopPurchases : [],
      custodyAccounts: [],
      custodyMaterials: [],
      custodySettlements: [],
      offcuts: db.offcuts,
      offcutCutConfirmations: [],
      recentStockMovements: [],
      recentCustodyMovements: [],
      references: { truncated: {}, materials: db.materials, warehouses: db.warehouses, employees: db.employees, maintenanceOrders: [], workshopOrders: db.workshopOrders, costCenters: [] },
      truncated: {}
    });
  }
  if (path === '/api/v3/inventory/offcuts') return json({ candidates: db.offcuts });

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
  if (path === '/api/v3/v2-screens/technician') return json({ orders: db.workshopOrders.map((o) => sanitizeWorkshopOrderForRole(o, 'operations')) });
  if (path === '/api/v3/v2-screens/maintenance/catalog') return json({ categories: [], reasons: [], actionTypes: [] });

  if (path === '/api/v3/erp/finance/targets') {
    const fin = computeFinanceSummary();
    return json({
      targets: [{ id: 'tgt-1', effectiveMonth: db.meta.month, salesTargetPiasters: '150000000', fixedExpenseBudgetPiasters: '50000000', notes: 'مستهدف الورشة الشهري (معاينة)', version: 1 }],
      achievement: { month: db.meta.month, configured: true, salesTargetPiasters: '150000000', billedSalesPiasters: String(fin.invoiceTotalPiasters), collectedCashPiasters: String(fin.invoicePaidPiasters), salesAchievementPercent: Number(((fin.invoiceTotalPiasters / 150000000) * 100).toFixed(2)), collectionAchievementPercent: Number(((fin.invoicePaidPiasters / 150000000) * 100).toFixed(2)), fixedExpenseBudgetPiasters: '50000000', actualExpensesPiasters: String(fin.treasuryOutPiasters), expenseUsagePercent: Number(((fin.treasuryOutPiasters / 50000000) * 100).toFixed(2)), notes: 'بيانات معاينة صناعية' }
    });
  }
  if (path === '/api/v3/erp/workshop/cost-comparison') return json({ orders: [] });
  if (path === '/api/v3/erp/workshop/job-templates') return json({ templates: [] });
  if (path === '/api/v3/erp/inventory/stock-counts') return json({ counts: [] });
  if (path === '/api/v3/erp/inventory/custody') return json({ accounts: [] });
  if (path === '/api/v3/erp/finance/workshop-service-expenses') return json({ expenses: [], totalPostedPiasters: '0' });
  if (path === '/api/v3/erp/operations/n8n/status') return json({ enabled: false, targetHost: null, secretConfigured: false, recentDeliveries: [] });
  if (path === '/api/v3/erp/operations/support-reports') return json({ reports: [] });

  // Sync Push dispatcher
  if (path === '/api/v3/sync/push' && method === 'POST') {
    const ops = Array.isArray(body?.operations) ? body.operations : [body];
    const results = ops.map((op) => {
      try {
        return { operationId: op?.operationId, response: applySyncOp(op, profile) };
      } catch (e) {
        return { operationId: op?.operationId, response: { status: 'rejected', error: { code: e.code || 'PREVIEW_ERROR', message: e.message || 'تعذر تنفيذ العملية.' } } };
      }
    });
    const firstErr = results.find((r) => r.response?.status === 'rejected');
    if (firstErr && ops.length === 1) return json({ results, error: firstErr.response.error }, 409);
    return json({ results });
  }

  return errJson('PREVIEW_ENDPOINT_UNAVAILABLE', 'هذا المسار غير متاح في وضع المعاينة الثابتة.', 501);
}

function sitesCoords(i) {
  return [[30.0294, 31.4718], [30.0294, 31.4718], [29.9602, 31.2569], [30.0172, 31.4112]][i] || [30.0444, 31.2357];
}

// Intercept ALL /api/v3/* calls + hard-block accidental external calls
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, location.href);
  if (url.pathname.startsWith('/api/v3/')) {
    return route(url, (init.method || 'GET').toUpperCase(), init.body || null);
  }
  if (url.origin !== location.origin) {
    console.warn('[MADAR Preview] Blocked external request:', url.href);
    return errJson('PREVIEW_EXTERNAL_BLOCKED', 'وضع المعاينة معزول بالكامل ولا يتصل بأي خادم خارجي.', 503);
  }
  return nativeFetch(input, init);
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
`;

await writeFile(resolve(output, 'assets/preview-shim.mjs'), previewShim);
console.log(`Built isolated MADAR V3 Preview Mode at ${output}`);
