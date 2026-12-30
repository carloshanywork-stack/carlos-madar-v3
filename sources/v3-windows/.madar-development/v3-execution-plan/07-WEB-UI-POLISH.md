# النقطة (7): استكمال واجهة الويب (`Calm ERP` — `apps/web`)

> **الأولوية:** P1 | **الحالة:** ✅ معتمد (المسار الأساسي تم في `cac5dfe` وجاري استكمال الشاشات الداخلية)

## الوضع الحالي (تم التحقق منه في `cac5dfe` وVercel)
- الشريط الجانبي المقسّم (`قائمة أساسية` + `التشغيل والإدارة` القابلة للطي بأربع مجموعات) مطبّق بالفعل.
- الخطوط المحلية الـ 10 (`IBM Plex Sans Arabic` 400/500/600/700 + `IBM Plex Mono` 400/600) محمّلة من `/assets/fonts/*.woff2` بـ `nosniff` وبدون كسر CSP.
- ألوان الوضعين الفاتح والداكن ومتغيرات الحالة (`--warn`, `--danger`, `--success`, `--brand-ink`) مضافة ومرفوعة على `main` ومشروعي Vercel.

## أسئلة منطقية مطروحة وإجاباتها المعتمدة (Recommended)

### س1: هل نستمر على Vanilla JS/CSS أم ننقل إلى React + Vite + Tailwind؟
- **ج:** **الاستمرار على Vanilla JS/CSS (`apps/web`)** في هذه المرحلة. السبب: صفر خطوات build إضافية، توافق كامل مع CSP الصارم وخادم `server.mjs` والاختبارات القائمة، وعدم تعطيل التشغيل الفعلي. (يمكن تقييم React فقط في مشروع مستقبلي منفصل إذا تضاعفت تعقيدات المحررات التفاعلية).

### س2: ما الشاشات الداخلية المطلوب صقلها لتطابق جودة `madar-v3.zip`؟
- **ج:**
  1. **لوحة القيادة (`overview`):** تحويلها إلى **طابور قرارات (Decision Queue)** + بطاقات KPI بأرقام `font-num` (`tabular-nums`): عروض بانتظار الاعتماد، أوامر تسليم اليوم، فواتير متأخرة.
  2. **عروض الأسعار (`quotes`):** محرر واضح يفصل الخامات (بقواعد `sheet-5-percent` / `exact`)، التغليف (`estimate` XOR `manual`)، التحذيرات (`belowPricingCost` / `belowActualCost`)، وفرق السعر المرجعي، وعرض الـ `14%` VAT والـ `1%/3%` WHT تقديرياً منفصلاً.
  3. **أوامر الشغل (`work-orders` / `technician`):** بطاقات مراحل واضحة (`design → cut → assembly → finishing → packaging`) مع مؤقت عمل، وبدون أي حقول مالية لدور `operations`.
  4. **الجداول والنماذج (`catalog`, `invoices`, `customers`, `settings`, `ops`):** حواف `4px` للأزرار/المدخلات و`6px` للكروت، ارتفاع حقول موحد `32–34px`، وحالات `Loading / Error / Empty` موحدة (`renderStateCard`) وعزل أخطاء الشاشات (`renderActiveSectionSafely`).

### س3: هل نضيف زر «معاينة دور» (Role Toggle) كما في `madar-v3.zip`؟
- **ج:** **لا.** عرض الدور الفعلي من الجلسة فقط (كما تم في `cac5dfe`) حتى لا يحدث خلط بين المعاينة الشكلية والصلاحيات الحقيقية في الـ API.

### س4: ما هي الإصلاحات التقنية الصغيرة الواجب إغلاقها؟
- **ج:**
  1. تحديث `system/scripts/build-vercel-preview.mjs` ليضيف `'assets/v2-screens.mjs'` لقائمة الملفات المنسوخة.
  2. إضافة `/favicon.ico` (أو SVG favicon محلي مسجل في `WEB_ASSETS`) لإنهاء خطأ `404` في المتصفح.
  3. التذكير الدائم: أي `import` نسبي جديد في `app.mjs` **يجب** تسجيله في `WEB_ASSETS` داخل `server.mjs`.
  4. عدم استخدام inline `style=""` أو inline `<script>` (الحفاظ على CSP `script-src 'self'; style-src 'self'`).

## معايير القبول
- صفر أخطاء Console وصفر استجابات `4xx/5xx` (بما فيها `favicon.ico` والخطوط) أثناء فحص Playwright/Chrome للوضعين الفاتح والداكن وعلى مقاسَي سطح المكتب والموبايل.
- `web-assets.test.mjs` و`build-vercel-preview.mjs` ينجحان تماماً مع وجود `v2-screens.mjs`.