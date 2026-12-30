# MADAR V3 — سجل التقدم

## 2026-12-26 — استكمال تسعير عرض متعدد الخامات + معاينة معزولة وتحقق موسع
- **تسعير عرض متعدد الخامات:**
  - أُضيف `system/src/workshop/sheet-quote-pricing.mjs` بدالة `calculateSheetQuote` المشتركة بين الخادم والمعاينة: عدة ألواح، تحقق من الكميات الصحيحة وعدد الأجزاء، تفويض حساب الشبكة إلى `calculateExactSheetGrid` بحد 85% شاملًا، تجميع التكلفة المرجعية والفعلية، دعم تقدير مخصص التشغيل الشهري (`monthly-budget-estimate`) بالتحقق من تطابق القيمة، وتقريب سعر الوحدة لأعلى مع فصل الضريبة.
  - رُبط في `system/src/workshop/quotation-approval-service.mjs`: حفظ `sheetPricing` مع `item_components` (أبعاد/سحب/وحدة `sheet`) و`cost_snapshots` وربط `quote_versions.selected_cost_snapshot_id`؛ التحقق من تطابق الكمية وسعر الوحدة مع الحساب ومن UUID وصحة خامات نشطة `unit='sheet'`؛ تمرير `taxRateBps` المخزن إلى `issueAutoNumberedSalesInvoice` عند الاعتماد؛ إرجاع تفاصيل الحساب ضمن `listQuotationsOverview`.
  - رُبط في `system/apps/web/assets/app.mjs`: لوحة «تسعير متعدد الخامات» وزر «تفاصيل حساب الخامات»، إصلاح حساب شهر التقارير بتوقيت `Africa/Cairo`، إلزام سبب استثناء العربون عند التحويل بدون عربون، وتحويل نافذة تحصيل العميل إلى التخصيص اليدوي الكامل.
  - حُدّث `system/scripts/build-vercel-preview.mjs` لنسخ المحرك الجديد وتحديث shim المعاينة (26 ملفًا)، وأُضيف `system/scripts/verify-preview-workflows.mjs` لاعتراض كل الطلبات محليًا.
- **التحقق:** المركزة **9/9 PASS** (`sheet-quote-pricing` + `quotation-approval` + `owner-policy-v2`) و**9/9 PASS** (`web-assets` + `web-shell-access`)؛ `check:syntax` **233 PASS**؛ `check:db-schema` **1/1 PASS**؛ `verify:boundaries` **PASS**؛ بروفتا المعاينة (الجديدة ونسخة msedge من الأقدم) **PASS**؛ المجموعة الكاملة **282/284 PASS** عبر 3 دفعات تسلسلية، والفشلان فقط لقراءة الاختبارين قاعدة `madar_v3_demo` الدائمة ذات المخطط الأقدم (`LOCAL_SCHEMA_MIGRATION_REQUIRED`، دون لمسها). `test-postgres-local` **PASS** (PostgreSQL 18.7).
- **حدود:** لم يُدمج في `main`، ولا Push/نشر إنتاج، ولا لمس أي خادم أو قاعدة إنتاج أو V2. العوائق الخارجية (`.cdr`، أجهزة Android، لقطة V2 والمصفوفة، اعتماد المالك، مصادقة Vercel) قائمة.

## 2026-12-24 — إغلاق فجوات المراحل 05 و08 و10 محليًا (عزل كامل داخل المجلد فقط)
- **نطاق العمل:** جميع التعديلات والاختبارات نُفذت حصريًا داخل `carlos-madar-v3` بالذاكرة (`PGlite`) ودون تشغيل/إيقاف أي خادم أو الاتصال بقاعدة بيانات خارجية أو Ubuntu/PM2/V2.
- **المرحلة 05 (`compareCuttingPlansV2` + الشراء المباشر):**
  - إضافة دالة `compareCuttingPlansV2` في `system/src/workshop/owner-policy-v2.mjs` (ترتيب بالأقل تكلفة `BigInt` ثم الأقل هالكًا)، وربطها بـ`POST /api/v3/workshop/compare-plans-v2` (حظر `403` لغير الأدمن المالي).
  - توضيح مسمى `شراء خامة مباشر (بدون مورد)` وإضافة نافذة **مقارنة خطط الصرف (التكلفة الكلية أولًا ثم الهالك)** داخل `renderInventoryConsole` في `system/apps/web/assets/app.mjs`.
- **المرحلة 08 (ربط حاسبة المالك بعرض السعر + العربون الذري):**
  - فصل `openNewQuotationDialog(defaults)` وإضافة زر **«تطبيق في عرض سعر جديد»** داخل نافذة حاسبة المالك V2 مع تنبيه اعتماد المالك عند هامش `<25%`.
  - دعم `depositAmountPiasters` و`depositExemptionReason` اختياريًا داخل نفس معاملة `approveQuotationAndConvert` (`system/src/workshop/quotation-approval-service.mjs`) لاستصدار سند القبض أو توثيق الاستثناء ذريًا مع أمر الورشة والفاتورة، مع نافذة اعتماد تفاعلية في `app.mjs`.
- **المرحلة 10 (مصفوفة الإلغاء 10,000/7,000 + صورة الجودة + إصلاح عقد التسليم):**
  - إضافة `cancelWorkshopOrderWithSettlement` في `system/src/workshop/work-order-service.mjs` وتسجيلها في `v3-operation-dispatcher.mjs` كـ`workshop.order.cancel` (`finance.manage` فقط): قبل البدء = رد كامل + تحرير البواقي المحجوزة؛ بعد البدء = احتفاظ بالمدفوع + تصفية المتبقي لصفر + إغلاق المؤقت الجاري.
  - إضافة دعم `evidenceFileId` و`requireQualityPhoto` في `confirmWorkshopDelivery` (مع إصلاح شرط `files.scan_state <> 'rejected'` بدل عمود `deleted_at` غير الموجود).
  - إصلاح خلل عقد التسليم في `app.mjs` (كان يرسل `{workOrderId, acceptedByCustomer, deliveredAt}` بدل `{deliveredQuantity, customerAccepted, evidenceFileId?, requireQualityPhoto?}`) وإضافة أزرار الإلغاء/التسوية للأدمن فقط.
- **التحقق المعزول:** `stage10-cancel-and-delivery.test.mjs` **3/3 PASS** (24.3s) + `owner-policy-v2` (4/4) + `rbac-privacy-audit` + `quotation-approval` + `work-order-service` + `web-assets` + `web-shell-access` (**18/18 PASS**) + `check:syntax` (**230 وحدة محلية PASS**) + `check:db-schema` (**1/1 PASS**) + `verify:boundaries` (**PASS**).
- **مؤجل خارج نطاق العزل الحالي:** أي إعادة التقاط مرئي عبر خادم حي أو تشغيل PostgreSQL/Android/CDR/مزامنة سحابية/Push/نشر.

## 2026-12-24 — استكمال المراحل 01–14 محليًا + التدقيق الأمني الشامل + نسخة المعاينة المعزولة
- **معالجة الخصوصية والأمان (أولًا):**
  - حُظر `listWorkshopExtraCosts` في `system/src/dashboard/overview-query-service.mjs` على غير `admin` ممن يملكون `finance.manage`/`users.manage` (`403`).
  - أُصلح تسريب `workshop_material_purchases` (`total_piasters`) داخل `getCutPlanTemplatesOverview` في `system/src/dashboard/v2-screens-service.mjs` (تُرجع `[]` لغير الإدارة المالية)، ومُنعت إشعارات البث العامة عن غير الأدمن في `getNotificationsOverview`، وطُهّر `accepted_scope` من أي مفاتيح أسعار/هوامش لدور `operations` في `listWorkshopOrdersAdmin`.
  - اختبار التدقيق الشامل `system/test/auth/rbac-privacy-audit.test.mjs`: **PASS** (11 مسارًا ماليًا/إداريًا `403` لـ`operations`، 9 مسارات `403` لـ`rep`، حجب كامل للأسعار والهوامش والمشتريات).
- **ربط المحركات بالواجهة وAPI:**
  - إضافة `/api/v3/workshop/cut-grid-v2` (مع حذف `materialChargePiasters` لغير الأدمن) و`/api/v3/pricing/calculate-v2` (`403` لغير الأدمن) قبل المسار الأقدم `startsWith('/api/v3/pricing/calculate')` في `server.mjs`.
  - واجهة العملاء (المرحلة 04): أزرار `＋ إضافة سريعة (اسم + موبايل)`، `مراجعة المكرر`، و`الملف الموحد` (الأرقام، الفروع غير المحدودة، العروض، الصيانة، الفواتير، تنبيه الرصيد غير المعطل).
  - واجهة عروض الأسعار (06/07): نافذة **حاسبة المالك V2 (85% · ×3)** بشبكة عمودين متجاوبة متصلة مباشرة بخادم V3.
  - واجهة إعدادات النظام (03/12): لوحة إدارة **قواعد القرارات والاستثناءات** (`decision_rules`) مع رسالة نجاح/خطأ واضحة ورفض التعارض `409`.
- **الاختبارات النهائية المثبتة:**
  - `npm run test:postgres:local`: **PASS** على PostgreSQL 18.7 (159/1365/2010/363).
  - `npm run rehearse:migration`: **PASS** (هدفان مستقلان متطابقان، 3/3 مستورد ومعاد استخدامه، 165 review-only).
  - `npm run rehearse:recovery:local`: **PASS** بعد تحديث التوقع التاريخي إلى **160 جدولًا** (+ `windows-dpapi` SHA-256 verified وتنظيف كامل).
  - مجموعة المراحل 05–13 المركزة (20 ملفًا): **71/71 PASS** (0 fail / 0 skip).
  - بروفة القبول الشاملة `evidence/14-final-acceptance/rehearse-stage14.mjs`: **PASS** (7 لقطات شاشة، صفر أخطاء متصفح/HTTP للأدمن، جميع فحوص `403` وحجب الأسعار لمسؤول الورشة ناجحة).
- **المعاينة المحلية المعزولة:** خادم يعمل على `http://127.0.0.1:4174/` متصل بقاعدة `madar_v3_preview` المعزولة (لم تُلمس `madar_v3_app` أو `madar_v3_local` أو V2). لا كلمات مرور محفوظة في التوثيق.
- **الحالة العامة:** تطوير وتحقق محلي معزول مكتمل للمتاح؛ **لا يمثل اعتماد المالك للتصميم أو السياسات المالية أو قرار استبدال V2**.

## 2026-12-24 — المرحلتان 04 و06/07 (محركات السياسة الجديدة) (`VERIFIED LOCALLY`)
- **المرحلة 04 — العميل والملفات الأساسية:** `system/db/migrations/002-clients-master.sql` + `system/src/maintenance/client-master-service.mjs` + مسارات `/api/v3/clients/{quick,duplicates-review,:id/profile,:id/phones,:id/branches}`. توحيد صيغ الرقم المصري (`٠-٩`, `010`, `+20`, `0020`, `10`, أرضي)، قيد تفرد على `normalized_phone`، فروع نصية غير محدودة منفصلة عن مواقع الصيانة، ملف موحد مع تنبيه الرصيد دون تعطيل الطلب، ومراجعة المكرر القديم قراءة فقط دون دمج تلقائي. **تزامن PostgreSQL حقيقي:** محاولتان متزامنتان بـ`01099887766` و`+20 10-9988-7766` ← عميل واحد + رفض الثانية `CLIENT_PHONE_EXISTS 409`. إصلاح سباق `CREATE TABLE IF NOT EXISTS` في `ensureClientMasterSchema`/`ensureCommandCenterSchema` عبر `ensurePromises` WeakMap.
- **المرحلتان 06 و07 — محركات سياسة المالك:** `system/src/workshop/owner-policy-v2.mjs` (`calculateExactSheetUsageV2` بحد **85% شاملًا** دون تقريب شرائحي مع بقاء السياسة القديمة للمقارنة، `calculateExactSheetGrid` بدون تدوير، `calculateWorkshopPriceV2` بمعامل افتراضي **×3** ومستهلكات **5%** واستثناء **×1** وفصل الشحن وضريبة اختيارية وتحذير/اعتماد المالك تحت **25%**). اختبار `owner-policy-v2.test.mjs` **3/3 PASS** (كل الأمثلة الرقمية في §§06–07).
- **خصوصية الورشة (إصلاح ملاحظة المرحلة 02):** إخفاء قسم «تكاليف إضافية» وعمود «أثر الربح» وزر «+ مصروف إضافي» عن دور `operations` في `system/apps/web/assets/app.mjs`.
- **التالي:** ربط `owner-policy-v2.mjs` بواجهات العرض والقص (08)، ثم التحقق من المراحل 05 و09–14.

## 2026-12-24 — المرحلة 03: مركز القيادة والقرارات (`VERIFIED LOCALLY`)
- **ترقية إضافية آمنة:** `system/db/migrations/001-command-center.sql` (`schema_migrations`, `dashboard_layouts`, `decision_rules`) دون تغيير بصمة `db/design/*.sql`.
- **الخادم والخدمة:** `system/src/dashboard/command-center-service.mjs` (مصادر آمنة مع «بيانات غير متاحة» وتوقيت القراءة، مطابقة المبيعات/التحصيل/المديونيات/الخزنة بالقرش، محرك القواعد `order > client > material > category > global` ورفض تعارض الأولوية `409`، وحفظ/تخصيص/نسخ/استعادة الواجهات لكل مستخدم وجهاز). حصر `overview-query-service.mjs` بحيث لا يرى دور `operations` سوى عدادات الورشة فقط. ربط مسارات `/api/v3/dashboard/{command-center,layouts,rules}` في `integrations.mjs` و`server.mjs`.
- **الواجهة والأدلة:** `.madar-development/evidence/03-command-center/` (`rehearse-stage03.mjs`, `stage03-report.json`, `README.md`, 4 لقطات شاشة: مطوي/مفتوح/داكن/هاتف 390px).
- **التحقق:** `command-center` + `web-assets` + `web-shell-access` **13/13 PASS**؛ `check:syntax` **223 module PASS**؛ `verify:boundaries` **PASS**؛ `rehearse-stage03.mjs` **PASS** (4 لقطات، صفر أخطاء متصفح/HTTP، مطابقة 10,000/4,000/6,000، بقاء الواجهة بعد إعادة الدخول، صفر تسريب لحساب ثانٍ، عداد القرارات `1`).
- **ملاحظة:** ضبطنا `DEFAULT_WIDGETS` إلى `lg` بعد مراجعة اللقطات لإزالة الفراغ الجانبي؛ واجهة إدارة `decision_rules` تُستكمل في المرحلة 12.
- **التالي:** المرحلة **04 — العميل والملفات الأساسية** (ثم عقد الفاتورة والسند من 09 قبل تحويل العرض في 08).

## 2026-12-24 — المرحلة 02: الهيكل البصري والوصول (`VERIFIED LOCALLY`)
- **البروفة والأدلة:** `.madar-development/evidence/02-visual-shell-access/` (`rehearse-stage02.mjs`, `stage02-report.json`, `README.md`, 15 لقطة شاشة عبر **390/768/1366/1920** بالوضعين الفاتح والداكن).
- **إصلاحات بصرية ووظيفية:** (1) إصلاح أولوية `.icon-button.sidebar-close` في `system/apps/web/assets/app.css` لإخفاء زر الإغلاق على الشاشة المكتبية ومطابقة ألوان الشريط البترولي على الهاتف. (2) إزالة التسمية الثابتة «حساب الأدمن» في الشريط الجانبي داخل `system/apps/web/assets/app.mjs` واستبدالها باسم الدور الفعلي (`حساب المالك` / `موظف ورشة`).
- **التحقق:** `web-assets` + `web-shell-access` **9/9 PASS**؛ `check:syntax` **221 module PASS**؛ `verify:boundaries` **PASS**؛ `check:db-schema` **1/1 PASS**؛ `rehearse-stage02.mjs` **PASS** (15 لقطة، صفر أخطاء متصفح/HTTP، تباين WCAG 7.3–16.7:1، خطوط `IBM Plex Sans Arabic` و`IBM Plex Mono` محملة محليًا، خروج/انتهاء جلسة/سحب جهاز/403 مالي للورشة/رفض مندوب).
- **ملاحظات مرحلة تالية:** حصر `pending_approvals`/`pending_conflicts` في `dashboard/overview` (المرحلة 03)، وإخفاء قسم «تكاليف إضافية» وأثر الربح عن مسؤول الورشة في شاشة الورشة (المرحلة 10).
- **التالي:** المرحلة **03 — مركز القيادة والقرارات**.

## 2026-12-24 — المرحلة 01: العزل والجرد وخط الأساس
- **فحص الانطلاق (بلا قراءة أسرار ولا اتصال قاعدة):** الجذر `carlos-madar-v3`، الفرع `main` @ `76fa4ee`، Node `v24.21.0`، npm `11.19.0`. تعديلات المالك المحفوظة (`.gitignore`، `.madar-development/HANDOFF.md`، وملفا الخطة غير المتتبعين `11-INTEGRATED-IMPLEMENTATION.md` و`12-AGENT-START.md`) لم تُلمس. وجود `.env` و`system/.env` سُجّل كوجود فقط دون قراءة قيمهما.
- **حزمة الأدلة `.madar-development/evidence/01-foundation-inventory/`:** `rehearse-stage01.mjs` (بروفة ثابتة قابلة للتشغيل دون بيانات شركة)، `stage01-baseline.json`، `stage01-matrix.md` (9 مجموعات تنقل و27 تبويبًا + 31 صف وجهة/خدمة/جدول/دور/اختبار/V2/Stitch/فجوة + جدول بطاقات 00–31)، `rehearse-controls.mjs` و`stage01-controls.md` (252 زر/حقل/`data-*` في 39 دالة)، و`README.md` (الأوامر، أسماء متغيرات البيئة الـ20 مع الغرض/المصدر/المالك/التدوير دون قيم، خطة التراجع، نقطة البدء).
- **تحقق برمجي:** فحوص حدود العزل **19/19 PASS** (رفض المسارات الخارجية/المطلقة، العناوين غير loopback/المنافذ الخاطئة/بيانات الاعتماد المضمّنة، وأوضاع/متغيرات الإنتاج مثل `DATABASE_URL`/`VERCEL_TOKEN`)؛ ترقيم بطاقات 00–31 **متسلسل فريد 32/32**؛ جرد 97 ملف اختبار و94 وحدة `src` و4 ملفات مخطط و8 أصول ويب.
- **إصلاح مؤكد (شاشة عروض الأسعار):** كان `app.mjs` يطلب `/api/v3/directory?limit=100` (غير موجود، 404). استُبدل بعقد `/api/v3/sales/clients` مع الإبقاء على القائمة الفارغة عند الفشل. أُضيف اختبار مانع في `system/test/api/web-assets.test.mjs`. الاختبارات المركزة (`web-assets` + `directory-read`) **6/6 PASS**.
- **مجموعة الخط الأساس الكاملة (خلفية) — اكتملت:** `npm test -- --test-concurrency=1 --test-reporter=tap`؛ سجلها `.madar-development/evidence/baseline-2026-12-24-tests.log` ورمز الخروج **1** في `baseline-2026-12-24-exit.txt`. النتيجة `262 tests / 258 pass / 4 fail / 0 skipped / 0 cancelled` (684.6 ثانية). الفشل المسجل منفصلًا: 4 اختبارات بـ`ECONNREFUSED 127.0.0.1:55432` بسبب عدم تشغيل PostgreSQL المحلي المعزول (وليست فشلًا في الكود المعدّل).
- **لا تغييرات:** لا ترقية مخطط/`schema_migrations` ولا لمس V2/Ubuntu/PM2 ولا Push أو نشر. المرحلة التالية: **02 — الهيكل البصري والوصول**.

## 2026-12-17 — تنفيذ المراحل 1 ← 5 من CURRENT-ROADMAP.md
- **تثبيت الجلسة والتشغيل على البيانات الحقيقية:**
  - حُدّثت واجهة الويب (`system/apps/web/assets/app.mjs`) لحفظ رمز الجلسة (`madar-v3-web-token`) والشاشة النشطة (`madar-v3-web-section`) في `localStorage` واستعادتهما تلقائياً عبر `/api/v3/auth/me` عند عمل Refresh، مع مسحهما عند تسجيل الخروج أو انتهاء الجلسة.
  - أُوقف الخادم التجريبي الوهمي (`--demo-db`) وحُذفت قاعدتا `madar_v3_demo` و`madar_v3_ui_12136_138e707d`، وشُغّل الخادم الفعلي (`api:local`) على منفذ `4174` متصلاً بقاعدة `madar_v3_app` النظيفة (`setupRequired: true`, خالية من أي بيانات وهمية).
- **المرحلة 1 (تثبيت التشغيل الفعلي والتفريغ السحابي وأمان الدخول):**
  - أُعيد تهيئة قاعدة التشغيل `madar_v3_app` على المخطط الأحدث (`156` جدولاً، إصدار `v2`, بصمة `81c3426871e7fcfd13e09d9d5f3a76eee268fc7cead6edb6cf49df6b1d708bf8`)، مع إبقاء `setup/first-admin` مفتوحاً لإنشاء الأدمن الأول.
  - طُوّر `system/scripts/drain-cloud-buffer.mjs` ليصدّر `drainCloudBuffer()` ويدعم `--loop` و`--interval-ms` وأُضيف `drain:cloud-buffer` إلى `system/package.json` مع اختبار `test/sync/cloud-buffer-drain.test.mjs` (**PASS**).
  - أُضيف اختبار `test/auth/export-and-file-permissions.test.mjs` (**2/2 PASS**) لتأكيد حظر `401/403` على مسارات الملفات وتصدير التقارير والرواتب وكشف حساب المبيعات.
- **المرحلة 2 (استكمال شاشات خارطة طريق V2 بالواجهة المكتبية الأسود والرمادي):**
  - أُضيف `system/src/dashboard/v2-screens-service.mjs` ورُبط عبر `apps/api/integrations.mjs` و`apps/api/server.mjs` تحت `/api/v3/v2-screens/*` مع تسجيل `/assets/v2-screens.mjs` في `WEB_ASSETS`.
  - أُضيفت الشاشات: رادار المشرف (`supervisor`)، دفتر الأستاذ العام (`accounting`)، المشتريات والموردون (`purchases`)، الحضور والورديات (`attendance`)، مساحة الفني بدون أسعار (`technician`)، مراجعة الصور وطلبات تصحيح الماكينات (`photo-review`)، الأرشيف والموظفون والبلاغات (`archive-employees`)، مركز الإشعارات وأحداث التشغيل (`notifications`)، إعدادات النظام (`settings`)، قوالب القص ومشتريات الورشة (`cut-templates`)، وتفاصيل أمر الصيانة مع ترتيب صور قبل/بعد بالسحب والإفلات (`maintenance-detail`).
  - أُضيف عزل أخطاء الشاشات (`renderActiveSectionSafely`) وحالات `Loading / Error / Empty` الموحدة (`renderStateCard`) في `app.mjs` و`app.css`. اختبار `test/dashboard/v2-screens.test.mjs`: **2/2 PASS**.
- **المرحلة 3 (المزامنة السحابية ومركز الصحة — Cards 05, 08, 27):**
  - أُضيف `system/src/sync/queued-downloads-service.mjs` (إدارة التنزيلات المعلقة مع استئناف offset والتحقق بـ SHA-256) و`system/src/finance/offline-invoice-reconciliation.mjs` (استعادة عداد الفواتير من الخادم ومصالحة الفواتير غير المتصلة عند العودة).
  - وُسّع `getSystemHealthCenter` و`renderHealthCenterConsole` ليشملا `storageInventory` (جرد الملفات المشفرة وحماية مفاتيح `windows-dpapi` ووجهات النسخ الاحتياطي). اختبار `test/sync/phase3-sync-and-health.test.mjs`: **3/3 PASS**.
- **المرحلة 4 و 5 (السياسات، التعافي الشامل، والنقل النهائي — Cards 14–19, 26, 30):**
  - أُعدّت وثيقة مراجعة القرارات المحاسبية والورشة في `.madar-development/ACCOUNTING-AND-WORKSHOP-POLICY-DECISIONS.md` ودليل النقل النهائي في `.madar-development/PRODUCTION-CUTOVER-RUNBOOK.md`.
  - وُسّع `system/scripts/rehearse-recovery-local.mjs` ليشمل التعافي للمخزن المشفر ومفاتيح `windows-dpapi` بجانب PostgreSQL: **PASS** (156 جدولاً / 1305 عموداً / 1943 قيداً / 353 فهرساً + `windows-dpapi` SHA-256 verified).
- **التحقق النهائي (من داخل `system/`):**
  - `npm run check:syntax`: **205 modules PASS**.
  - `npm run check:db-schema`: **1/1 PASS**.
  - `npm run verify:boundaries`: **PASS** (3 paths, 3 endpoints blocked).
  - `npm test -- --test-concurrency=1`: **237/240 PASS** (1 skipped بسبب انشغال المنفذ 4174 بالخادم التجريبي المحلي؛ فشلان مسبقان `31 !== 30` في `test/api/live-demo-e2e.test.mjs` و`test/dashboard/overview-query.test.mjs` مرتبطان ببيانات `madar_v3_demo`).

## 2026-12-17 — استكمال واجهة MADAR V3 وفق UI-FIELDS-COMPLETION-PLAN.md
- **عروض الأسعار والتسعير (`renderQuotationsConsole` + `quotation-approval-service.mjs`):** دعم اختيار العميل وتعدد البنود (`items`) وتاريخ الصلاحية (`validUntil`) في إنشاء عرض السعر مع التوافق الخلفي الكامل، وربط أزرار حاسبة التسعير وحاسبة التغليف وفحص فروق الأسعار المرجعية (`/api/v3/pricing/quotes/:id/reference-changes`) مباشرة من شاشة العروض.
- **الورشة وتخطيط القص (`renderWorkshopConsole`):** إضافة أزرار استلام الأمر (`workshop.order.accept`)، المؤقت (`workshop.session.start/pause/resume`)، مراحل الإنتاج (`workshop.stage.start/complete`)، تسجيل مصروف إضافي (`workshop.extra-cost.submit`)، ونافذة تخطيط قص الألواح (`POST /api/v3/workshop/cut-plans/propose`) مع معاينة `SVG` (عبر `Blob` متوافق مع CSP) وتحميل ملف `DXF R12`.
- **المبيعات والخزنة والمخزون:**
  - `renderInvoicesConsole`: دعم تعدد البنود والخصم (مبلغ/نسبة) والضريبة في الفاتورة المباشرة، وعرض كشف حساب العميل JSON + PDF (`/api/v3/sales/customers/:id/statement`)، وحجز نطاقات أرقام الفواتير (`invoice.number-range.reserve`).
  - `renderTreasuryConsole`: إضافة التحويل المالي بين الخزنة والحساب الرئيسي (`treasury.transfer.create`) وتسجيل وتوزيع إيراد صيانة CIB (`maintenance.cib-revenue.record`).
  - `inventory`: إضافة زر ونافذة تأكيد قص الباقي المحجوز (`workshop.offcut.confirm-cut`).
- **الدليل والصيانة ومركز الصحة:**
  - `directory-service.mjs` + `app.mjs`: دعم حقول جهة الاتصال والهاتف والبريد والعنوان والملاحظات عند إنشاء العميل.
  - `renderMaintenanceCyclesConsole`: إضافة إجراء إعادة فتح كارت الصيانة (`maintenance.card.reopen`).
  - `renderHealthCenterConsole`: إضافة فحص سلامة المخزن (`/api/v3/admin/files/integrity`)، عرض المرفقات المحذوفة (`/api/v3/admin/files/links/deleted`)، وتخطيط المصالحة الطارئة (`/api/v3/admin/emergency/reconcile`).
- **التحقق بعد التعديلات:** `check:syntax` **196 module PASS**؛ `check:db-schema` **1/1 PASS**؛ `verify:boundaries` **PASS**؛ `npm test -- --test-concurrency=1` **231/232 PASS** (0 fail، 1 skipped بسبب انشغال منفذ `4174` محلياً). `rehearse:web-ui:local` تعذر تشغيله لنفس سبب انشغال منفذ `127.0.0.1:4174` (`EADDRINUSE`).

## 2026-12-17 — شرائح إضافية لـCards16/17/20/05/08/26–27
- Card16: إضافة بيع offcut متاح بإغلاق ذري للحالة، سند قبض، إيداع خزنة، قيد استبعاد مخزون وربح/خسارة متوازن، وحراسة الفترة/حسابات mapping المعتمدة وaudit/idempotency. واجهة الأدمن تعرض الإجراء. اختبارات PGlite المركزة مضافة.
- Card17: إضافة تقديم العرض إلى `presented` ثم PDF عربي escaped للإصدار؛ المستند يوضح أنه لا يصدر فاتورة أو حركة مالية. تحويل المسودة يرفض قبل تقديمها.
- Card20: إضافة تعيين موظف نشط قبل تشغيل timer ورفض مصروف بسبب مطلوب مع audit، ومنع اعتماد المرفوض. أضيفت أزرار الواجهة.
- Card05: snapshot pull محدود للمواد بإسقاط ثابت وkeyset cursor/version/tombstones، ومن دون أسعار/مشتريات/أرصدة؛ لا توسعة لسحب باقي الكيانات.
- Card08: تأكد أن Windows Electron يضع مفتاح queue المشفر عبر `safeStorage` داخل profile، وأن العداد المحلي يتقدم ذريًا ولا يعيد الأرقام المحجوزة، والخادم يستعيد أعلى رقم عبر الفواتير والنطاقات والأرقام الصادرة. لا يثبت ذلك restore/reinstall كاملًا أو إكمال posting لفاتورة Offline.
- Card26 rehearsal يتوقع 156 جدولًا بعد إضافة `offcut_sales`. Card27 health response يضم أخطاء/نشاط النسخ واختبارات الاستعادة وآخر نجاح؛ لا يوجد inventory للمفاتيح/الملفات المشفرة.
- الفحوص النهائية: `check:syntax` **196 module PASS**؛ `check:db-schema` **1/1 PASS**؛ `verify:boundaries` **PASS** (3 مسارات و3 endpoints محجوبة)؛ `npm test -- --test-concurrency=1` **232/232 PASS**، صفر فشل/تخطٍ؛ و`rehearse:recovery:local` **PASS** بـ156/1305/1943/353. لا جهاز Android متصل ولم تجر تغييرات Android أو ادعاءات runtime، ولم تُشغّل بروفة UI/PDF جديدة.

## 2026-12-17 — استكمال مراجعة Cards16/17/18/20
- Card18: أضيف `renderRectangularCutSheetDxf` لتوليد DXF R12 هندسي لكل لوح، بوحدات mm وطبقة `CUT_PREVIEW`؛ المخرجات review-only ولا تنشئ حجزًا أو toolpath، والخدمة تصرح صراحة بالحاجة إلى إعادة الفتح والتحقق. أضيفت تغطية planner وAPI للـDXF ورفض geometry الفاسدة.
- المراجعة أثبتت أن quote approval والتحويل idempotent (Card17)، وإسناد العامل/إخفاء السعر ومراجعة المصروف الإضافي موجودة في الخدمات والواجهة (Card20)، ومخزون البواقي والحجز/التحرير موجود (Card16). لا يُعد ذلك إكمالًا للبطاقات.
- اختبارات مركزة Cards16/17/18/20: **16/16 PASS**، تشمل API/planner DXF، تسعير/موافقة عرض، worker lifecycle، اعتماد المصروف، المخزون/offcuts. لا اختبار فتح DXF في Corel ولا بروفة Windows UI/offline workspace.
- الفجوات المتبقية لهذه المجموعة: بيع offcuts/scrap وربطه بالخزنة (16)، الإصدار التجاري المرئي/PDF (17)، Corel round-trip واعتماد خطة القص (18)، وإثبات Windows/offline workbench وربط التكلفة في دورة كاملة (20). التفاصيل في `ALL-ERRORS-AND-GAPS.md`.

## 2026-12-17 — فحوص Cards05/08
- `change-feed`, local queue, offline invoice number reservation, operation engine، وSync API: **32/32 PASS**. الاختبارات تثبت actor-scoped outcomes؛ العملية المحلية لحجز رقم الفاتورة وإضافة الأمر للطابور ذرية وتعيد receipt idempotent، لكن لا تشمل إصدارًا ماليًا كاملًا offline ثم posting/reconciliation.
- لم أفتح نطاق actor أو أسمح snapshots لمستخدمين آخرين دون عقد projection/صلاحيات. تبقى entity snapshots وqueued downloads وإنقاذ العداد بعد restore/reinstall وAndroid runtime فجوات صريحة.

## 2026-12-17 — بروفة التعافي والقبول المحلي وإعادة الانحدار
- `npm run rehearse:recovery:local`: **PASS**؛ PostgreSQL dump/restore 155 جدولًا / 1,292 عمودًا / 1,920 قيدًا / 348 فهرسًا، probe صناعي 3 صفوف، والتنظيف ناجح. الملفات/المفاتيح لا تزال خارج نطاق البروفة.
- Card27 health/diagnostics focused: **7/7 PASS**؛ لا يدعي ذلك وجود backup/blob/key inventory في لوحة الصحة.
- بروفة الويب: **31 screenshots PASS** بين desktop/mobile، 0 browser errors و0 overflow. ظهر warning من pg عن استدعاء `client.query()` أثناء query قائم، لكنه لم يفشل البروفة.
- بروفات Windows المصدرية والمعبأة: **PASS** لكل منهما (isolated API/DB/profile، حماية queue/session، إعادة فتح). محاولتان متزامنتان قبلها فشلتا بسبب تعارض المنفذ ثم timeout لمساعد DPAPI أثناء Android build؛ أعيد التشغيل بعد انتهاء الحمل ونجحت.
- Android build: **PASS**؛ rep/admin **31/31** لكل flavor، debug وAndroidTest compile وunsigned release variants. لا جهاز متصل (`adb devices -l` فارغ).
- بعد التغييرات: `npm test -- --test-concurrency=1` **229/229 PASS**؛ `check:syntax` **195 module PASS**؛ `check:db-schema` **1/1 PASS**؛ `verify:boundaries` **PASS** (3 paths و3 endpoints محجوبة).
- لم تُنفذ اختبارات الأجهزة، Corel، ترقية NSIS التفاعلية، أو release موقّع/موزع. راجع الفجوات الفعلية المتبقية فقط في `ALL-ERRORS-AND-GAPS.md`.

## 2026-12-16 — متابعة Card13 إلى Card30 حسب الترتيب
- Card13: GPS sessions/playback, route proposal, presentation filters: **9/9 focused tests PASS**. لا جهاز Android/AVD متصل (`adb devices -l` بلا أجهزة)، ولا خريطة طرق حية؛ التفصيل في `ALL-ERRORS-AND-GAPS.md`.
- Cards14–20: اختبارات الخدمات/API المركزة للرواتب والتقارير المالية والحيازة/offcuts والتسعير/القص والفواتير وأوامر الورشة: **46/46 PASS**. لا يعني ذلك اعتماد السياسات أو وجود كل الواجهات/الحالات الميدانية؛ الفجوات المفصلة في سجل الأخطاء.
- Card05: فحوص change-feed/operation engine/queue المركزة **37/37 PASS**؛ actor-scoped pull سليم، ولا snapshots مشتركة بلا projection/authorization contract.
- Card08: ثُبتت queue/retry/receipt في المجموعة نفسها؛ تنزيلات offline/snapshots العامة/إصدار فاتورة offline بذريًا/runtime Android ما زالت مفتوحة.
- Card24: كشف اختبار API جديد أن heartbeat كان يقبل `deviceId` من body قبل هوية الجلسة. التكامل صار يأخذ `principal.deviceId` فقط؛ بعد الإصلاح **10/10 PASS** (API + coordinator). إثبات LAN على جهازين Windows لم يتوفر.
- Cards22/23: `npm run build:android:local` **PASS**؛ 31/31 unit tests لكل flavor (مندوب وإدارة)، debug builds وAndroidTest compile وunsigned release variants؛ evidence `system/.artifacts/android/android-build.json`. `adb devices -l` بلا أجهزة، لذلك لا runtime أو قبول ميداني. ظهرت تحذيرات SDK XML v4 وGradle 9 deprecations وlibsqlcipher strip؛ لم تمنع البناء. لا توزيع ولا versionCode change.
- Card29: لا أجهزة adb أو Windows peer إضافي؛ القبول الفعلي ما زال blocker.
- Card25: اختبارات الإدارة/التشخيص/الإصدارات **10/10 PASS**؛ لا توزيع إصدار/اختبار تحديث فعلي.
- Card04: rehearsal على هدفين صناعيين independent **PASS**، كل هدف 3 imported ثم replay 3 reused و165 review-only؛ لا مصدر تاريخي مصرح ولا reconciliation حقيقي.
- Card26: PostgreSQL loopback dump/restore **PASS** (155 tables / 1,292 columns / 1,920 constraints / 348 indexes) وتنظيف ناجح؛ ملفات مشفرة/مفاتيح DPAPI/وجهة ثانية غير مشمولة.
- Card27: health service/API checks **5/5 PASS**؛ مراقبة backup/blob/key status من اللوحة لا تزال غير موجودة.
- Cards28/30: لا final migration ولا قبول شامل على بيانات/أجهزة ميدانية؛ رفض استخدام قاعدة legacy أو ادعاء VERIFIED.
- أُضيف API test للطوارئ وكشف/إصلاح تفضيل هوية peer القادمة من العميل؛ `npm test -- --test-concurrency=1` بعد الإصلاح **228/228 PASS**، صفر فشل/تخطٍ. final checks: syntax **195 modules PASS**، schema **1/1 PASS**، boundaries **PASS**.

## 2026-12-16 — إعادة تثبيت خط الأساس المحلي
- شُغّل PostgreSQL 18.7 من `system/.local-data/postgres-integration` على `127.0.0.1:55432` بعد التحقق من عدم وجود مستمع سابق. بقي الخادم على loopback فقط.
- شُغّلت `npm test -- --test-concurrency=1`: **218/218 PASS**، 0 فشل/تخطٍ، بما فيها `test-postgres-local.mjs`. الاختبار أنشأ قاعدة تكامل مؤقتة باسم عشوائي، تحقق من loopback، ثم حذف قاعدة الاختبار.
- `npm run check:syntax`: **189 وحدة PASS**؛ `npm run check:db-schema`: **1/1 PASS**؛ `npm run verify:boundaries`: **PASS** (3 مسارات و3 وجهات محجوبة، bind `127.0.0.1:4174`).
- لم يُفتح أو يُعدّل `madar_v3_local` ولم تُشغّل بيانات `%APPDATA%`. لم تُجر تغييرات كود. خط الأساس المثبت أعلاه هو إعادة تحقق حالية؛ لا يثبت اكتمال أي بطاقة.
- قبل متابعة Card06/21: تدقيق المصدر الحالي وجد أن Windows يطلب افتراضيًا `madar_v3_local` ويلتقط فشل اتصال/مخطط قاعدة البيانات ثم يشغّل API بلا تكاملات، بينما API الافتراضي لا يركب DB إلا مع `--with-local-db`. يلزم معالجة قاعدة نظيفة وإعداد bootstrap محلي آمن دون ترحيل القاعدة القديمة أو تغييرها.

## 2026-12-16 — توصيل API وWindows بقاعدة MADAR V3 جديدة
- غُيّر الاسم الافتراضي إلى `madar_v3_app`، وأصبح `api:local` يركب قاعدة الأعمال ويهيئ المخطط/الأدوار تلقائيًا للقاعدة الجديدة؛ `api:shell:local` هو المسار الصريح للـshell بلا DB. رفض drift في مخطط أي قاعدة موجودة يبقى fail-closed.
- Windows يستخدم bootstrap وقاعدة `madar_v3_app`، ولم يعد يحوّل فشل DB إلى تشغيل بلا مصادقة؛ endpoint health يميز قاعدة الأعمال المتصلة من API shell. اختبر `setup/status` على API الفعلي وظهر `setupRequired=true` دون إنشاء حساب/كلمة مرور.
- أضيف اختبار PostgreSQL loopback بقاعدة عشوائية أنشأ المخطط، أنشأ أول أدمن مرة واحدة، ورفض الإنشاء الثاني، وتحقق من بقاء وجود `madar_v3_local` كما هو؛ قاعدة الاختبار حُذفت بعده. لم تُفتح القاعدة القديمة أو تُرحّل.
- بروفة Electron المصدرية PASS. بُني Windows NSIS x64، وأضيفت ملفات SQL الناقصة من حزمة app.asar؛ بروفة Electron المعبأة الآن PASS وتتحقق من DB ورفض بيانات دخول صناعية. إعادة suite التسلسلية **220/220 PASS**؛ syntax **190**؛ schema **1/1**؛ boundaries PASS.
- لم تُجر بروفة تثبيت/ترقية NSIS تفاعلية لأن مثبت المستخدم قد يغيّر اختصارات/بيانات مستخدم خارج `system/` وطلب المالك صراحة عدم لمس `%APPDATA%`. لم يُثبّت فوق نسخة موجودة. Card21 تظل جزئية لهذا الدليل الخارجي.
- Card06/07/21 ما زالت IN_PROGRESS؛ فحوص منع كل مسارات التصدير/الملفات، rate limit للمصدر، orphan blob reconcile، اختبار NSIS التفاعلي وباقي متطلبات البطاقات لم تُغلق بمجرد نجاح هذه الشريحة.

## 2026-12-16 — تقوية حدّ محاولات الدخول
- أضيف حدّ API قدره 20 محاولة فاشلة لكل عنوان peer خلال 15 دقيقة، مع سقف 2048 bucket وتنظيف المنتهي؛ يستخدم `socket.remoteAddress` ولا يثق برؤوس `X-Forwarded-For`. نجاح الدخول يمسح bucket، ولا تُحسب أخطاء الخدمة غير المتعلقة ببيانات الدخول.
- أضيف `LOGIN_RATE_LIMITED` كخطأ آمن وواجهة Windows تعرض رسالة انتظار؛ اختبار API يثبت الحد، تجاهل forwarded header، واستقلال عنوان peer آخر: **1/1 PASS**.
- تحقق focused للمصادقة/bootstrap: **4/4 PASS**؛ `check:syntax`: **191 module PASS**؛ boundaries PASS. full serial suite بعد الشريحة **221/221 PASS**.
- Card06 تبقى IN_PROGRESS؛ لا يثبت هذا حدًا موزعًا عبر عمليات متعددة ولا يحل محل rate limiting لحساب المستخدم في خدمة المصادقة. Card07 ما زالت تحتاج orphan-blob inventory/reconciliation. وافق المالك على حجر قابل للاسترجاع فقط للملفات التي يثبت خلوها من كل مرجع ونقل نشط؛ التنفيذ لم يبدأ بعد.

## 2026-12-16 — Card07 جرد blobs يتيمة وحجر قابل للاسترجاع
- أضيف جرد محلي للملفات المشفرة `.m3f` ومطابقة مع فهرس `files` والنقل النشط؛ المرشح لا يصنف مؤهلًا للحجر إذا وجد أي سجل hash مفهرس أو transfer pending/transferring. لا يشمل جرد الملفات المخفية المؤقتة ولا يعرض محتوى الملفات.
- أضيف API للأدمن لمعاينة orphan candidates، حجر blob محدد بعد إعادة التحقق داخل معاملة، عرض الحجر، واسترجاعه بعد إعادة فحص عدم وجود index reference؛ جميع إجراءات النقل/الاسترجاع تسجل `audit_log`. الملفات تنقل داخل مخزن V3، مع manifest قابل للاسترجاع، ولا حذف نهائي أو استبدال ملف موجود.
- أضيفت لوحة مركز الصحة لأوامر المعاينة والحجر/الاسترجاع مع تأكيد صريح، وتوثيق حدود recovery في `system/docs/LOCAL-FILE-STORE.md`.
- اختبارات الملفات/API المركزة **12/12 PASS**؛ بروفة واجهة بأهداف صناعية معزولة **28 screenshot PASS، 0 browser errors/overflow** وتشمل جرد→حجر→استرجاع وسجل التدقيق. لا تمس الاختبارات `madar_v3_app` أو `madar_v3_local`.
- card07 تظل IN_PROGRESS: لا Android device/runtime، ولا اختبار فشل طاقة أثناء نقل filesystem، ولا استرجاع مخزن ومفاتيح DPAPI كامل. يلزم full serial suite بعد إضافة الشريحة قبل اعتماد تقدم المرحلة 2.

## 2026-12-16 — بيانات V3 صناعية وCards09–12
- أضيف `seed:app:demo:local` بمسار مقيد يكتب إلى `madar_v3_app` على `127.0.0.1:55432` فقط؛ ينتج عميل/منطقة/موقع/ماكينة/دورة/طلب/كارت بأكواد `DEMO-*`، مع تحقق وإعادة تشغيل idempotent. تم فحص الهوية وأعداد الجداول قبل الزرع (users/clients/files/cards/invoices كلها 0). الآن لا تُنشأ بيانات دخول أو admin؛ يبقى first-admin setup مفتوحًا. توثيق الدليل: `evidence/madar-v3-app-synthetic-seed-2026-12-16.json`.
- خدمة directory للقراءة فقط استعلمت من `madar_v3_app` وأعادت العميل والمنطقة والموقع والماكينة التجريبية بارتباطات صحيحة؛ لا API session أو مستخدم حقيقي في الاختبار. الدليل `evidence/madar-v3-app-directory-verify-2026-12-16.json`.
- Card09/UI: بروفة Electron/browser على DB صناعية مؤقتة **31 screenshots PASS، 0 browser errors، 0 overflow**. Card10: تمت قراءة directory المعبأ في قاعدة التطبيق من service. هذه شرائح إثبات وليست اعتمادًا كاملًا للبطاقتين.
- Card11: أضيفت قائمة دورات CIB ومراجع المناطق/المندوبين، REST create/list/publish مع تحقق `maintenance.manage` في التكامل، ربط دقيق للـarea+rep ومنع تكرار المناطق في UI. بروفة UI أدخلت عميل/مندوب/ماكينة صناعية، أنشأت دورة ونشرت المنطقة عبر API، تحققت من إنشاء الكارت وسجلين audit؛ اختبارات API/service المركزة **3/3 PASS**. لا توجد سجلات CIB تشغيلية في `madar_v3_app`، وبروفة Card11 استخدمت قاعدة مؤقتة.
- Card12: بروفة الويب ربطت دورة CIB بزيارة وسبب/إجراء وصورة JPEG صناعية مشفرة؛ اختيرت الصورة بعد معاينتها، حُفظ snapshot ثم صدر PDF مصادق عليه (156,262 bytes) وPPTX من خلال UI/API، وتأكدت تواقيع PDF/ZIP واستبعاد الملاحظة الداخلية من PowerPoint. اختبارات API/service/document **7/7 PASS**. الدليل الأحدث `evidence/web-ui-visual-review-2026-12-16-0773b2f8.json`.
- الانحدار الكامل بعد Card11 اجتاز **226/226 PASS**؛ وبعد تحديث rehearsal Card12 syntax **194 PASS** وboundaries PASS، المركّز report **7/7 PASS**، UI rehearsal **31 لقطة PASS**. تغييرات Card12 اللاحقة كانت بأداة البروفة لا خدمة التصدير.
- الترتيب مستمر: إكمال فجوات Card12 ثم Card13 GPS، 14–20؛ Card07 و22 ما زالتا تتطلبان جهاز Android فعليًا لإثبات Room/Keystore/camera/process-death.

## 2026-12-16 — Card25 إدارة الإصدارات + معاينة Vercel static
- أُضيفت خدمة/مسارات/واجهة لإدارة `releases` و`release_targets` عبر `devices.manage` الموجودة. التحقق من انتقالات الحالة ومتطلبات الهدف والبصمة يتم قبل الإتاحة؛ لا تعديل schema أو migrations أو بيانات قاعدة فعلية.
- `scripts/build-vercel-preview.mjs` ينسخ واجهة V3 إلى `.artifacts/vercel-preview` ويضيف شريط تحذير وmock محليًا لكل `/api/v3/*`. كل الاستجابات صناعية؛ عمليات الكتابة لا تحفظ. نموذج الدخول يُملأ ويُرسل تلقائيًا للعرض.
- full serial suite **218/218 PASS**؛ `check:syntax` **189 modules PASS**؛ `verify:boundaries` PASS. Playwright static preview **29 حالة PASS**، وتشمل payroll run detail/employee file/cost centers، RTL، **0 overflow / 0 browser errors**؛ الدليل `evidence/vercel-static-preview-rehearsal-2026-12-16.json`.
- baseline verifier توقّف على mismatch للـHEAD فقط: baseline يشير إلى `7bf30cbe…` بينما checkout على `30f171145…`. لا تغييرات fingerprint أبلغ عنها؛ لم أُعد كتابة baseline لتجاوز اختلاف التاريخ.
- محاولة النشر المؤقتة انتهت بـ`login_required` قبل إنشاء deployment؛ يلزم تسجيل دخول مالك Vercel. عند نجاحها يكون الرابط مؤقتًا (60 دقيقة) ويحتاج claim. لا API/DB أو حفظ فعلي ولا نشر دائم بلا تسجيل/claim.

## 2026-12-15 — ترشيح تذبذب GPS للعرض + خدمة وحدة الويب
- أُضيفت وحدة `gps-track-presentation.mjs` (haversine، تقسيم فجوة >300 ثانية، تجميع نقاط <12 متر داخل كل مقطع) وطبقت داخل `renderGpsTrack` للعرض فقط. صف الجلسة وAPI يبقيان على البيانات الخام دون تعديل؛ النقاط تُرجع كمراجع أصلية.
- أُصلح سبب فشل بروفة UI: الوحدة الجديدة لم تكن في قائمة `WEB_ASSETS` الثابتة ففشل تحميل وحدة `app.mjs` بالكامل. سُجلت الوحدة، وأضيف اختبار regression يجلب كل relative import في `app.mjs` ويتأكد أنه يُخدم بـ200 + JavaScript + nosniff.
- اختبارات مركزة **8/8 PASS**، full serial suite **213/213 PASS**، syntax **185**، boundaries PASS، baseline **152/152**. بروفة UI بـ23 لقطة و0 أخطاء متصفح/HTTP؛ عُرضت جلسة GPS صناعية بـ11 نقطة خام بينما SVG رسم مقاطع/رؤوس مقلصة بعد الفلترة (2 segments, 4 vertices). الدليل `evidence/gps-jitter-presentation-2026-12-15.json` والتقرير `evidence/web-ui-visual-review-2026-12-15-549dd19a.json`.
- الفلترة تخص عرض الويب فقط ولا تُعدّل `gps_points` أو حسابات المسافة/الفجوات؛ لا Android runtime أو خرائط طرق.

## 2026-12-15 — Card07/22 ربط رفع صور Android بخدمة الملفات
- كشف فحص فعلي للكود أن `uploadPhotoChunked` يرسل أسماء JSON لا يقبلها V3 ولا يقرأ `transferId` كما يخرجه الخادم، ويستخدم link role غير صالح؛ و`SyncQueueWorker` لم يكن ينفذ pass للصور رغم التعليق، بل كان يترك العملية في حالة غير قابلة للاسترجاع.
- صحح النقل عقد request/response، استئناف offset، ومعرفات operation حتمية للرفع والربط. أصبحت الواجهة تطلب صراحة نوع الصورة قبل/بعد، ويحفظه `PhotoEntity` عبر migration Room إضافية 1→2. worker يتحقق من مسار blob المشفر، SHA، ويفك حتى 50MiB بالذاكرة فقط، يصفّر plaintext بعد النقل، ويربط الصورة بزيارة المندوب؛ يظل الخادم pending scan وغير قابل للتنزيل حتى قبول Defender.
- `npm run build:android:local`: **PASS**؛ rep **30/30** وadmin **30/30** unit، debug variants وAndroidTest compilation وunsigned minified releases PASS. APKs اختبار محلية غير موزعة؛ البصمات في `madar-v3/.artifacts/android/android-build.json`.
- أضيف `uploadsPhotoOverLoopbackResumingFromServerOffsetAndLinksSelectedRole`: يشغّل `V3SyncTransport` ضد خادم `ServerSocket` مؤقت على `127.0.0.1`, ويثبت init contract، استئناف من 29,771 بايت، استقبال كامل لباقي الـ600,123 بايت في chunks لا تتجاوز 256KiB، complete/fileId، وربط role=after مع operation ID ثابت. مر على flavorين في البناء الكامل.
- بعد إضافة الاختبار: rep **31/31** وadmin **31/31**؛ الـHTTP loopback integration **1/1 لكل flavor**. hashes APK الجديدة في evidence `android-card07-photo-upload-contract-2026-12-15.json`.
- `check:syntax` 183، boundaries PASS، baseline152/152. لا هاتف/AVD، لذلك camera/Room migration/Keystore/process-death لم تُشغّل على runtime؛ Card07 و22 تبقيان IN_PROGRESS. الـHTTP test loopback synthetic، وليس Android runtime أو API/V3 server حقيقيًا.
- **آخر نقطة:** عقد client/server موثق باختبار loopback عبر JVM والبناء ناجح. **التالي:** تحقق runtime عند توفر جهاز؛ استمر الآن في تدقيق متطلبات الخطة الأخرى المستقلة.

## 2026-12-15 — Card07 مراجعة محتوى مرفق بـDefender AMSI
- أضيف `windows-defender-amsi-scanner.mjs` لفحص in-memory، و`file-content-review-service.mjs`، ومسارا admin لقائمة pending scan ومراجعة ملف، وواجهة في مركز صحة النظام.
- Windows runtime يتحقق من صحة Defender وتحديث التواقيع خلال ≤7 أيام؛ لا يقبل إلا AMSI clean/not-detected. أي غياب/timeout/نتيجة غير محسومة يبقي pending. نتيجة الكشف تضع rejected وتعزل `file_locations`; كل قرار يسجل `file_operations` و`audit_log` في معاملة.
- workflow اختبار **7/7 PASS**؛ بروفة web استخدمت ملفًا صناعيًا مشفرًا وDefender الفعلي، سجلت accepted وSHA-256 مطابقًا: **23 screenshot، 0 browser errors/overflow**. الدليل `evidence/card07-content-review-2026-12-15.json`. syntax183، boundaries PASS، baseline152/152.
- full serial suite بعد إدخال actual Windows scanner اكتملت: **208/208 PASS**. لا EICAR/malware payload؛ فرع detection اختبر بعقد ماسح صناعي، ولا يثبت Android runtime.
- **آخر نقطة:** مراجعة حقيقية على Windows integrated. **التالي:** انتظر نتيجة suite الحالية، ثم انتقل لمزامنة Android أو فجوة Card07 مستقلة.

## 2026-12-15 — Card07 معاينة سجلات ملفات غير مرتبطة (بدون حذف) وواجهة فعلية
- أضيف `previewUnlinkedFileRecords` ومسار الأدمن `GET /api/v3/admin/files/unlinked?limit=1..100` وزر/جدول داخل مركز صحة النظام. يحمي الروابط المحذوفة القابلة للاستعادة، مراجع التقارير/التصميم/الأدلة المالية/التسليم/الترحيل، الإصدارات غير الأولية/مصدر النسخة، والتحويلات قيد التنفيذ.
- لا يتصل بالقرص لفهرسة blobs؛ كل سجل يوضح `storageInspection: not_performed` و`deletionEligible: false`. لا حذف أو تعديل.
- اختبار service+API: **5/5 PASS**؛ syntax181 وboundaries PASS؛ بروفة UI استخدمت سجلًا صناعيًا في DB مؤقتة، أتمت click→API 200→عرض candidate، **22 screenshot PASS، 0 browser errors/overflow**. لقطة المعاينة `evidence/2026-12-15-web-ui-unlinked-file-preview-desktop.png`.
- الدليل المحدث `evidence/card07-unlinked-file-preview-2026-12-15.json`. full serial suite بعد التكامل **206/206 PASS**؛ Card07 تظل IN_PROGRESS.
- **آخر نقطة:** service/API/UI متكاملة ومعاينة مرئية وانحدار كامل PASS. **التالي:** متابعة فجوات المرفقات/sync المستقلة؛ لا تحولها إلى حذف/تنظيف قبل وجود استعادة ومصالحة.

## 2026-12-15 — Card07/08 حراسة إعادة استخدام معرّف رفع الملف
- رُبطت idempotency لعملية رفع الملف بكامل بيانات الطلب، بما فيها `displayName`، لا بالجهاز والبصمة والحجم فقط. إعادة الطلب المطابق تستعيد الجلسة؛ تغيير الاسم مع نفس `operationId` يرفض بـ`FILE_TRANSFER_ID_REUSED`.
- اختبار `test/files/file-transfer-service.test.mjs`: **3/3 PASS**؛ syntax181، boundaries PASS، baseline152/152.
- لا يغير ذلك حالة Card07: لا فحص محتوى معتمد ولا واجهة مرفقات أو مزامنة هاتف أو أداة آمنة لتنظيف orphan blobs. لم يُشغّل full suite بعد هذه الشريحة.
- **آخر نقطة:** idempotency mismatch fix. **التالي:** التحقق من مسارات transfer/link المستقلة ثم متابعة gap واحدة قابلة للإثبات؛ لا تُعلن Card07/08 مكتملة.

## 2026-12-15 — SALE-02/03 إضافات دورة المبيعات وإعادة الانحدار
- reminders داخلية مستمرة: توليد مرة واحدة لكل فاتورة تجاوزت تاريخها وباقي عليها رصيد، بسجل `reminders` وaudit؛ لا إرسال خارجي أو جدولة خارج التطبيق.
- الإلغاء يرد مبلغًا محددًا لا يتجاوز المقبوض، يفحص رصيد الخزنة، يعكس قيد الإصدار، يثبت retained/refunded/cost/work-order impact بإصدار جديد، ويعرض حركة الاسترداد في كشف العميل/PDF. الضريبة غير صفرية توقف الإلغاء حتى قرار محاسبي.
- بعد السداد الكامل: مراجعة وصفية لا تغيّر القيم المالية مع نسخ محفوظة وتنزيل PDF لإصدار معين، أو فاتورة إضافية جديدة مرتبطة بالأصل. تقرير الربحية لا يكرر فاتورة عند تعدد snapshots ويحسب retained revenue للفواتير الملغاة.
- focused bundle **13/13 PASS**؛ full suite **205/205 PASS**؛ syntax181؛ boundaries PASS؛ baseline152/152؛ web UI rehearsal21/21، 0 browser errors. الدليل `evidence/sale-02-03-lifecycle-2026-12-15.json`.
- SALE-02/03 تبقيان IN_PROGRESS: customer-credit settlement، معالجة الإلغاء الضريبي، التعديل المالي للإصدار، واستعادة العرض/التصميم ليست منفذة/معتمدة. لا يُستنتج جاهزية مالية حقيقية من اختبارات PGlite.

## 2026-12-15 — استئناف PAY وFIN: تكامل واختبار فعلي محلي
- أكد فحص الملفات أن تقدم payroll-admin الذي سبق الـcheckpoint موجود: خدمة اعتماد الراتب/الحركات/التسوية والتقارير، dispatcher، API، وواجهة الموظفين والمسير، مع XLSX. أضيف اختبار PGlite شامل `test/payroll/payroll-admin.test.mjs`؛ يغطي مسيرًا صناعيًا كاملًا، جزئية الصرف، التسوية، التقارير، PDF/XLSX، journal balance وaudit: **PASS**.
- أضيف `finance-report-service.mjs` مع API وواجهة تعرض P&L من journal posted، حركة treasury منفصلة، receivables من invoice allocations، ربح الأقسام قبل/بعد overhead allocation، وتكلفة أجور القسم وربح الأمر المباشر. اختبار PGlite `test/finance/finance-report-service.test.mjs`: **PASS**، بما في ذلك رفض الأدوار والفترات غير الصالحة واستبعاد القيد draft.
- الاختبار المركّز المشترك: **2/2 PASS**؛ syntax لملفات service/API/web/payroll المعدلة: **PASS**.
- بقيت بطاقتا 14 و15/FIN-02 **IN_PROGRESS**؛ لم تُجرَ full suite أو visual rehearsal بعد آخر تغييرات. لا تعني التقارير اعتماد الحسابات/المراكز أو إكمال جميع التكلفة المباشرة والتوزيعات المحاسبية.
- **آخر نقطة:** Financial profitability API and interface are focused-tested. **الخطوة التالية:** full test suite + web rehearsal، ثم SALE-02/03 وبقية المتطلبات المستقلة، وتحديث package/status بعد اجتيازها.

## 2026-12-15 — SALE statement/overdue/allocation UI slice
- أضيف `renderCustomerSalesStatementPdf` وHTML عربي RTL آمن escaped، endpoint `/api/v3/sales/customers/:id/statement/pdf`، وقائمة `GET /api/v3/sales/overdue` للأدمن المالي فقط (متأخر غير مسدد حسب تاريخ القاهرة؛ لا إرسال/كتابة reminder).
- شاشة الفواتير تعرض كشف العميل PDF وقائمة المتأخرات. نموذج التحصيل الجديد يحمل كل الفواتير النشطة للعميل، يرتبها بأقدم due date ثم تاريخ الإصدار، ويسمح بتخصيص المبلغ لكل فاتورة؛ الخادم ما زال يعيد فرض أن المجموع يطابق السند وألا يتجاوز أي رصيد. أضيف paid/remaining في قائمة الفواتير.
- focused routes/document/dashboard: **4/4 PASS**، والترميز syntax للـAPI/UI/query **PASS**. Web rehearsal **21/21 لقطة PASS** بلا browser errors وبلا horizontal overflow.
- **الخطوة التالية:** شغّل suite serial وsyntax/boundaries/baseline بعد آخر التغيير. حالات SALE-02/03 ما زالت جزئية: reminders مخزنة أو آلية إرسال غير موجودة، status `overpaid` والcredit غير ممثلين، والإلغاء/الاسترداد/العكس/نسخ الإصدار الإضافية تتطلب lifecycle ومراجع محاسبية واضحة.
- لا تعامل هذه الشريحة كـSALE-02/03 مكتملة.
- انحدار ما بعد التعديل: full serial suite **201/201 PASS**، `check:syntax` **181 modules PASS**، `verify:boundaries` PASS وbaseline PASS (152 pre-existing fingerprints match). `npm run` لا يعرّف `check` أو `build` عامين؛ تم الاكتفاء بأهداف التحقق المتاحة والمناسبة. إجمالي النجاح لا يرفع البطاقات إلى VERIFIED بحد ذاته.

## 2026-12-15 — Card08 تزامن عمليات 10 مندوبين
- أضيف اختبار PGlite واختبار `scripts/test-postgres-local.mjs` لمحرك `applyOperation`: عشر هويات مستقلة بأجهزة وجلسات وصلاحيات منفصلة ترسل تحديثًا متزامنًا لعشر ماكينات؛ **10/10** تغييرات وإيصالات وأحداث pull ونسخ v2 صحيحة، وكل مندوب يسحب نتيجته وحدها. PostgreSQL loopback فتح **10/10 backend sessions** وhandlers متداخلة؛ سباق على ماكينة واحدة/نسخة واحدة حفظ `applied` و`conflict` وبقيت النسخة 2 دون دمج صامت. المركّز **11/11 PASS**.
- full suite **176/176 PASS** خلال **219863ms**؛ syntax159، boundaries PASS، baseline152/152. الدليل `evidence/card08-ten-representative-concurrency-2026-12-15.json`.
- حد الإثبات: الاختبار الفعلي استخدم قاعدة PostgreSQL loopback مؤقتة مع 10 sessions، لا إنتاجًا أو قياس throughput إنتاج أو هاتف/شبكة. ما زالت pull snapshots وoffline consumers وcounter restore وLAN election مفتوحة.
- حزمة MADAR-V3-DELIVERY متزامنة: **433/433** ملفًا وبصمة، و**232/232** مصدرًا مطابقًا، وكل قوائم أخطاء validator فارغة؛ الدليل `evidence/delivery-validation-2026-12-15.json`.

حالات التنفيذ المسموح بها: PENDING، IN_PROGRESS، BLOCKED، VERIFIED.
لا تُسجل VERIFIED إلا باختبار ودليل مناسب لنطاق البند.

| البطاقة | الحالة | الدليل/الناتج | التبعية أو الخطوة التالية |
|---|---|---|---|
| 00 | VERIFIED | BASELINE.md يحصر الفرع والشجرة والفروق وبصمات 152 مسارًا سابقًا؛ verify-baseline.mjs أكد التطابق. T22 المحلي يغطي الحواجز وtimeout/retry/receipt؛ PostgreSQL منفصل مربوط بـ127.0.0.1:55432 للاختبار فقط. لم يبدأ API V3 أو LAN أو جهاز حقيقي | إعادة فحص البصمة بعد كل مجموعة؛ حدود المحاكاة مسجلة في TEST-RESULTS.md |
| 01 | VERIFIED | حواجز V3 واختبارات رفض المسار والوجهة قبل الاتصال؛ PGlite وPostgreSQL binaries/cluster محليون داخل madar-v3 فقط؛ منفذ قاعدة الاختبار loopback ثابت. Java وأجهزة Android الفعلية غير متاحة/لم تُفحص | إعادة التحقق عند إعداد DB والهواتف؛ إثباتات الجهاز الفعلية في 29 |
| 02 | VERIFIED | SOURCE-INVENTORY-LOCAL.md: 18/20 شاشة، 368 API + 3 Cron + 154 system؛ SOURCE-SCHEMA-INVENTORY-LOCAL.md: 131 تعريف PG و216 index و59 تعريف SQLite ساكن | توافق سلوكي T16 بعد بناء العقود في 05؛ الأعمدة الديناميكية تحتاج مراجعة |
| 03 | VERIFIED | DATA-MODEL.md، 4 مسودات PostgreSQL، CLIENT-SCHEMA-PROJECTIONS.json (150 جدولًا، 1211 عمودًا، 1786 قيدًا، 327 فهرسًا)، SOURCE-SCHEMA-INVENTORY-LOCAL.md، SOURCE-FIELD-MAPPING.md، MIGRATION-PLAN.md. PGlite وPostgreSQL 18.7 المحلي أنشآ المخطط وفُحص قيد الهاتف المعتمد الوحيد | 562 تطابق اسم مرشح، 1268 قرار حقل REVIEW، 36 split-review، 23 archive-review؛ لا يقرأ بيانات حية. استخدم القواعد المدروسة فقط في 04 |
| 04 | IN_PROGRESS | محرك الترحيل الصناعي الآن أعاد البناء على هدفَي PGlite مستقلين: في كل هدف 3 import ثم 3 reuse بلا issues؛ 165 من أصل 168 جدول كتالوج بلا قاعدة صُنفت review-only، وأعيد تشغيلها بلا تضاعف. الدليل evidence/card04-isolated-migration-rehearsal-2026-12-15.json؛ suite 171/171 | تبقى المصالحة التاريخية خارج التحقق: لا snapshot مصرح به أو mapping معتمد؛ لا تُعامل fixture كبيانات مصدر |
| 05 | IN_PROGRESS | محرك المعاملة والإيصالات والتعارضات؛ dispatcher ثابت وpull actor-scoped. أضيفت snapshots محدودة للمواد فقط بإسقاط ثابت وkeyset cursor/version/tombstones ومنع الأسعار والأرصدة؛ focused change-feed tests محدثة | لا change-feed عام لغير المواد، ولا queued downloads أو parity harness شامل مع V2 أو دورة أجهزة فعلية |
| 06 | IN_PROGRESS | scrypt، hash للجلسات، صلاحيات DB وإعادة فحص داخل معاملة، جهاز مندوب واحد، ومحدد محاولات الدخول. تنظيف login hashes المنتهية؛ أضيف حد API لكل socket peer (20/15 دقيقة، سقف bucket) دون الثقة بـforwarded headers؛ اختبار مصدر/تجاوز header/استقلال المصادر PASS، وfull suite 221/221. إدارة حسابات/أجهزة عبر API والواجهة؛ سجل نشاط منقح؛ bootstrap: 3 roles/16 permissions/16 admin grants | حدّ العملية الواحدة ليس موزعًا؛ ما زال اختبار منع export/file access الكامل، دورة Android online-only الفعلية، وقبول الأمن متبقيين |
| 07 | IN_PROGRESS | مخزن AES-256-GCM وفهرس dedupe ونسخة v1؛ upload/resume/download chunks بحد 256 KiB ومعرّف عملية وجهاز وSHA-256؛ روابط محددة وصيانة soft-delete/restore preview/integrity؛ Windows DPAPI؛ Defender AMSI محلي مع health gate وتدقيق؛ pending-scan admin API/UI؛ رفع Android عقديًا؛ أضيف orphan blob inventory + quarantine/restore مع إعادة تحقق وتدقيق وواجهة. focused files/API 12/12؛ UI rehearsal 28 screenshots، 0 errors/overflow | لا Android runtime، ولا Power-loss/DPAPI full recovery drill، ولا versions بعد v1؛ البطاقة لا تزال جزئية |
| 08 | IN_PROGRESS | أساس queue المشفر وatomic mutation/retry/receipt؛ حجز رقم فاتورة offline وإدراج العملية محليًا ذريان وidempotent؛ Electron queue key عبر safeStorage داخل profile؛ العداد التالي على الخادم مشتق من أعلى invoice/range/issued number، والمحلي لا يعيد الأرقام المحجوزة؛ loopback و10 مندوبين سابقًا | لا استعادة مثبتة بعد restore/reinstall أو دورة فاتورة offline كاملة مع financial posting؛ لا queued downloads. Android upload/runtime غير مختبر بجهاز؛ LAN election وWindows queue runtime تبقيان جزئيتين |
| 09 | IN_PROGRESS | واجهة ويب عربية RTL ضمن API، تعرض الدخول/الإعداد والدليل والإدارة والتقارير وGPS والمخزون والرواتب والخزنة والورشة والصحة؛ أضيفت إدارة دورات الصيانة وجرد/حجر الملفات، وبروفة التقارير فيها إنشاء وتصدير PDF/PPTX. بروفة 2026-12-16 **31 screenshot PASS، 0 أخطاء وoverflow** | تغطية مرئية لعينة فقط؛ لا كل الأدوار/حالات الأعمال والطباعة؛ لا تزال الواجهة التجارية ومسارات الأعمال غير مكتملة؛ لا VERIFIED قبل T01/T19
| 10 | IN_PROGRESS | directory service/queries ينشئ ويفصل العميل والمنطقة/الموقع/الماكينة، ويغير code/site بversion/history؛ تاريخ الهوية وواجهة directory موجودان. تحقق read-only حالي من عميل/منطقة/موقع/ماكينة صناعية على `madar_v3_app`؛ الدليل `evidence/madar-v3-app-directory-verify-2026-12-16.json` | لا قراءة/استيراد أكواد V2 المعتمدة أو تحرير/إدارة تاريخ كاملة؛ التحقق الحقيقي تم بحقن actor على service لا بجلسة API |
| 11 | IN_PROGRESS | `cycle-service.mjs` ينشئ دورة CIB شهرية، ينشر ماكينات المنطقة للمندوب دون ازدواج، ويسجل زيارات/أسباب/إجراءات. list/references وREST create/publish وواجهة مؤمنة؛ UI rehearsal أنشأت الدورة ونشرت ماكينة مع audit ثم استخدمتها لإكمال Card12 | CIB في بروفة مؤقتة فقط؛ مواصلة Card13+ ومراجعة دورة فعلية بعد إعداد أول أدمن |
| 12 | IN_PROGRESS | PDF/PPTX عربي، snapshot، thumbnails محدودة، اختيار صور/أسباب/إجراءات وملاحظات داخلية صريحة للـPDF واستبعادها من PPTX. UI/API rehearsal اختار صورة قبل وإجراء وأنشأ snapshot ثم صدر PDF وPPTX مع التحقق من MIME وتوقيع الملف، والخصوصية؛ report API/service/document **7/7 PASS**؛ الدليل `evidence/web-ui-visual-review-2026-12-16-0773b2f8.json` | لا صور بنك/واقع أو تشغيل على `madar_v3_app`، ولا التحقق من كل أحجام/أعداد الصور؛ T04/T19 ما زالتا جزئية
| 13 | IN_PROGRESS | جلسات/نقاط يومية، فجوات ومسافة خطية تقديرية واقتراح طريق read-only؛ tests مركزة **9/9 PASS** وتشمل GPS playback وroute proposal وjitter/gaps | لا جلسة هاتف/AVD أو خريطة طريق أو Android background/location permission أو replay زمني؛ T05/T19 وCards10–12 جزئية
| 14 | IN_PROGRESS | إضافة PAY-01/02: اعتماد salary_history، تسجيل bonus/overtime/absence/cash deduction، إقفال/تسوية سطر، employee file، run/payslip/cost-center reports + PDF/XLSX، وواجهة payroll. `test/payroll/payroll-admin.test.mjs` PASS، مع transaction testing والتدقيق | يلزم UI rehearsal بعد تغييرات payroll؛ لا يوجد attendance event/daily review workflow، schedule reminders/settlement-after-paid adjustment؛ راجع القيد المحاسبي/مراكز الأقسام قبل VERIFIED |
| 15 | IN_PROGRESS | سابقًا: خزنة/دفتر وCIB. إضافة FIN report `GET /api/v3/finance/profitability` + UI وPGlite: P&L من journal posted، Treasury cashflow منفصل، receivables تخصيصات منفصلة، مراكز تكلفة مع payroll/overhead، direct order profit من تكاليف مواد وextra-cost المعتمدة وفواتير الربط. المركّز PASS | تقرير جزئي: إيراد CIB وطرق الفترة تحتاج تدقيق، والتكلفة المباشرة لا تشمل بعد جميع فئات المصاريف/التسليم/التكلفة الفعلية؛ اعتماد chart/mappings/overhead methodology ومراجعة محاسبية مفتوحة؛ full suite وvisual rehearsal مطلوبان |
| 16 | IN_PROGRESS | `offcut-service.mjs` يسجل بيع offcut متاح ذريًا مع سند قبض/خزنة/قيد استبعاد متوازن وaudit وحراسة period/mappings؛ `sold` يظهر في الواجهة؛ اختبار PGlite مركز 2/2 | تقييم المخزون/سياسة بيع الخردة والتسعير ومراجعة محاسبية أوسع لازمة؛ إثبات البيع لا يغلق Card16 |
| 17 | IN_PROGRESS | تسعير بإصدارات ثابتة؛ أضيف تقديم العرض وPDF عربي escaped للنسخة الحالية، وإلزام التقديم قبل التحويل لأمر/فاتورة؛ الواجهة تعرض تقديم/PDF منفصل عن PDF الفاتورة | لا دورة تجارية مرئية مختبرة من طرف لطرف ولا PDF renderer rehearsal/مراجعة صلاحيات شاملة/closeout |
| 18 | IN_PROGRESS | planner للمستطيلات والبواقي، تدوير 90°، margin/gap/kerf، SVG وDXF R12 review-only بالـmm؛ API مقيد يعيد التحقق من الخامات والبواقي. planner/API اختبارات تشمل geometry غير صالح | لا Corel round-trip/فتح مؤكد أو CDR؛ لا toolpath أو اعتماد/حجز خطة؛ sheet stock غير متحقق والبواقي قد تتغير بعد الاقتراح |
| 19 | IN_PROGRESS | دورة عرض/فاتورة/تحصيل وبيان PDF؛ في سجل 2026-12-15 أضيفت مرفقات وفواتير زائدة وتذكيرات داخلية وإلغاء/مردود/عكس وإصدارات غير مالية وفاتورة إضافية مرتبطة وتنزيل نسخ PDF؛ full suite205 + UI21. الدليل `evidence/sale-02-03-lifecycle-2026-12-15.json` | الائتمان يحتاج تسوية صريحة؛ الإلغاء الضريبي والمعالجة المحاسبية ومراجعة الإصدار المالي واستعادة العرض/التصميم مفتوحة؛ لا تعد البطاقة VERIFIED |
| 20 | IN_PROGRESS | `work-order-service.mjs`: أضيف تعيين عامل نشط قبل بدء timer ورفض مصروف بسبب/audit مع منع اعتماد المصروف المرفوض؛ واجهة التعيين والرفض؛ إسناد/قائمة بلا سعر وجلسات ومراحل وتسليم ما زالت قائمة | لا Windows offline workbench مرئي أو دورة عرض→أمر→تسليم كاملة؛ لا اختبار مرئي يثبت ربط التكلفة الفعلية بالربحية end-to-end |
| 21 | IN_PROGRESS | غلاف Electron مستقل + نافذة مساحة عمل V3 الكاملة (`madar-v3:open-workspace`) + safeStorage + diagnostics + مثبت NSIS محدّث `E7F037F2...`؛ `rehearse:windows:local` و`rehearse:windows:packaged` PASS | يلزم تجربة تثبيت/ترقية NSIS تفاعلية وLAN حي |
| 22 | IN_PROGRESS | تطبيق المندوب + SQLCipher + GPS/FSM + `V3AuthClient`/ربط ودخول + V3 transport + push/pull/work + resumable photo upload + role selection + Room additive migration؛ `build:android:local` **31/31 unit PASS**، AndroidTest compile + debug/unsigned release PASS | يلزم runtime على جهاز/AVD: SQLCipher/migration، FSM/GPS/camera، رفع HTTP والصورة وprocess-death؛ تحذيرات SDK XML/Gradle/libsqlcipher مسجلة |
| 23 | IN_PROGRESS | `AdminConsoleRenderer.java` online-only (الملخص، الصحة والطوارئ، الأجهزة، التعارضات، الاعتمادات، GPS اليوم) + `V3AuthClient`؛ Android build **31/31 unit PASS** وAndroidTest compile + debug/unsigned release PASS | يلزم runtime على جهاز فعلي/AVD؛ تحذيرات SDK/Gradle موثقة |
| 24 | IN_PROGRESS | `src/sync/emergency-coordinator.mjs` + `/api/v3/admin/emergency/{status,heartbeat,reconcile}` + لوحة داخل مركز الصحة؛ انضاف API authorization/heartbeat contract. أُصلح اعتماد هوية heartbeat ليكون `principal.deviceId` فقط؛ **10/10 PASS** | يلزم اختبار LAN حي بين جهازي Windows فعليين |
| 25 | IN_PROGRESS | Windows/Android diagnostics export plus V3 admin review slice: manually imports a redacted allowlisted JSON report; revalidates and re-redacts; idempotent persistence, status/app filters, keyset pages, resolution note redaction, admin-only diagnostics.read/manage, and audit_log history. Service/API tests pass; web rehearsal covers import → reviewing → resolved and history. Evidence evidence/diagnostics-admin-verification-2026-12-15.json and evidence/web-ui-visual-review-2026-12-15.json | Still missing device registration, updates/distribution, Android runtime, full Card21–24 dependencies; keep IN_PROGRESS |
| 26 | IN_PROGRESS | `scripts/rehearse-recovery-local.mjs` + `docs/RECOVERY-KIT.md`: بروفة dump/restore لمخطط V3 وprobe صناعي على PostgreSQL 18.7 loopback؛ أُعيد تشغيلها بعد `offcut_sales` ونجحت بـ**156 جدولًا / 1305 أعمدة / 1943 قيدًا / 353 فهرسًا** مع تنظيف مؤكد. الأمر `npm run rehearse:recovery:local` | لا Recovery Kit لملفات/مفاتيح/SQLite أو وجهة ثانية أو أجهزة؛ تبعيات 04/07/24/25 غير مكتملة، فلا تُحسب البطاقة VERIFIED |
| 27 | IN_PROGRESS | `src/system/health-center-service.mjs` + `/api/v3/admin/health-center` + واجهة عربية؛ health response يضم فشل/نشاط نسخ backup وrestore وآخر اختبار استعادة ناجح | لا inventory مفاتيح/ملفات مشفرة أو وجهات نسخ متعددة/مراقبة فعلية؛ يتطلب rehearsal استعادة متكاملة |
| 28 | BLOCKED | لا توجد بروفة ترحيل نهائية V3 على مصدر تاريخي؛ synthetic rehearsal لا يحقق المصالحة الحقيقية | يتطلب مصدرًا تاريخيًا مصرحًا بعد 04، وبلوغ بوابات 07، 24–27 |
| 29 | BLOCKED | `adb devices -l` لم يعرض أجهزة، ولا Windows peer ثانٍ حاضر | يتطلب أجهزة فعلية مصرحًا بها بعد 21–28 |
| 30 | BLOCKED | لا توجد مراجعة قبول شاملة موقعة | يتطلب 28–29 وسياسات الأعمال والمراجعة الميدانية |
| 31 | IN_PROGRESS | حزمة مراجعة جزئية بعد Card08: **433/433 ملفًا وبصمة**، ومصدر **232/232** مطابق؛ 0 mismatches/extras أو links مكسورة أو ملفات فارغة/محظورة. evidence/delivery-validation-2026-12-15.json | ليست RC: تبعيات الأعمال والأجهزة وبوابات §13 مفتوحة، والمصالحة التاريخية غير مثبتة |



## 2026-12-15 — شريحة متابعة تشخيص الأدمن وإعادة التحقق
- Full suite: 175/175 PASS، صفر فشل/تخطٍ؛ syntax: 159 module PASS؛ boundaries PASS (3 مسارات و3 وجهات محجوبة)؛ baseline: 152/152 بصمة مطابقة.
- واجهة الويب: 14 لقطة سطح مكتب/موبايل، 0 أخطاء browser/HTTP، ومقاسات viewport/client/scroll متطابقة. شريحة التشخيص تغطي استيرادًا يدويًا، تنقيحًا وإعادة تحقق، متابعة الحالة وملاحظات الحل وسجل audit.
- يظل Card25 IN_PROGRESS؛ لا device registration أو distribution/update أو Android runtime. Card04 بلا snapshot تاريخي ومصفوفة mapping معتمدة؛ لا RC ولا cutover.


## 2026-12-15 — Card04: هدفان تجريبيان ومراجعة الكتالوج
- بروفة migration أعادت بناء schema في هدفَي PGlite مستقلين. كل هدف: 3 سجلات صناعية imported أول مرة و3 reused عند الإعادة، بلا issue أو صف/خريطة مكررة.
- كل 165 جدولًا بلا قاعدة معتمدة من أصل 168 جدولًا في الكتالوج ظهر review-only في الهدفين، و165 issue ثابتة بعد replay بلا حفظ لقيم probe الحساسة. النتائج متطابقة بين الهدفين.
- focused migration tests 6/6 PASS؛ full suite 171/171 PASS؛ syntax156؛ boundaries PASS؛ baseline152/152. الدليل evidence/card04-isolated-migration-rehearsal-2026-12-15.json.
- Card04 تبقى IN_PROGRESS فقط لنطاق المصدر التاريخي/موافقات mapping: غيابهما معلن حسب DB-02. لا مصالحة حقيقية مثبتة، ولا اتصال بـV2/Ubuntu. يستمر العمل الصناعي المستقل إلى Card05.

## 2026-12-15 — Card05 قائمة مهام المندوب
- أضيفت خدمة قراءة/API لبطاقات الصيانة المفتوحة المسندة فقط إلى الموظف المرتبط بجلسة `rep-android`، بصفحات keyset وصلاحية `maintenance.work.read` وإسقاط صريح لا يتضمن بيانات الاتصال أو الملاحظات الخاصة أو تكليفات الزملاء.
- الدليل `evidence/card05-assigned-work-2026-12-15.json`. اختبارات الخدمة/API الجديدة 4/4، focused bundle 7/7، full suite 175/175، syntax159، boundaries PASS، baseline152/152.
- هذه شريحة قائمة مهام على الخادم؛ لا توصيل لعميل Android/Windows أو تخزين offline أو event snapshots عامة، ولا تكافؤ تاريخي مع V2. أكمل مستقلاً داخل Card05/08.
