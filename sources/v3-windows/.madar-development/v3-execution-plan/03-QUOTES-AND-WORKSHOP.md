# النقطة (3): الدورة التجارية والورشة والأدوار (Quotes → Work Orders)

> **الأولوية:** P1 | **الحالة:** ✅ معتمد (كل الأسئلة محلولة)

## أسئلة منطقية مطروحة وإجاباتها المعتمدة (Recommended)

### س1: ما دورة حياة الطلب الكاملة ومن يملك كل انتقال؟
- **ج:**
  1. `عرض سعر` (`draft` ← `submitted` ← `approved` / `rejected`) — **الأدمن فقط**. (يتحقق `quotation-approval-service.mjs` من التوقيع/الاعتماد وتجميد snapshot للأسعار).
  2. تحويل العرض المعتمد إلى **`أمر شغل` (`workshop_order`)** مع تحديد الموظف المسؤول (`responsible_employee_id`) والـ `stageNames`.
  3. تنفيذ مراحل الورشة (البدء، الإيقاف المؤقت، الاستئناف، الإتمام) — **موظف الورشة (`operations`)** أو الأدمن.
  4. `مراجعة وتسليم` (`ready` ← `delivered`) — **الأدمن فقط** مع إمكانية إصدار الفاتورة التلقائية (`issueAutoNumberedSalesInvoice`) من نفس الخطوة.

### س2: ما هو مسمى دور موظف الورشة وتطبيق الدخول المسموح له؟
- **الاكتشاف الحرج في الكود (`system/src/workshop/work-order-service.mjs`):**
  - الدور الفعلي هو **`operations`** (وليس `workshop`)، ويشترط: صلاحية `workshop.production` + `employeeId` مرتبط بموظف `active`.
  - **`WORKER_APPS = new Set(['windows'])`:** حالياً يُسمح لموظف الورشة بتنفيذ الإنتاج من **`windows` فقط** (ليس من `web`!).
- **القرار المعتمد (Recommended):**
  - الإبقاء على اسم الدور **`operations`** وعدم تغيير الـ enum في DB.
  - إضافة دعم اختياري مدروس ومختبر لـ **`web`** في شاشة `technician` **فقط** إذا احتاج الفني فتحها من تابلت/متصفح الورشة؛ وإلا إبقاء `windows` حصراً لضمان أمان الأجهزة المعتمدة (الأفضل مبدئياً: **إبقاء القيد كما هو `windows` للتنفيذ الحي، وإتاحة `web` للقراءة فقط إن لزم — ثم توسيعه بقرار صريح واختبار صلاحيات**).

### س3: ما هي مراحل الورشة المعتمدة (`STAGES`)؟
- **ج (حسب `work-order-service.mjs` line 7):**
  - المراحل الـ 5 الأساسية المقفولة: `design` (تصميم) ← `cut` (قص CNC/ليزر) ← `assembly` (تجميع/لحام/تكسيح/كهرباء LED) ← `finishing` (تشطيب/دهان داخلي أو مقاول باطن) ← `packaging` (فحص جودة وتغليف).
  - *ملاحظة:* أعمال `تكسيح / لحام / دهان إلكتروستاتيك / تركيب` تُسجَّل كـ sub-tasks أو ملاحظات مرحلة حتى لا نكسر قيد `STAGES` الحالي في قاعدة البيانات؛ وإن احتيجت مراحل إضافية تُضاف بـ Additive Migration فقط مع تحديث الاختبارات.

### س4: كيف نضمن الحجب المالي الكامل (Zero-Price Guarantee) عن موظف الورشة؟
- **ج:** الحجب يتم في **الـ API والسيرفر** (وليس بإخفاء CSS فقط!):
  - `listWorkerOrders` يعيد فقط: `id`, `display_number`, `status`, `version`, `stage_names`, `items[].description/quantity/components` (كود الخامة/الاسم/الأبعاد فقط)، و`work_seconds`.
  - أي مسار مالي (`/api/v3/finance/*`, `/quotations/*`, `/invoices/*`, `/payroll/*`) يعيد `403` لدور `operations`، مع اختبار آلي يثبت عدم وجود حقول `price`/`cost`/`piasters`/`total` في استجابة `operations`.

### س5: كيف تُدار جلسات العمل (`Work Sessions`) والمصروفات الإضافية (`Extra Costs`)؟
- **ج:**
  - `work_sessions` تتبع حالات (`running / paused / ended`) وتجمع `work_seconds` لكل أمر؛ لا يُسمح بجلسة مزدوجة لنفس الأمر.
  - أي مصروف طارئ أثناء التنفيذ (`extra-cost`) يسجله الفني/الأدمن كـ **طلب غير مؤثر محاسبياً** حتى يعتمده **الأدمن** بتاريخ `invoiceDate` صالح بتوقيت القاهرة (`Africa/Cairo`).

### س6: كيف نمنع تضارب التعديلات (Concurrency / Stale Edits)؟
- **ج:** كل تعديل على أمر الورشة يتحقق من `version` (Optimistic Locking) و`operationId` (Idempotency) ويسجل أثراً في `audit_log` مع `actor_id`, `device_id`, `operation_id`, `after_data`.

## معايير القبول
- اختبار يؤكد إرجاع `403` لدور `operations` على كل المسارات المالية، وغياب أي حقول أسعار من `listWorkerOrders`.
- تغطية كاملة لدورة: `Quote Approved → Work Order → Stage Start/Complete + Timer → Extra Cost Approval → Delivery → Invoice`.