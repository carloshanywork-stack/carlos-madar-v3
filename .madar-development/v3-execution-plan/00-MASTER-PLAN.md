# MADAR V3 — الخطة الرئيسية للتنظيم والتنفيذ (Master Execution Plan)

> **الحالة:** ✅ مدقّقة بالكامل على الكود الفعلي في `system/` (Commit `cac5dfe` وما قبله) وجاهزة للتسليم لأي Agent تنفيذي.
> **ملاحظة:** كل الأسئلة المنطقية وحالات الحافة (Edge Cases) والفجوات المكتشفة في الكود الفعلي تم طرحها والإجابة عليها داخل كل ملف وفق **المسار الموصى به (Recommended)** ووفق القيود المقفولة في المشروع.

---

## 1. جدول الملفات الـ 9 ومحتواها

| # | المحور | الملف | الأولوية | الحالة |
|---|--------|-------|----------|--------|
| 0 | الخطة الرئيسية والثوابت العامة | [00-MASTER-PLAN.md](./00-MASTER-PLAN.md) | — | ✅ معتمد |
| 1 | البنية والتشغيل والوصول والأمان | [01-FOUNDATION-AND-ACCESS.md](./01-FOUNDATION-AND-ACCESS.md) | P0 — أولاً | ✅ معتمد |
| 2 | الخامات والتسعير والكتالوج والبواقي | [02-CATALOG-AND-PRICING.md](./02-CATALOG-AND-PRICING.md) | P0 — ثانياً | ✅ معتمد |
| 3 | الدورة التجارية والورشة والأدوار | [03-QUOTES-AND-WORKSHOP.md](./03-QUOTES-AND-WORKSHOP.md) | P1 — ثالثاً | ✅ معتمد |
| 4 | الفواتير والخزنة والمشتريات والمحاسبة | [04-FINANCE-AND-GL.md](./04-FINANCE-AND-GL.md) | P1 — رابعاً | ✅ معتمد |
| 5 | الصيانة الميدانية والصور والتقارير | [05-MAINTENANCE-AND-REPORTS.md](./05-MAINTENANCE-AND-REPORTS.md) | P1 — خامساً | ✅ معتمد |
| 6 | شؤون الموظفين والحضور والرواتب | [06-HR-AND-PAYROLL.md](./06-HR-AND-PAYROLL.md) | P2 — سادساً | ✅ معتمد |
| 7 | استكمال واجهة الويب (`Calm ERP`) | [07-WEB-UI-POLISH.md](./07-WEB-UI-POLISH.md) | P1 — سابعاً | ✅ معتمد |
| 8 | تطبيق الويندوز (`apps/windows`) | [08-WINDOWS-APP.md](./08-WINDOWS-APP.md) | P2 — ثامناً | ✅ معتمد |
| 9 | تطبيق المندوب (`apps/android`) وGPS | [09-ANDROID-REP-AND-GPS.md](./09-ANDROID-REP-AND-GPS.md) | P3 — أخيراً (مؤجل) | ✅ معتمد (مؤجل) |

---

## 2. ثوابت غير قابلة للتفاوض (Hard Invariants — ممنوع كسرها)

1. **لا تغيير صامت في محرك التسعير أو الرواتب أو المخطط:**
   - `system/src/workshop/pricing-calculator.mjs` (`madar-v3-pricing-1`) هو مصدر الحقيقة الوحيد للتسعير (ممنوع إدخال تكلفة ساعة ماكينة أو كهرباء أو نسخ معادلات `madar-v3.zip` فوقه).
   - `system/docs/PAYROLL-RULES.md` هو المرجع الوحيد لمعادلات الرواتب بالقروش الصحيحة (`BigInt`/Integer piasters).
   - المخطط القياسي النظيف هو `madar_v3_app` (**156 جدولاً**، إصدار `v2`)؛ أي تعديل مستقبلي يكون **Additive Migration** فقط دون حذف IDs أو تاريخ.
2. **الأدوار الحقيقية في الكود:**
   - الأدوار التشغيلية المستهدفة 3: `admin` (صلاحيات كاملة)، `operations` (موظف الورشة — بصلاحية `workshop.production` و`employeeId` إلزامي و**بدون أي أسعار**)، و`rep` (تطبيق المندوب فقط).
   - *تنبيه هام:* الكود الحالي يسمي دور موظف الورشة **`operations`** وليس `workshop` (`system/src/workshop/work-order-service.mjs`).
3. **الأمان وCSP:**
   - واجهة الويب والويندوز تحت CSP صارم (`script-src 'self'; style-src 'self'`; ممنوع inline scripts أو CDNs خارجية).
   - كل ملف ES module نسبي يُستورد في `system/apps/web/assets/app.mjs` يجب تسجيله في `WEB_ASSETS` داخل `system/apps/api/server.mjs`.
   - كل ملفات العملاء/الصور الأصلية تبقى مشفرة (`v3_local_encrypted` + `windows-dpapi`) وبلا تعديل في البايتات الأصلية.
4. **الحسابات والمالية:**
   - فصل تام بين: `P&L` (من `journal_entries` المرحلة فقط) vs `Treasury` (حركة نقد فعلية) vs `Receivables` (أرصدة فواتير مفتوحة). لا تُخترع نسب `overhead`.
5. **البيئة والرفع:**
   - المجلد `.madar-development/` هو مرجع التخطيط؛ `system/` هو الكود النشط؛ `api/v3.mjs` و`vercel.json` هما بروكسي Vercel؛ `main` مربوط بـ auto-deploy على مشروعي Vercel (`carlos-madar-v3` و`madar-v3`).
   - لا يُستخدم `madar_v3_local` القديم (schema v1 غير مطابق)، ولا تُعاد قاعدة `madar_v3_demo` المحذوفة.

---

## 3. أخطاء وفجوات حرجة اكتُشفت أثناء التدقيق (يجب إصلاحها بالترتيب)

1. **[حرج — أمان/توفر] Rate Limit خلف Tailscale Funnel:** `LOGIN_SOURCE_LIMIT = 20` في `server.mjs` يعتمد `socket.remoteAddress`. خلف `Tailscale Funnel → 127.0.0.1:4174` سيظهر كل المستخدمين كـ `127.0.0.1` فيُغلق النظام للجميع عند 20 محاولة فاشلة. *(التفاصيل في ملف 01)*.
2. **[حرج — أمان] الكود الثابت `8563`:** `integrations.mjs` يضع `'8563'` كـ fallback صريح حتى خارج بيئة الاختبار؛ يجب جعله Fail-Closed في الإنتاج (`MADAR_DEVICE_APPROVAL_CODE` إلزامي). *(ملف 01)*.
3. **[مهم — صلاحيات] `WORKER_APPS = new Set(['windows'])`:** `work-order-service.mjs` يقيد موظف الورشة (`operations`) على تطبيق الويندوز فقط؛ يجب الحسم الواضح وتحديث الاختبارات إن أُتيح له الويب. *(ملف 03)*.
4. **[مهم — تعارض معادلات] فرق `pricing-calculator.mjs` عن `madar-v3.zip`:** في `system/` تكلفة الخامة الفعلية تعتمد `physicalPercent` دائماً، بينما في `madar-v3.zip` تعتمد `billedPercent` عند عدم وجود باقٍ. الاعتماد على `system/` حصراً. *(ملف 02)*.
5. **[متوسط — بناء المعاينة] `build-vercel-preview.mjs`:** ينقصه نسخ `assets/v2-screens.mjs`. *(ملف 07)*.
6. **[منخفض — نظافة] `/favicon.ico` يرجع 404** في `apps/web`، و`MADAR_SYNC_SECRET` في `api/v3.mjs` لا يستخدم `timingSafeEqual`. *(ملفا 01 و07)*.

---

## 4. ترتيب التنفيذ وأوامر التحقق الإلزامية

بعد كل شريحة عمل، يجب على الـ Agent المنفّذ تشغيل:
```powershell
cd C:\Users\Carlos.wok\Desktop\carlos-madar-v3\system
npm run check:syntax
npm run verify:boundaries
npm run check:db-schema
npm test
```
وعند لمس واجهة الويب أو المعاينة: فحص بصري عبر Playwright/Chrome على `apps/web` بدون أخطاء Console أو HTTP 4xx/5xx (بما فيها الخطوط والـ favicon).

## 5. مراجع المشروع المساندة
- `.madar-development/ERP-SIGNAGE-RESEARCH-COMPILATION.md` (الدراسة المجمّعة: Signage + AureusERP + ERPNext + ETA 2026)
- `.madar-development/ACCOUNTING-AND-WORKSHOP-POLICY-DECISIONS.md`
- `.madar-development/PRODUCTION-CUTOVER-RUNBOOK.md`
- `.madar-development/DECISIONS.md` و `.madar-development/KNOWN-ISSUES.md` و `.madar-development/CURRENT-ROADMAP.md`
- `system/docs/` (`PAYROLL-RULES.md`, `MAINTENANCE-REPORTS.md`, `MAINTENANCE-WORKFLOW.md`, `WINDOWS-CLIENT.md`, `RECOVERY-KIT.md`)
- المرجع البصري الجديد (تصميم فقط، ليس كود الإنتاج): `c:\Users\Carlos.wok\Downloads\madar-v3.zip`