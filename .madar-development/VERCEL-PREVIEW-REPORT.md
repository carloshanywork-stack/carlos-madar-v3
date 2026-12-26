# تقرير معاينة Vercel — MADAR V3 (`Preview Mode`)

التاريخ: 2026-12-24 · آخر تحديث: 2026-12-26
الفرع: `preview/madar-v3-integrated-ui`
المستودع: `https://github.com/carloshanywork-stack/carlos-madar-v3`
رابط الفرع على GitHub: `https://github.com/carloshanywork-stack/carlos-madar-v3/tree/preview/madar-v3-integrated-ui`

> **تنبيه عزل:** هذا الفرع مستقل تمامًا عن `main` ولم يتم دمجه في `main` أو نشره على Production (`--prod`). لم يُتصل بسيرفر Ubuntu أو SSH أو PM2 أو MADAR V2 أو قواعد بيانات الإنتاج أو Tailscale/Funnel.

## 1. ملخص الـCommits المرفوعة على GitHub
- `610cbd9` — `feat(v3): stages 02-10 services, owner policy V2, RBAC hardening, UI & tests`
- `0c814b5` — `feat(preview): add isolated browser-local Preview Mode for Vercel`
- `e2ecfa8` — `docs(v3): update project memory, test results, and plans 11-12` (SHA الكامل المطابق لـ`origin`: `e2ecfa824f0450aa3c88986be9b591dc2f21b3d9`)

## 2. حالة نشر Vercel Preview
- **حالة CLI/المصادقة على هذا الجهاز:** غير متوفرة (`VERCEL_BIN=False`، `APPDATA_AUTH=False`، `HOME_AUTH=False`، `VERCEL_TOKEN_ENV=False`).
- **ما تم تجهيزه فعليًا للنشر:**
  - `vercel.json` على فرع `preview/madar-v3-integrated-ui` فقط (بناء `node system/scripts/build-vercel-preview.mjs`، مجلد الخرج `system/.artifacts/vercel-preview`، **بلا أي rewrite أو proxy إلى `/api/v3/*`** حتى لا يتصل بالسيرفر الرئيسي حتى لو وُرِثت متغيرات بيئة).
  - حزمة ثابتة كاملة (25 ملفًا) جاهزة للبناء والنشر بنقرة واحدة، مع حزم الخطوط المحلية (`IBM Plex Sans Arabic` + `IBM Plex Mono`) والمحرك الحقيقي `owner-policy-v2.mjs` + `api-errors.mjs`.
- **الخطوة الواحدة المطلوبة لتوليد رابط Vercel Preview الحي:**
  1. إذا كان مشروع Vercel مرتبطًا بـGitHub: افتح لوحة Vercel لمشروع `carlos-madar-v3` وتحقق من الـPreview Deployment التلقائي للفرع `preview/madar-v3-integrated-ui`.
  2. أو شغّل محليًا من جذر المشروع:
     ```powershell
     npx vercel login
     npx vercel
     ```
     (أمر `vercel` بلا `--prod` ينشئ Preview Deployment معزولًا فقط ولا يمس Production).

## 3. ما يعمل فعليًا (بالمكونات والمحركات الحقيقية) داخل Preview Mode
- **نفس واجهة `system/apps/web/` بالكامل:** RTL عربي، خطوط `IBM Plex Sans Arabic` و`IBM Plex Mono` محليًا، الهوية البترولية `#003548`/`#0E4D64`، الوضع الفاتح والداكن، الشريط الجانبي اليميني المتجاوب.
- **نفس محركات الحسابات الحقيقية (`owner-policy-v2.mjs` + `api-errors.mjs`):**
  - حد اللوح **85% شاملًا** (`exact-85-inclusive`) والرص المستطيل بدون تدوير.
  - محرك التسعير V2 (`×3` افتراضي، مستهلكات `5%`، استثناء `×1`، فصل الشحن، ضريبة اختيارية، تحذير/اعتماد المالك تحت `25%`).
  - مقارنة خطط الصرف `compareCuttingPlansV2` (الأقل تكلفة كلية أولًا ثم الأقل هالكًا).
- **ربط حاسبة المالك بعرض السعر:** زر **«تطبيق في عرض سعر جديد»** يملأ نموذج العرض تلقائيًا مع تحذير `<25%`.
- **دورة تفاعلية محفوظة داخل `localStorage`:**
  - إضافة عميل سريع مع تطبيع الرقم المصري وفحص التفرد (`409 CLIENT_PHONE_EXISTS`).
  - إنشاء/تقديم/اعتماد عرض سعر وتحويله إلى أمر ورشة + فاتورة + عربون نقدي أو استثناء.
  - تحصيل دفعات وتحديث أرصدة الفواتير والخزنة ومؤشرات مركز القيادة فورًا.
  - إدارة أوامر الورشة (تعيين/استلام/إنهاء/تسليم بشرط صورة الجودة/إلغاء وتسوية قبل وبعد البدء).
  - حفظ/استعادة تخطيط مركز القيادة وقواعد القرارات مع كشف تعارض الأولوية (`409`).
- **مبدّل الأدوار + زر إعادة البيانات الأصلية:**
  - `مالك (Administrator)`: صلاحيات كاملة.
  - `مسؤول ورشة (Workshop Supervisor)`: `/workshop` فقط، حجب التكاليف الإضافية والأرباح والأسعار، و`403` على المسارات المالية/الإدارية.
  - `مندوب ميداني (Representative)`: منع دخول الويب برسالة عربية واضحة مطابقة للعقد الفعلي.

## 4. ما يعمل بالمحاكاة وحدود المعاينة
- لا يوجد خادم PostgreSQL حقيقي أو مصادقة JWT حقيقية أو تخزين ملفات مشفّر `windows-dpapi` أو ماسح Windows Defender AMSI أو توليد PDF/PPTX/DOCX ثنائي فعلي من الخادم (ترجع الملفات الثنائية كملف معاينة تجريبي بسيط).
- أي تعديلات تجريبية تُحفظ محليًا في متصفح الزائر فقط (`localStorage['madar-v3-preview-state-v1']`) وتعود فورًا للأصل عند الضغط على **«إعادة البيانات الأصلية»**.
- قراءة ملفات `.cdr` الأصلية وأجهزة Android الفعلية (كاميرا/GPS/مزامنة offline) خارج نطاق معاينة المتصفح.

## 5. نتائج التحقق المحلي المعزول لوضع المعاينة
- **بناء الحزمة + فحص Syntax:** 25 ملفًا ثابتًا + **9/9 وحدات ES PASS**.
- **Playwright E2E على الحزمة المبنية (`.madar-development/evidence/vercel-preview-local/verify-preview.mjs`):**
  - `bannerVisible: true`
  - الخطوط المحمّلة: `IBM Plex Sans Arabic` + `IBM Plex Mono` محليًا.
  - الحسابات الحقيقية: `gridCharge=100000` (`exact-85-inclusive`)، `sale=225000`، `margin=66.6667%`، `bestPlan=off`، `dupStatus=409`.
  - `calcAppliedToQuote: true`
  - RBAC لمسؤول الورشة: `priceStatus=403`، `ccStatus=403`، `gridChargeHidden=true`، `hasExtraCostsHeading=false`.
  - `repDeniedWeb: true`
  - `resetOk: true`
  - المقاسات بدون تجاوز أفقي (`horizontalOverflow: false`): **390×844**، **768×1024**، **1366×900**، **1920×1080**.
  - **0 أخطاء console / 0 أخطاء page / 0 طلبات شبكة خارجية**.
- **فحص الأسرار قبل الرفع:** `NO_SECRETS_DETECTED`.

## 6. طريقة التحديث مستقبلًا
1. اعمل على الفرع `preview/madar-v3-integrated-ui` (أو فرع مشتق منه).
2. بعد تعديل الواجهة أو `owner-policy-v2.mjs` شغّل `node system/scripts/build-vercel-preview.mjs` وتحقق عبر `verify-preview.mjs`.
3. ارفع التعديلات إلى `origin/preview/madar-v3-integrated-ui`؛ Vercel Preview يعيد البناء تلقائيًا إذا كان التكامل مربوطًا، أو شغّل `npx vercel`.

## 7. تحديث 2026-12-26 — تسعير متعدد الخامات وتوسيع بروفة المعاينة
- **الحزمة:** `node system/scripts/build-vercel-preview.mjs` ينتج الآن **26 ملفًا** وتشمل `assets/policy/workshop/sheet-quote-pricing.mjs` (المحرك المشترك `calculateSheetQuote`) إلى جانب `owner-policy-v2.mjs`.
- **دعم المعاينة:** لوحة «تسعير متعدد الخامات» وزر «تفاصيل حساب الخامات»، دورة الصيانة CIB، أرقام فواتير/أوامر ورشة متسلسلة، منع الحفظ عند عدم تطابق حساب العرض، وتحديث بيانات الألواح والأسعار المرجعية/الفعلية.
- **التحقق المعزول:**
  - `PREVIEW_BROWSER_CHANNEL=msedge node scripts/verify-preview-workflows.mjs` (من `system/`) → **PASS**: العربون، مصدر الفاتورة، ترقيم أوامر الورشة، التوزيع اليدوي، دورة الصيانة، وعرض متعدد الخامات؛ كل الطلبات تُخدم من ملفات محلية و`/api/` محجوب بالكامل، **0 أخطاء**.
  - بروفة `verify-preview.mjs` الأقدم (نسخة msedge محلية بتاريخ 2026-12-26) → **PASS**: الحسابات `100000`/`225000`/`66.6667`/`off`/`409`، تطبيق الحاسبة على عرض جديد، RBAC لمسؤول الورشة (`403` وإخفاء التكاليف والأسعار)، رفض المندوب، إعادة البيانات، و4 مقاسات بلا تجاوز أفقي؛ **0 أخطاء متصفح و0 طلبات خارجية**.
- **الحالة:** التحديث محفوظ في commit محلي على `preview/madar-v3-integrated-ui`؛ لم يُدفع إلى `origin` ولم يُنشر على Vercel/الإنتاج في هذه الجولة. مصادقة Vercel CLI ما زالت غير متاحة محليًا، والفرع لم يُدمج في `main`.
