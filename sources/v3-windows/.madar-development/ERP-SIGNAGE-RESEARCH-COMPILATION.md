# التقرير المجمّع الشامل: نظام MADAR V3 + دراسة أنظمة الـ ERP مفتوحة المصدر (AureusERP وERPNext v16) لمصنع اللوحات الإعلانية في مصر

> **تاريخ التقرير:** 2026-12-19  
> **نطاق التقرير:** يجمع هذا الملف في مرجع واحد كل ما يخص نظامك الحالي (**MADAR V3**) وما تم تنفيذه والتحقق منه حتى الآن، إلى جانب كل ما أرسلته من دراسات ومعمارية وأكواد مرجعية (**AureusERP**، ودراسة **ERPNext v16** وتصنيع اللوحات الإعلانية **Signage Manufacturing**، وتشريح بياناتك السابقة **`ERP_CLOUD_DATABASE_V5.json`** و**`carlos-madar`**، والامتثال الضريبي المصري **ETA 2026**، والتكلفة وخارطة الإطلاق).

---

## القسم الأول: تقرير نظامك الحالي — MADAR V3 (كل ما تم بناؤه وإصلاحه والتحقق منه)

### 1. البنية الأساسية والنطاق النشط
- **الكود النشط:** `system/` (خادم Express API + واجهة الويب المكتبية بالأسود والرمادي) + `api/v3.mjs` (Vercel Proxy + مخزن `Vercel Blob` بسعة 1 GB Buffer) + `Tailscale Funnel` + قاعدة بيانات **PostgreSQL 18.7** على `127.0.0.1:55432`.
- **حالة قاعدة البيانات:** قاعدة التشغيل النظيفة `madar_v3_app` مهيأة على أحدث مخطط (**156 جدولاً**، إصدار `v2`، **1,305 عموداً**، **1,943 قيداً**، **353 فهرساً**).
- **البيانات الواقعية وتنظيف الوهمي:**
  - أُوقف الخادم التجريبي الوهمي (`--demo-db`) وحُذفت قاعدتا `madar_v3_demo` و`madar_v3_ui_12136_138e707d`.
  - أُضيف سكربت `system/scripts/seed-realistic-app-data.mjs` (`npm run seed:app:realistic`) لتوليد بيانات تشغيلية مصرية مترابطة في `madar_v3_app` (حساب أدمن `admin`، 3 أقسام: الصيانة الميدانية / ورشة التصنيع والقص / المبيعات والمالية، 5 موظفين مع سجل رواتب، عملاء بنوك مثل CIB وNBE وBM، مناطق ومواقع و6 ماكينات صراف ATM، دورات وأوامر صيانة وكروت وزيارات ومراجعات، مخازن وخامات ومشتريات، حسابات وفترة مالية وقيود يومية وخزينة، عروض أسعار وأوامر ورشة ومراحل، فواتير، رواتب، إشعارات، إعدادات، وحوادث).

### 2. الأمان وثبات الجلسة واعتماد الأجهزة بالكود (`8563`)
- **ثبات الجلسة عبر الـ Refresh (`system/apps/web/assets/app.mjs`):**
  - حفظ رمز الجلسة (`madar-v3-web-token`) والشاشة النشطة (`madar-v3-web-section`) في `localStorage` واستعادتهما تلقائياً عبر `GET /api/v3/auth/me` عند تحديث الصفحة، ومسحهما عند تسجيل الخروج (`logout`) أو انتهاء الجلسة.
- **اعتماد الجهاز برمز سري (`PIN 8563`):**
  - أُضيف مسار `POST /api/v3/auth/devices/approve-by-code` في `system/apps/api/integrations.mjs` و`server.mjs` (مع Rate Limiting ضد التخمين) يتحقق من الكود المعتمد (`MADAR_DEVICE_APPROVAL_CODE` والافتراضي `'8563'`) ويسجل حدث الاعتماد في `audit_log` (`actor_id`, `device_id`, `occurred_at`, `after_data`).
  - عند ظهور حالة `device_pending` في شاشة الدخول، يظهر حقل إدخال كود الاعتماد مباشرة في الواجهة لاعتماد الجهاز فوراً دون مغادرة الشاشة.
- **حد محاولات الدخول (`LOGIN_RATE_LIMITED`):** 20 محاولة فاشلة لكل عنوان IP خلال 15 دقيقة باستخدام `socket.remoteAddress` (بدون الثقة في `X-Forwarded-For`).
- **حماية الصلاحيات والملفات:** اختبار `test/auth/export-and-file-permissions.test.mjs` (**2/2 PASS**) يثبت حظر `401/403` على مسارات الملفات والتصدير والرواتب وكشف حساب المبيعات، ومنع path traversal وsymlinks.

### 3. ما تم إنجازه عبر المراحل (1 ← 5) من `CURRENT-ROADMAP.md`
- **المرحلة 1 (التفريغ السحابي وتثبيت التشغيل):**
  - تحديث `system/scripts/drain-cloud-buffer.mjs` لتصدير `drainCloudBuffer()` ودعم `--loop` و`--interval-ms`، وإضافة `drain:cloud-buffer` في `package.json` مع اختبار `test/sync/cloud-buffer-drain.test.mjs` (**PASS**).
- **المرحلة 2 (شاشات V2 المكتبية في `system/apps/web/` + `system/src/dashboard/v2-screens-service.mjs`):**
  - ربط 16 مساراً تحت `/api/v3/v2-screens/*` وتسجيل `/assets/v2-screens.mjs` في `WEB_ASSETS`.
  - الشاشات المضافة بنفس التصميم المكتبي الأسود والرمادي:
    1. رادار المشرف (`supervisor`)
    2. دفتر الأستاذ العام (`accounting`)
    3. المشتريات والموردون (`purchases`)
    4. الحضور والورديات (`attendance`)
    5. مساحة الفني بدون أسعار (`technician`)
    6. مراجعة الصور وطلبات تصحيح الماكينات (`photo-review`)
    7. الأرشيف والموظفون والبلاغات (`archive-employees`)
    8. مركز الإشعارات وأحداث التشغيل (`notifications`)
    9. إعدادات النظام (`settings`)
    10. قوالب القص ومشتريات الورشة (`cut-templates`)
    11. تفاصيل أمر الصيانة مع ترتيب صور قبل/بعد بالسحب والإفلات (`maintenance-detail`)
  - عزل أخطاء الشاشات (`renderActiveSectionSafely`) وحالات `Loading / Error / Empty` الموحدة (`renderStateCard`). اختبار `test/dashboard/v2-screens.test.mjs`: **2/2 PASS**.
  - استكمال نماذج ووظائف الشاشات الحالية: عروض الأسعار (`items` + `validUntil` + حاسبة التسعير والتغليف وفحص فروق الأسعار)، الورشة (`accept`, `session start/pause/resume`, `stage start/complete`, `extra-cost`, وتخطيط قص الألواح مع معاينة `SVG` متوافقة مع `CSP` وتوليد `DXF R12` عبر `renderRectangularCutSheetDxf`)، الفواتير (`number-range.reserve` + كشف حساب العميل JSON/PDF)، الخزنة (`treasury.transfer.create` + إيراد صيانة CIB)، والمخزون (`workshop.offcut.confirm-cut` وبيع البواقي `offcut_sales`).
- **المرحلة 3 (المزامنة السحابية ومركز الصحة):**
  - `system/src/sync/queued-downloads-service.mjs` (`QueuedDownloadManager`: استئناف عبر offset + تحقق SHA-256).
  - `system/src/finance/offline-invoice-reconciliation.mjs` (`recoverOfflineInvoiceCounter`, `reconcileOfflineInvoices`).
  - توسيع مركز الصحة (`getSystemHealthCenter` و`renderHealthCenterConsole`) بجرد الملفات المشفرة `.m3f`، حالة حماية مفاتيح `windows-dpapi`، وجهات النسخ الاحتياطي، وفحص سلامة المخزن والمحذوفات والمصالحة الطارئة. اختبار `test/sync/phase3-sync-and-health.test.mjs`: **3/3 PASS**.
- **المرحلتان 4 و5 (السياسات، التعافي الشامل، والنقل النهائي):**
  - وثيقة قرارات السياسات المحاسبية والورشة: [ACCOUNTING-AND-WORKSHOP-POLICY-DECISIONS.md](file:///c:/Users/Carlos.wok/Desktop/carlos-madar-v3/.madar-development/ACCOUNTING-AND-WORKSHOP-POLICY-DECISIONS.md) (شجرة الحسابات، توزيع overhead، تسعير الخردة/البواقي، ضريبة VAT/credit note، التقسيط، واختبار DXF R12 داخل Corel/AutoCAD).
  - دليل النقل النهائي للسيرفر: [PRODUCTION-CUTOVER-RUNBOOK.md](file:///c:/Users/Carlos.wok/Desktop/carlos-madar-v3/.madar-development/PRODUCTION-CUTOVER-RUNBOOK.md) (ربط `Tailscale Funnel` + `Vercel Proxy` + `MADAR_SYNC_SECRET` + `drain-cloud-buffer --loop`).
  - بروفة التعافي الشاملة (`system/scripts/rehearse-recovery-local.mjs`): **PASS** (PostgreSQL 156 جدولاً + المخزن المشفر + مفاتيح `windows-dpapi` مع تطابق SHA-256).
- **نتائج التحقق المسجلة:**
  - `npm run check:syntax`: **206 وحدات PASS** (بعد إضافة مسار PIN `8563`).
  - `npm run check:db-schema`: **1/1 PASS**.
  - `npm run verify:boundaries`: **PASS**.
  - اختبار HTTP حي على `127.0.0.1:4174`: تسجيل الدخول، و12 مسار GET (`overview` + 10 شاشات V2 + `health-center`)، ومسار `approve-by-code` بكود `8563` أعادت جميعها `200 OK`. *(ملاحظة تشغيلية: بعد إعادة تشغيل الخادم أُوقفت العمليات الخلفية، لذا يلزم تشغيل `node apps/api/server.mjs --start-local` عند الحاجة للاستخدام الحي).*

---

## القسم الثاني: دراسة نظام AureusERP (`aureuserp/aureuserp`)

### 1. المخطط المعماري المرسل

```mermaid
flowchart TD

subgraph group_platform["Platform and panels"]
  node_admin_panel["Admin panel"]
  node_customer_panel["Customer panel"]
  node_pos_panel["POS panel"]
  node_user_model["User model<br/>[User.php]"]
  node_support_navigation["Support navigation"]
end

subgraph group_crm["CRM sales pipeline"]
  node_crm_sales_cluster["CRM sales cluster<br/>[Sales.php]"]
  node_opportunity_list["Opportunity list"]
  node_opportunity_form["Opportunity form"]
  node_opportunity_infolist["Opportunity infolist"]
  node_opportunity_table["Opportunities table"]
  node_lead_model[("Lead model<br/>[Lead.php]")]
  node_lead_filters["Lead table filters"]
  node_merge_leads["Merge leads action"]
  node_pipeline_analysis["Pipeline analysis"]
  node_pipeline_report["Pipeline report<br/>[PipelineReport.php]"]
  node_pipeline_chart["Pipeline stage chart"]
end

subgraph group_inventory_pos["Inventory and POS"]
  node_storage_category_model[("Storage category")]
  node_location_model[("Inventory location<br/>[Location.php]")]
  node_inventory_facade["Inventory facade<br/>[Inventory.php]"]
  node_allow_new_product["Allow new product"]
  node_storage_category_api["Storage category API"]
  node_storage_category_filament["Storage category UI"]
  node_pos_table_model[("POS table<br/>[Table.php]")]
end

subgraph group_finance_web["Accounting and web"]
  node_accounting_module["Accounting module"]
  node_website_page[("Website page<br/>[Page.php]")]
end

node_erp_user(("ERP user"))

node_erp_user -.->|"uses admin panel"| node_admin_panel
node_erp_user -.->|"uses customer panel"| node_customer_panel
node_erp_user -.->|"uses POS panel"| node_pos_panel
node_erp_user -.->|"uses accounting"| node_accounting_module
node_pipeline_analysis -->|"queries"| node_lead_model
node_pipeline_analysis -->|"delegates to"| node_pipeline_report
node_pipeline_analysis -->|"uses filters"| node_lead_filters
node_pipeline_analysis -->|"reuses views"| node_opportunity_list
node_pipeline_report -->|"uses filters"| node_lead_filters
node_merge_leads -.->|"merges"| node_lead_model
node_crm_sales_cluster -.->|"hosts resources"| node_opportunity_list
node_storage_category_api -->|"creates/updates"| node_storage_category_model
node_storage_category_filament -->|"manages model"| node_storage_category_model
node_storage_category_model -->|"has many"| node_location_model
node_storage_category_model -->|"casts"| node_allow_new_product
node_pos_panel -.->|"uses tables"| node_pos_table_model
```

### 2. المواصفات التقنية والوحدات (`plugins/webkul/*`)
- **البنية التقنية:** PHP 8.3+، **Laravel 13**، **FilamentPHP 5**، **Livewire 4**، **TailwindCSS 4**، قاعدة بيانات (MySQL 8.0+ / MariaDB 10.6+ / PostgreSQL 16+)، رخصة **MIT**.
- **اللوحات الثلاث:** `AdminPanelProvider`، `CustomerPanelProvider`، `PosPanelProvider` مع `Filament Shield` للصلاحيات و`BrandPalette` لتخصيص الهوية.
- **الإضافات الأساسية (Core):** `Analytics`, `Chatter`, `Fields`, `Security`, `Support`, `Table View`.
- **الإضافات القابلة للتثبيت (`php artisan <plugin>:install`):**
  - **المالية:** `Accounting` (قيود يومية، شجرة حسابات، ضرائب، عملات، تقارير `TrialBalance` / `ProfitLoss` / `BalanceSheet` / `GeneralLedger` / `PartnerLedger` / `AgedReceivable` / `AgedPayable` مع تصدير PDF/Excel)، `Accounts`، `Invoices`، `Payments`.
  - **التشغيل والمخازن:** `Inventories` (`StorageCategory`, `Location`, `Inventory` facade)، `Manufacturing` (`BOM`, `Manufacturing Orders`, `Work Orders`, `Work Centers & Operations`)، `Point of Sale`، `Products`، `Purchases`، `Sales`.
  - **الموارد البشرية:** `Employees`، `Recruitments`، `Timeoffs`، `Timesheet`.
  - **العملاء والمشاريع والمحتوى:** `Contacts`، `CRM` (Leads/Opportunities/Kanban/Quotations)، `Partners`، `Blogs`، `Projects`، `Website`.
- **تقييمه لمصنعك في مصر:** معمارية Laravel حديثة ونظيفة جداً وسهلة التخصيص لمطوري PHP/Laravel، لكنها تفتقر حالياً لحزمة توطين ضريبي مصري (`ETA`) جاهزة، وليست بعمق `ERPNext` في شاشة أرضية المصنع (`Plant Floor`) ومحاسبة الهالك والبواقي.

---

## القسم الثالث: مقارنة أنظمة GitHub المفتوحة المصدر لمصنع لوحات إعلانية في مصر (ديسمبر 2026)

| النظام ومستودع GitHub | النجوم | أحدث إصدار | الرخصة | البنية | جاهزية التصنيع والورش | التوطين المصري (`ETA`) والعربية | الحكم العملي |
|---|---|---|---|---|---|---|---|
| **ERPNext** (`frappe/erpnext`) | ~42.3k | `v16 (v16.63)` / `v15` | **GPL-3.0** (مجاني 100%) | Python 3.14 / Frappe / JS / MariaDB | `Multi-level BOM`، `Work Orders`، `Job Cards`، `Plant Floor`، مقاولي باطن، هالك | عربي RTL كامل + طباعة Chromium في v16 + إضافة `Axentorllc` مفتوحة المصدر (فاتورة وإيصال) | **الترشيح الأول** كنظام مصنع متكامل |
| **Odoo Community + OCA** (`odoo/odoo`) | ~56.6k | `v20` / `v19` | **LGPL-3.0** (Open-Core) | Python / OWL / PostgreSQL | MRP أساسي مجاني؛ `Shop Floor` والجودة والخدمة الميدانية مدفوعة (`Enterprise`) | `l10n_eg_edi_eta` مفتوح لكن التوقيع عبر `Virtual IoT` يشترط `Enterprise`؛ `Paper Muncher` بلا RTL مستقر | البديل الثاني فقط مع اشتراك Enterprise أو مطوري OCA |
| **ΣEM / WebErpMesv2** (`SMEWebify/WebErpMesv2`) | ~231 | تطوير 2026 | **GPL-3.0** (التعشيق تجاري) | Laravel 13 / PHP 8.4 / React 19 / MySQL | مخزون ألواح بالأبعاد، عارض `DXF/STEP/STL`، جدولة بطاقة محدودة | `Factur-X` أوروبية فقط؛ بلا ETA مصري أو محاسبة عامة متكاملة | مرجع/MES مساعد للورشة |
| **Carbon ERP** (`crbnos/carbon`) | ~2.9k | `v1.77+` | **AGPL-3.0** (Open-Core) | TS / React Router / Postgres / Rust | تذاكر رقمية، تعليمات 3D، API وMCP | لا حزمة ETA مصرية ولا RTL طباعي مثبت | واعد لمطوري TS، غير ناضج ضريبياً لمصر |
| **Dolibarr** (`Dolibarr/dolibarr`) | ~8k | `v24.0.4` | **GPL-3.0+** | PHP / MariaDB أو Postgres | BOM وأوامر تصنيع أساسية | بلا ETA مصري جاهز؛ بلا رواتب مدمجة | لوكالات دعاية بسيطة لا لمصنع متعدد المراحل |
| **InvenTree** (`inventree/inventree`) | ~8.2k | `v1.7.x` | **MIT** | Python / Django / React | قطع الغيار الإلكترونية (LED/باور سبلاي) + باركود | بلا محاسبة/فواتير/HR | أداة مخازن مساعدة فقط |
| **Apache OFBiz / iDempiere / Tryton / metasfresh** | 685–2.5k | متعددة | Apache-2.0 / GPL | Java / Python | منطق مؤسسي عميق وثقيل الإعداد | توطين مصري شحيح وندرة مطورين | مستبعدة لارتفاع تكلفة التنفيذ |

> **قيد هندسي مشترك:** لا يوجد أي ERP عام مفتوح المصدر يحتوي على محرك **2D True-Shape Nesting** مدمج فور التنصيب؛ الحل هو استخدام `Nestbolt` أو `SheetNest` أو `OpenNest` أو `Deepnest` قبل أمر التشغيل، مع تطبيق مخصص لتسجيل مقاسات البواقي.

---

## القسم الرابع: دورة تصنيع اللوحات الإعلانية (Signage Manufacturing) وتشريح بياناتك السابقة

### 1. دورة العمل المطلوبة لمصنع اللوحات
1. **إدارة العملاء والطلبات:** العميل، طلب اللوحة، المقاسات، ملف التصميم، السعر المتفق عليه.
2. **التصميم والهندسة:** رفع `DXF / AI / PDF / Blender 3D`، تحديد الخامات والمقاسات، واعتماد التصميم قبل الإنتاج.
3. **إدارة الخامات والمخازن:** Acrylic، Aluminum، Stainless Steel، الصاج الأسود والمجلفن، LED، Power Supplies، Vinyl، PVC، والخامات الاستهلاكية — مع تحويل وحدات (`لوح ↔ م²`: `240×120 = 2.88 م²` و`250×125 = 3.125 م²`).
4. **إدارة الإنتاج (Workstations / Job Cards):** قص CNC، قص ليزر، تكسيح (Bending)، لحام، دهان (أو مقاول باطن إلكتروستاتيك)، تجميع كهرباء/LED، ثم التركيب والصيانة الميدانية.
5. **فصل البواقي والخردة والهالك:**
   - **بواقي صالحة (`Offcuts`):** تدخل مخزن البواقي بأبعادها عبر `Inventory Dimensions` وتطبيق `Sheet Cutting Log`.
   - **خردة مستردة (`Scrap`):** تُقيد في مخزن الخردة وتُخفض تكلفة المنتج المصنع.
   - **فاقد عملية (`Process Loss / Kerf`):** يُفصل محاسبياً عن البواقي القابلة لإعادة الاستخدام.
6. **حساب التكلفة ومتابعة الطلب:** تكلفة الخامات + العمالة + ساعات الماكينات + التركيب + هامش الربح الفعلي، ومعرفة مرحلة كل لوحة والمسؤول عنها.

### 2. تشريح بياناتك السابقة (`ERP_CLOUD_DATABASE_V5.json` و`madar-erp` و`carlos-madar`)
- **المخاطر المالية والأمنية المرصودة:**
  1. **تضخم الأرباح وخلط الضرائب (`INV-001`):** مبيعات `6,325 ج.م` وتكلفة صاج `3,700 ج.م` وبند `opAdded = 1,300 ج.م`؛ عدم خصم `opAdded` أظهر ربحاً `2,625 ج.م` بينما الربح قبل الضريبة `1,325 ج.م`، وإذا شمل السعر ضريبة القيمة المضافة `14%` (`776.75 ج.م`) فصافي الربح الحقيقي يهبط بنسبة **79%** إلى **`548.25 ج.م`**.
  2. **العينات المجانية (`INV-002`):** تسجيل عينة مجانية كفاتورة مبيعات صفرية (`0` مبيعات، `-450` ربح) يشوّه المبيعات ويتعارض مع `ETA`؛ الصحيح صرفها عبر إذن صرف مخزني (`Stock Entry - Material Issue`) على حساب مصروفات عينات تسويقية.
  3. **أمان الحضور وكلمات المرور:** وجود كلمات مرور نصية (`1234`) في ملفات البيانات السابقة، وثغرة `P1` في `attendance.js` (`carlos-madar PR #1`) تسمح بتمرير `occurredAt` قديم لتسجيل حضور ماضٍ.
- **خريطة الترحيل القياسية:**
  - `companies + clients` ← `Customer + Contact + Address` (مع الرقم الضريبي).
  - `purchaseCatalog` ← `Item` (`Multi-UOM` + `GS1/EGS`).
  - `purchaseInvoices` ← `Purchase Order` ← `Purchase Receipt` ← `Purchase Invoice`.
  - `invoices + task + files + isClaimed` ← `Sales Order` ← `Work Order` ← `Job Card` ← `Delivery Note` ← `Sales Invoice`.
  - `INV-002` ← `Stock Entry (Material Issue)`.
  - `Maintenance_Report` ← `Project + Task + Maintenance Visit`.

---

## القسم الخامس: الامتثال الضريبي المصري (`ETA 2026`)، الأتمتة، التكلفة، وخارطة الـ 6 أسابيع

### 1. الضرائب والفاتورة الإلكترونية المصرية (2026)
- **القانون 150 لسنة 2026:** تعديل المادة 38 من قانون الإجراءات الضريبية الموحد؛ عدم الاعتداد بالفواتير الورقية في معاملات `B2B` دون اعتمادها على بوابة `ETA`.
- **ضريبة القيمة المضافة (`14%`):** قانون 67 لسنة 2016 (حد تسجيل 500,000 ج.م).
- **ضريبة الخصم والتحصيل (نموذج 41 — قانون 91 لسنة 2005):** `1%` توريدات ومقاولات، `3%` خدمات مستقلة، `5%` عمولات — تُحسب على **صافي الفاتورة قبل الـ `14%`** وتُقيد كأصل متداول.
- **الحل التقني المفتوح في ERPNext:** `Axentorllc/erpnext_egypt_compliance` (فرع `version-16`، GPL-3.0) + `ERPNext ETA Signer` على ويندوز متصل بـ `USB Token` (Egypt Trust / مصر للمقاصة).

### 2. الأتمتة (`n8n` + `WATI` + `Cloudflare`)
- إشعارات واتساب آلية عبر `Webhook (HMAC-SHA256)` عند `on_submit`، وتنبيهات الورشة، ومتابعة الفواتير المتأخرة يومياً.
- **ملاحظة تقنية:** رفع `Request Timeout` في Frappe Webhook فوق `5` ثوانٍ (مثلاً `> 10s`) لتفادي إعادة المحاولة 3 مرات وتكرار الرسائل.

### 3. الاستضافة والتكلفة (بأسعار 19 ديسمبر 2026: `$1 = 54.29 ج.م`، `€1 = 57.95 ج.م`)
- **تراخيص Odoo Enterprise Custom:** وفر يقارب **451 ألف ج.م** خلال 3 سنوات لـ 15 مستخدماً عند استخدام `ERPNext` أو `MADAR V3` (صفر رسوم مستخدمين).
- **خوادم Hetzner Cloud (الاستضافة الذاتية لـ ERPNext v16):**
  - `CX23` (2 vCPU, 4 GB RAM, 40 GB SSD): ~`€7.09/شهر` (~`4,930 ج.م/سنة`).
  - **`CX33` (الموصى به)** (4 vCPU, 8 GB RAM, 80 GB SSD): ~`€14.69/شهر` (~`10,215 ج.م/سنة`) — يدعم 10–25 مستخدماً + Chromium PDF + `n8n`.
  - `CX43` (8 vCPU, 16 GB RAM, 160 GB SSD): ~`€26.18/شهر` (~`18,206 ج.م/سنة`).
  - `Frappe Cloud` المُدار: `$50` (Standard) / `$100` (Growth) شهرياً.

### 4. خارطة طريق الإطلاق في 6 أسابيع (في حال اعتماد ERPNext v16)
1. **الأسبوع 1:** `frappe_docker` (`compose.yaml` الإنتاجي) + `hrms` + `erpnext_egypt_compliance` + `bench setup-chrome` + SSL + نسخ احتياطي خارجي.
2. **الأسبوع 2:** شجرة الحسابات المصرية (`14%`، `1%/3%`، عينات، خردة) + هيكل المخازن (رئيسي، بواقي، WIP، منتج تام، خردة، مقاولي باطن) + تكويد `GS1/EGS` و`Multi-UOM`.
3. **الأسبوع 3:** محطات العمل وقوالب `BOM` + تطبيق `signage_ops` (`Sheet Cutting Log`) + `Nestbolt`/`SheetNest`.
4. **الأسبوع 4:** اختبار `ETA Pre-production` بالختم الإلكتروني + Webhooks لـ `n8n` و`WATI`.
5. **الأسبوع 5:** تشغيل تجريبي متوازي (`Dry Run`) لـ 10–15 أمر شغل (تشمل تقطيع + تركيب + عينة مجانية).
6. **الأسبوع 6:** الجرد الافتتاحي والانطلاق الفعلي (`Go-Live`) على بيئة إنتاج `ETA`.

---

## القسم السادس: الخلاصة والقرار التنفيذي (مقارنة المسارات الثلاثة)

| المحور | **MADAR V3 الحالي** | **ERPNext v16** | **AureusERP** |
|---|---|---|---|
| **الجاهزية الآن** | **يعمل فعلاً** (156 جدولاً، بيانات حقيقية، شاشات V2، أمان دخول وPIN `8563`، تعافٍ DPAPI) | يحتاج تنصيب Docker وتوطين وإعداد | يحتاج تنصيب Laravel 13 وتخصيص |
| **نقطة التفوق** | الصيانة الميدانية، ماكينات ATM، مراجعة الصور قبل/بعد، الورشة، البواقي، الخزينة، الفواتير | `Multi-level BOM`، `Work Orders`، `Job Cards`، `Plant Floor`، المحاسبة الدائمة، وإضافة `ETA` الجاهزة | كود Laravel/Filament نظيف ومألوف لمطوري PHP ورخصة MIT |
| **الفجوة الأساسية** | لا يملك محرك `Multi-level BOM` متعدد المستويات ولا ربط `ETA` الرسمي حتى الآن | يحتاج تطبيق `signage_ops` وتخصيص إدارة الصيانة الميدانية الخاصة بك | بلا توطين `ETA` مصري وبلا `Plant Floor` بعمق ERPNext |

### الأسئلة الخمسة لحسم القرار:
1. هل تصنعون لوحات إعلانية مضيئة (`3D Letters / Light Boxes / Acrylic`) فقط أم أيضاً هياكل معدنية وكبائن ATM؟
2. هل كل طلب بتصميم ومقاسات مختلفة (`ETO`) أم توجد منتجات بمقاسات ثابتة؟
3. هل المطلوب تتبع كل مرحلة إنتاجية (`قص ← لحام ← دهان ← تجميع ← تركيب`)؟
4. هل سيغطي النظام الحسابات الكاملة والخزينة والعملاء والموردين والفاتورة الإلكترونية `ETA`؟
5. هل سيعمل النظام على سيرفر Ubuntu خاص عبر المتصفح لكل أجهزة الشركة؟

### المسارات المتاحة للتنفيذ الفوري:
- **المسار (1) — تطوير MADAR V3:** الإبقاء على `MADAR V3` ونقل أنماط التصميم/BOM ومراحل التشغيل وفصل العينات وضرائب `14%` و`1%/3%` وحساب صافي الربح الدقيق إليه.
- **المسار (2) — التحول إلى ERPNext v16 (أو AureusERP):** تنصيبه وتخصيصه لـ `Signage Manufacturing` وترحيل البيانات إليه.
- **المسار (3) — التكامل الهجين:** `ERPNext v16` للمصنع والمحاسبة والضرائب (`ETA`) + `MADAR V3` للمواقع والصيانة الميدانية والصور، مع الربط بينهما عبر `n8n` / API.
