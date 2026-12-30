# خطة استكمال الحقول والشاشات الناقصة في واجهة MADAR V3 (`system/apps/web/`)

**المسار المرجعي:** `c:\Users\Carlos.wok\Desktop\carlos-madar-v3\.madar-development\UI-FIELDS-COMPLETION-PLAN.md`  
**القاعدة الذهبية:** لا يتم تعديل أي معادلات أو طرق حسابية/محاسبية في `system/src/` — المطلوب فقط استكمال الحقول، النماذج، الأزرار، وربط الواجهات (`system/apps/web/assets/app.mjs` و`app.css`) بالـ APIs والأوامر الموجودة فعلياً في `system/apps/api/server.mjs` و`system/src/sync/v3-operation-dispatcher.mjs` (مع إضافة أي حقول ناقصة بشكل متوافق مع المخطط الحالي).

---

## 1. جرد الفجوات والحقول الناقصة في الواجهة الحالية

### أ. عروض الأسعار والتسعير (`renderQuotationsConsole` — `app.mjs`)
- **النقص الحالي:**
  - نموذج `إنشاء عرض سعر جديد` (`#qt-new`) يحتوي على 4 حقول فقط (`displayNumber`, `description`, `quantity`, `unitPriceEgp`)، **وينقصه:**
    - اختيار العميل (`clientId` — مدعوم بالفعل في `createQuickQuotation`).
    - إضافة **أكثر من بند (Multi-line items)** داخل العرض.
    - ربط **حاسبة التسعير والتغليف** (`/api/v3/pricing/calculate`, `/api/v3/pricing/packaging-estimate`, `/api/v3/pricing/quotes`) ومراجعة فروق الأسعار المرجعية (`/api/v3/pricing/quotes/{id}/reference-changes`) مباشرة من شاشة عروض الأسعار.
    - حقل الملاحظات / مدة صلاحية العرض.

### ب. المبيعات والفواتير (`renderInvoicesConsole` — `app.mjs`)
- **النقص الحالي:**
  - التأكد من دعم **تعدد البنود (Multi-line items)** في فاتورة البيع المباشرة (`sales.invoice.quick-issue`)، وحقول الخصم (مبلغ أو نسبة)، والضريبة الاختيارية، وتاريخ الاستحقاق، والملاحظات.
  - استعراض **كشف حساب العميل** داخل الواجهة (JSON + PDF عبر `/api/v3/sales/customers/{id}/statement`) بدلاً من الاكتفاء بزر تحميل PDF من صف الفاتورة.
  - تحسين واجهة **تحصيل وتوزيع الدفعات** (`sales.payment.collect`) لتعرض فواتير العميل المفتوحة وتسمح بتوزيع سند واحد على عدة فواتير بوضوح.

### ج. الورشة وأوامر التشغيل وتخطيط القص (`renderWorkshopConsole` — `app.mjs`)
- **النقص الحالي (كبير):**
  - الـ Backend يدعم دورة كاملة غير ظاهرة في الواجهة:
    1. **استلام الأمر (`workshop.order.accept`)** و**تعيين العامل (`workshop.order.assign`)**.
    2. **مؤقت التشغيل (`workshop.session.start`, `workshop.session.pause`, `workshop.session.resume`)** وعرض إجمالي الوقت المسجل.
    3. **مراحل الإنتاج (`workshop.stage.start`, `workshop.stage.complete`)** (`design`, `cut`, `assembly`, `finishing`, `packaging`) مع شريط تقدم المراحل.
    4. **تسجيل مصروف إضافي (`workshop.extra-cost.submit`)** من الواجهة (حالياً يوجد الاعتماد والرفض فقط بدون زر إضافة مصروف إضافي!).
    5. **واجهة تخطيط القص (`POST /api/v3/workshop/cut-plans/propose`):** غير موجودة في شاشة الورشة! المطلوب إضافة تبويب/نافذة في الورشة لإدخال أبعاد القطع والخامة، ومعاينة مخطط `SVG`، وتنزيل ملف `DXF R12`.

### د. دليل العملاء والماكينات والصيانة (`directory` & `cycles` — `app.mjs`)
- **النقص الحالي:**
  - **العملاء (`clients`):** نموذج الإضافة يطلب `clientCode`, `name`, `nameAr`, `nameEn` فقط؛ يُفحص إضافة/عرض الحقول المتاحة في جدول `clients` (الهاتف، العنوان، البريد، ملاحظات) وإمكانية التعديل.
  - **الماكينات (`machines`):** التأكد من إمكانية تعديل بيانات الماكينة/الموقع/العميل بوضوح من جدول الدليل.
  - **دورات وأوامر الصيانة (`renderMaintenanceCyclesConsole`):** تحسين نموذج إنشاء الدورة ونشر المناطق ليكون منظماً في تبويبات/خطوات واضحة، مع عرض كروت الصيانة وحالة كل زيارة ومرفقاتها ورفع/مراجعة الصور.

### هـ. المخزون والعُهد والخزنة والرواتب (`inventory`, `treasury`, `payroll` — `app.mjs`)
- **النقص الحالي:**
  - **المخزون (`inventory`):** التأكد من وجود واجهة واضحة لـ **بيع البواقي (`inventory.offcut.sell`)** وربطها بالخزنة، و**حجز/تحرير البواقي**، و**تأكيد قص العامل**، و**مراجعة تكلفة القص**.
  - **الخزنة والمالية (`treasury`):** عرض تقرير **الربحية ومراكز التكلفة** (`GET /api/v3/finance/profitability`) بشكل جدولي منظم داخل شاشة الخزنة والمالية.
  - **الرواتب (`payroll`):** التأكد من وضوح نماذج إضافة/تعديل الراتب الأساسي (`payroll.salary.approve`)، تسجيل الحضور والغياب والإضافي والمكافآت والخصومات (`payroll.adjustment.record`)، وتجهيز واعتماد كشف الشهر (`payroll.run.prepare`, `payroll.run.approve`).

---

## 2. مراحل التنفيذ المطلوبة (بدون تعديل المنطق الحسابي)

1. **المرحلة 1 — عروض الأسعار والتسعير (`quotations`):** إضافة اختيار العميل، تعدد البنود، وربط حاسبة التسعير والتغليف في شاشة عروض الأسعار.
2. **المرحلة 2 — الورشة وتخطيط القص (`workshop`):** إضافة أزرار/نوافذ المؤقت، المراحل، تسجيل مصروف إضافي، وتبويب تخطيط القص (`SVG` + تحميل `DXF R12`).
3. **المرحلة 3 — المبيعات والفواتير والخزنة والمخزون (`invoices`, `treasury`, `inventory`):** استكمال تعدد بنود الفاتورة، شاشة كشف حساب العميل، واجهة بيع البواقي، وعرض تقرير الربحية في الخزنة.
4. **المرحلة 4 — الدليل والصيانة والرواتب (`directory`, `cycles`, `payroll`):** استكمال حقول العميل/الموقع/الماكينة، عرض تفاصيل كروت الصيانة، وتسهيل شاشات الرواتب والحضور.
5. **المرحلة 5 — التحقق الشامل:**
   - تشغيل من داخل `system/` (PowerShell `;`):
     `npm run check:syntax; npm run check:db-schema; npm run verify:boundaries; npm test -- --test-concurrency=1`
   - التأكد من بقاء الشكل المكتبي (أسود ورمادي) وحفظ جميع الاختبارات **PASS**.

---

## 3. فجوات إضافية كشفها الفحص العميق (Backend Endpoints & Commands غير مربوطة بالواجهة)

بفحص جميع الأوامر الـ 71 في `v3-operation-dispatcher.mjs` وجميع مسارات `/api/v3/` في `server.mjs` مقارنةً بـ `app.mjs`، تبيّن وجود الوظائف التالية جاهزة في الـ Backend لكنها غير مربوطة في واجهة الويب الإدارية:

### و. الخزنة وإيراد الصيانة (`treasury`)
- **`treasury.transfer.create`:** نافذة تحويل مالي بين الخزنة والحساب البنكي (Clearing).
- **`maintenance.cib-revenue.record`:** نافذة تسجيل وتوزيع إيراد صيانة CIB على الماكينات المكتملة.

### ز. تصدير مراكز التكلفة (`payroll`)
- **`/api/v3/payroll/cost-centers/pdf`** و **`/api/v3/payroll/cost-centers/xlsx`:** أزرار تصدير PDF و Excel داخل شاشة تقرير مراكز التكلفة.

### ح. الورشة وتأكيد قص البواقي (`workshop` / `inventory`)
- **`workshop.offcut.confirm-cut`:** إجراء تأكيد قص الباقي من واجهة الورشة/المخزون.
- **`workshop.session.start/pause/resume`**, **`workshop.stage.start/complete`**, **`workshop.extra-cost.submit`**, و**`/api/v3/workshop/cut-plans/propose`** (مذكورة في المرحلة 2).

### ط. الصيانة وإدارة الملفات والطوارئ وأرقام الفواتير (`maintenance`, `admin`, `invoices`)
- **`maintenance.card.reopen`:** زر إعادة فتح كارت صيانة للأدمن داخل شاشة دورات الصيانة.
- **`invoice.number-range.reserve` / `invoice.number.cancel`:** تبويب أو نافذة إدارة نطاقات أرقام الفواتير المحجوزة داخل المبيعات.
- **`/api/v3/admin/files/links/deleted`** و **`/api/v3/admin/files/integrity`:** عرض المرفقات المحذوفة وفحص سلامة مخزن الملفات المشفر داخل تبويب الإدارة / مركز الصحة.
- **`/api/v3/admin/emergency/reconcile`:** زر/إجراء المصالحة الطارئة في لوحة الإدارة/الطوارئ.

*(ملاحظة: أوامر المندوب الميداني `maintenance.visit.*`, `gps.duty.*`, `gps.points.append`, `/api/v3/rep/maintenance-work` خاصة بتطبيق Android المندوب وليست مطلوباً تكرارها في واجهة الأدمن.)*
