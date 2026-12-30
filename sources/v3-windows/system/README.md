# MADAR V3 (isolated)

مساحة تطوير مستقلة لمراجعة نسخة V3 ببيانات اختبار مصطنعة. لا تعتمد على madar-v2 أو system أو إعدادات الجذر.

## تشغيل آمن حاليًا

المشروع يستخدم Node.js 22 أو أحدث. اختبارات المخطط السريعة تستخدم PGlite داخل الذاكرة. يوجد فحص تكامل منفصل لـPostgreSQL حقيقي على نسخة محلية معزولة؛ لا يقرأ إعدادات اتصال من البيئة ويقبل فقط `127.0.0.1:55432`. شغّل PostgreSQL المحلي الموجود تحت `.tools/` بعد تهيئة cluster داخل `.local-data/postgres-integration`، ثم نفّذ `npm run test:postgres:local`؛ الفحص ينشئ قاعدة مؤقتة باسم عشوائي ويزيلها بعد الاختبار. كل البيانات مصطنعة. ثبّت اعتماديات V3 من هذا المجلد عبر `npm ci` قبل الاختبار:

- من هذا المجلد: `npm test`
- تشغيل موحد لـPostgreSQL المحلي وAPI: `npm run start:local`
- تكامل PostgreSQL المحلي: `npm run test:postgres:local`
- بروفة واجهة الويب في Chromium على قاعدة PostgreSQL صناعية مؤقتة، مع لقطات Desktop/Mobile: `npm run rehearse:web-ui:local`
- بروفة إعادة بناء هدف الترحيل المصطنع مرتين: `npm run rehearse:migration`
- بروفة dump/restore لمخطط وبيانات PostgreSQL اصطناعية محليًا مع استعادة مخزن الملفات المشفرة: `npm run rehearse:recovery:local`؛ التفاصيل والحدود في [RECOVERY-KIT.md](docs/RECOVERY-KIT.md)
- فحص حدود الكتابة والاتصال: `npm run verify:boundaries`
- فحص صياغة JavaScript: `npm run check:syntax`
- توليد إسقاط أنواع PostgreSQL/SQLite/Room: `npm run generate:schema-projections`
- توليد كتالوج مراجعة المصدر من `SOURCE-FIELD-MAPPING.md`: `npm run generate:migration-review-catalog`

للتشغيل المحلي المتصل بقاعدة V3 المعزولة: `npm run db:bootstrap:local` ينشئ أو يعيد استخدام `madar_v3_local` على `127.0.0.1:55432` فقط ولا يحذفها. لو القاعدة تحتوي جداول غير مدارة أو بصمة schema مختلفة، يقف ويطلب migration صريحة. بعدها `npm run api:local:db` يشغل الواجهة والـAPI مع adapter محلي ثابت؛ أول زيارة تتيح إعداد أول أدمن مرة واحدة من المتصفح. الأمر `npm run api:local` يظل دون اتصال DB.

تشغيل API المحلية اختيار يدوي صريح فقط: `npm run api:local` يستمع إلى `127.0.0.1:4174` ولا يفتح قاعدة بيانات تلقائيًا؛ `npm run api:local:db` يركّب adapter على قاعدة V3 المحلية بعد bootstrap مستقل. من دون adapter ترجع خدمات الدخول والمزامنة 503. `apps/api/integrations.mjs` يركب الجلسات والأوامر وإيصال العملية ونتائج السحب وسجل النشاط وقراءة دليل الصيانة وإدارة الملفات عند تمرير adapter صريح. مسار `GET /api/v3/sync/operations/{operationId}` يعيد إيصالًا منقحًا لصاحب العملية والجهاز نفسيهما. `GET /api/v3/sync/pull` يسحب حالات نتائج العمليات بصفحات وcursor، لصاحب الجلسة ودون payload؛ لا ينقل snapshots للكيانات أو أحداث مستخدم آخر. يحتاج `sync.pull`؛ التفاصيل في [SYNC-PULL.md](docs/SYNC-PULL.md). مسار `GET /api/v3/admin/audit` يحتاج `audit.read` من جلسة أدمن ويقدم صفحات محدودة، مع إخفاء حقول الأسرار واختصار القيم الكبيرة. مسار `GET /api/v3/maintenance/directory` يعرض صفحات عملاء أو مناطق أو مواقع أو ماكينات بفلترة وصلاحية `directory.manage`، وبحقول محددة للعرض. API الملفات يدعم رفعًا مشفرًا قابلًا للاستكمال، وروابط زيارة/كارت بنطاق صلاحية، وتنزيلًا مشروطًا بنتيجة فحص مقبولة. الملفات الجديدة تظل pending لعدم وجود ماسح ضارّات معتمد؛ تفاصيل النقل والاسترجاع في [LOCAL-FILE-STORE.md](docs/LOCAL-FILE-STORE.md). اختبارات PGlite تغطي رفع/استكمال/ربط الملفات ونطاقات أرقام الفواتير؛ واختبارات PostgreSQL المحلي تغطي auth/device/sync، الاستيراد الصناعي، الرواتب والدفعات، الخزنة والتحويل وCIB allocation ودورة الصيانة والزيارة وإعادة الفتح. تفاصيل شريحة الصيانة وحدودها في [MAINTENANCE-WORKFLOW.md](docs/MAINTENANCE-WORKFLOW.md).

يعرض API أيضًا هيكل الويب العربي من `/` عند تشغيله محليًا. جلسة الويب تبقى في ذاكرة الصفحة، و`GET /api/v3/auth/me` يعيد إسقاطًا محدودًا لصاحب الجلسة. الواجهة تشمل تسجيل الدخول وقوائم الدليل وإدارة الأدمن ومراجعة التعارضات والاعتمادات والنشاط وتاريخ هوية الماكينة. تشغيل API بلا adapter يعرض الواجهة لكن يجعل الدخول والعمليات ترجع 503. بروفة `npm run rehearse:web-ui:local` تفحص آليًا 11 حالة فقط على شاشة سطح مكتب 1440×960 وشاشة محمولة 390×844، مع تحقق RTL وعدم التمرير الأفقي وأخطاء المتصفح؛ لا تغطي كل أقسام الأعمال أو الأدوار أو حالات التحميل/الخطأ، ولا تعد اختبار جهاز حقيقي.

أضيفت واجهة أدمن لمعاينة الصور المقبولة واختيارها، ومراجعة قرار الملاحظة الداخلية، واختيار الأسباب والإجراءات، مع تنزيل PDF عربي وPowerPoint RTL من snapshot محفوظ وإعادة تحقق من الصور. ثبّت Chromium المحلي مرة واحدة عبر `npm run install:report-browser` بعد `npm ci`. أمر `npm run migrate:local-schema:v2` يقبل بصمة v1 واحدة محددة فقط؛ أي مخطط أقدم أو مختلف يظل متوقفًا للمراجعة. قاعدة `madar_v3_local` الحالية أقدم من تلك البصمة، لذلك لا تشغّل عليها الـruntime. راجع [MIGRATION-PLAN.md](db/design/MIGRATION-PLAN.md) و[MAINTENANCE-REPORTS.md](docs/MAINTENANCE-REPORTS.md). لعينة تقرير صناعية قابلة لإعادة التوليد استخدم `npm run generate:synthetic-report-evidence`؛ المخرجات تذهب إلى `.madar-development/evidence/` ولا تستخدم DB أو شبكة. واجهة playback تعرض نقاط GPS والفجوات وتقترح ترتيب الكروت. التفاصيل في [GPS-TRACKING.md](docs/GPS-TRACKING.md). ملف التقرير يتولد عند الطلب ولا يحفظ في مخزن دائم؛ بيانات GPS الصناعية لا تمثل اختبارًا لتطبيق Android أو رحلة حقيقية.

التطبيق الآن ويب موحّد فقط (بدون عملاء Windows/Android)؛ تبقى خدمات الخادم والتخزين المشفر المحلي كما هي. المنافذ المحجوزة لاختبار V3 هي 4173 للويب، 4174 للـAPI و55432 لقاعدة الاختبار. لا يُقبل عنوان خارجي أو اعتماد إنتاجي بالمتغيرات البيئية.

لا push أو preview أو تشغيل خدمة إنتاج ضمن هذا الهدف. استخدم بيانات مصطنعة فقط.
