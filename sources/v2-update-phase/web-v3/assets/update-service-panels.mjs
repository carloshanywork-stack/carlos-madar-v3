const field=(key,label,type='text',optional=false)=>({key,label,type,optional});
const id=field('id','رقم السجل','integer');
const json=(key,label,optional=true)=>field(key,label,'json',optional);
const money=(key,label)=>field(key,label+' بالقروش','integer');
const password=(key,label)=>field(key,label,'password');
const action=(label,path,fields=[],method='POST',selected=false)=>({label,path,fields,method,selected});
const tab=(label,path,actions=[])=>({label,path,actions});

// Paths and field names follow the V2 business routes mounted by the update service.
export const groups={
  overview:[tab('مركز القيادة','/api/v3/update/overview')],
  clients:[tab('العملاء','/api/clients',[
    action('إضافة عميل','/api/clients',[field('name','اسم العميل'),field('phone','الهاتف','text',true),field('address','العنوان','text',true)]),
    action('تعديل العميل','/api/clients/:id',[field('name','اسم العميل'),field('phone','الهاتف','text',true),field('address','العنوان','text',true)],'PUT',true),
    action('رفع شعار العميل','/api/clients/:id/logo',[field('logo','الصورة','image')],'POST',true)
  ])],
  machines:[tab('الماكينات','/api/maintenance/machines'),tab('مراجعة الأهلية','/api/v3/admin/maintenance/directory/review')],
  areas:[tab('المناطق','/api/maintenance/areas')],
  sites:[tab('مراجعة المواقع','/api/v3/admin/maintenance/directory/review')],
  'maintenance-catalog':[tab('الأسباب','/api/maintenance/reasons',[
    action('إضافة سبب','/api/maintenance/reasons',[field('name','الاسم'),field('category','الفئة'),field('actionMeaning','معنى الإجراء')])
  ])],
  supervisor:[tab('المراجعات','/api/supervisor/qa/queue',[
    action('طلب إعادة تصوير','/api/supervisor/visits/:id/review',[field('note','سبب الإعادة')],'RESHOOT',true),
    action('اعتماد الزيارة','/api/supervisor/visits/:id/review',[],'APPROVE',true)
  ]),tab('الرادار','/api/supervisor/radar')],
  'photo-review':[tab('مراجعة الصور','/api/supervisor/qa/queue',[
    action('اعتماد صورة','/api/supervisor/visits/:id/photos/:photoId/review',[field('photoId','رقم الصورة','integer')],'PHOTO_APPROVE',true),
    action('طلب إعادة تصوير','/api/supervisor/visits/:id/photos/:photoId/review',[field('photoId','رقم الصورة','integer'),field('note','سبب الإعادة')],'PHOTO_RESOOT',true)
  ])],
  quotations:[tab('عروض الأسعار','/api/workshop/quotations',[
    action('إنشاء عرض متعدد المنتجات','/api/workshop/quotations',[field('clientId','رقم العميل','integer'),
      field('title','عنوان العرض'),json('unified','المنتجات والخامات وإعدادات التسعير JSON',false)]),
    action('إنشاء عرض','/api/workshop/quotations',[field('clientId','رقم العميل','integer'),field('title','عنوان العرض'),
      field('productType','نوع المنتج'),field('pricingMode','طريقة التسعير'),field('targetMargin','الهامش','number'),
      field('salesTaxRateBps','نسبة الضريبة بالنقاط','integer'),field('manualNetSalePriceCents','السعر اليدوي بالقروش','integer',true),
      json('specifications','المواصفات JSON'),json('calculator','بيانات الحاسبة JSON')]),
    action('اعتماد العرض','/api/workshop/quotations/:id/approve',[field('overrideReason','سبب اعتماد الهامش','text',true),json('technicianIds','أرقام الفنيين JSON'),field('machineType','نوع الماكينة','text',true),field('targetDeliveryDate','موعد التسليم','text',true)],'POST',true),
    action('رفض العرض','/api/workshop/quotations/:id/reject',[field('reason','سبب الرفض')],'POST',true)
  ]),tab('الوصفات','/api/workshop/recipes',[
    action('إضافة وصفة','/api/workshop/recipes',[field('label','اسم الوصفة'),json('payload','تفاصيل الوصفة JSON',false)])
  ])],
  workshop:[tab('أوامر التشغيل','/api/workshop/orders',[
    action('إعداد الإنتاج','/api/workshop/orders/:id/production-preparation',[json('input','بيانات الإعداد JSON',false)],'PUT_BODY',true),
    action('بدء الإنتاج','/api/workshop/orders/:id/start-production',[],'POST',true),
    action('إرفاق تصميم PDF','/api/workshop/orders/:id/designs',[field('file','ملف PDF','pdf')],'POST',true),
    action('إرفاق صورة الجودة','/api/workshop/orders/:id/quality-photos',[field('file','صورة الجودة','image')],'POST',true),
    action('اعتماد الجودة','/api/workshop/orders/:id/qa-review',[field('decision','القرار approved أو rework_required'),json('photoIds','أرقام صور الجودة JSON')],'POST',true),
    action('تأكيد الجاهزية','/api/workshop/orders/:id/ready',[],'POST',true)
  ]),tab('جاهزة للتسليم','/api/workshop/orders?status=ready',[
    action('التسليم','/api/workshop/orders/:id/deliver',[],'POST',true),
  ]),tab('المؤرشفة','/api/workshop/orders?status=delivered_archived')],
  invoices:[tab('فواتير المبيعات','/api/finance/invoices?kind=sales',[
    action('تسجيل سند قبض','/api/finance/invoices/:id/receipt',[money('amountCents','المبلغ'),field('notes','ملاحظات','text',true)],'POST',true)
  ]),tab('فواتير المشتريات','/api/finance/invoices?kind=purchase',[
    action('إنشاء فاتورة شراء','/api/finance/invoices/purchase',[json('input','بيانات الفاتورة JSON',false)],'POST_BODY'),
    action('مطابقة فاتورة شراء','/api/finance/invoices/purchase/matched',[json('input','بيانات المطابقة JSON',false)],'POST_BODY'),
    action('تسجيل سداد','/api/finance/invoices/:id/payment',[money('amountCents','المبلغ'),field('notes','ملاحظات','text',true)],'POST',true)
  ])],
  inventory:[tab('الخامات','/api/warehouse/materials',[
    action('إضافة خامة','/api/warehouse/materials',[json('input','بيانات الخامة JSON',false)],'POST_BODY'),
    action('حجز خامة لأمر تشغيل','/api/warehouse/reservations',[json('input','بيانات الحجز JSON',false)],'POST_BODY'),
    action('صرف خامة لأمر تشغيل','/api/warehouse/issue',[json('input','بيانات الصرف JSON',false)],'POST_BODY'),
    action('إرجاع خامة من أمر تشغيل','/api/warehouse/return',[json('input','بيانات الإرجاع JSON',false)],'POST_BODY')
  ]),tab('البواقي','/api/warehouse/offcuts',[
    action('إضافة باقٍ','/api/warehouse/offcuts',[json('input','بيانات الباقي JSON',false)],'POST_BODY')
  ]),
    tab('الجرد','/api/v3/update/stock-counts',[
      action('بدء الجرد','/api/warehouse/stock-counts/start',[field('notes','ملاحظات','text',true)]),
      action('تسوية الجرد','/api/warehouse/stock-counts/:id/reconcile',[json('main','كميات الخامات JSON',false),json('offcuts','كميات البواقي JSON',false),field('notes','ملاحظات','text',true)],'POST',true)
    ])],
  purchases:[tab('طلبات الشراء','/api/workshop/procurement/requests',[
    action('إنشاء طلب شراء','/api/workshop/procurement/requests',[json('input','بيانات الطلب JSON',false)],'POST_BODY')
  ]),tab('أوامر الشراء','/api/workshop/procurement/orders',[
    action('إنشاء أمر شراء','/api/workshop/procurement/orders',[json('input','بيانات الأمر JSON',false)],'POST_BODY'),
    action('اعتماد أمر الشراء','/api/workshop/procurement/orders/:id/approve',[],'POST',true)
  ]),tab('الاستلام','/api/workshop/procurement/receipts',[
    action('تسجيل الاستلام','/api/workshop/procurement/receipts',[json('input','بيانات الاستلام JSON',false)],'POST_BODY')
  ])],
  treasury:[tab('الخزينة','/api/finance/treasury',[
    action('تسجيل حركة','/api/finance/treasury/entries',[field('kind','النوع income أو expense'),field('category','التصنيف'),money('amountCents','المبلغ'),field('notes','ملاحظات','text',true)])
  ])],
  accounting:[tab('قيود اليومية','/api/finance/ledger/entries',[
    action('عكس القيد','/api/finance/ledger/entries/:id/reverse',[field('description','سبب العكس'),field('entryDate','تاريخ القيد YYYY-MM-DD','text',true)],'POST',true)
  ]),tab('المطابقة','/api/finance/ledger/reconciliation')],
  employees:[tab('الموظفون','/api/employees',[
    action('إضافة موظف','/api/employees',[field('name','الاسم'),field('department','القسم'),
      field('monthlySalaryCents','الراتب الشهري بالقروش','integer',true),field('dailyRateCents','الأجر اليومي بالقروش','integer',true)]),
    action('تسجيل سلفة','/api/employees/:id/advances',[field('month','الشهر YYYY-MM'),money('amountCents','المبلغ'),field('notes','ملاحظات','text',true)],'POST',true)
  ])],
  attendance:[tab('الحضور الشهري','/api/employees/attendance/monthly',[
    action('حفظ الحضور','/api/employees/attendance/monthly',[field('month','الشهر YYYY-MM'),json('records','سجلات الحضور JSON',false)])
  ])],
  payroll:[tab('الرواتب','/api/employees/payroll',[
    action('اعتماد الاستحقاق','/api/employees/payroll/finalize',[field('month','الشهر YYYY-MM')]),
    action('صرف الرواتب','/api/employees/payroll/disburse',[field('month','الشهر YYYY-MM')]),
    action('تسوية السلف','/api/employees/payroll/reconcile',[field('month','الشهر YYYY-MM'),field('reason','سبب التسوية')])
  ])],
  notifications:[tab('الإشعارات','/api/notifications')],
  reports:[tab('تحليل الصيانة','/api/maintenance/analysis/areas'),tab('مطابقة المالية','/api/finance/ledger/reconciliation')],
  gps:[tab('طلبات تأكيد الموقع','/api/supervisor/location-confirmations',[
    action('اعتماد الموقع','/api/supervisor/corrections/:id/approve',[field('note','ملاحظة','text',true)],'POST',true),
    action('رفض الموقع','/api/supervisor/corrections/:id/reject',[field('note','ملاحظة','text',true)],'POST',true)
  ]),tab('الرادار','/api/supervisor/radar')],
  archive:[tab('زيارات الصيانة المؤرشفة','/api/maintenance/archived-cards')],
  technician:[tab('أعمال الورشة','/api/workshop/technician/jobs')],
  'cut-templates':[tab('قوالب العمل','/api/workshop/job-templates')],
  'v5-workflows':[tab('أسعار التشغيل','/api/workshop/costing-rates',[
    action('تحديث أسعار التشغيل','/api/workshop/costing-rates',[json('input','الأسعار JSON',false)],'PUT_BODY')
  ]),tab('الوصفات','/api/workshop/recipes'),tab('إعداد الحسابات','/api/finance/ledger/configuration')],
  admin:[tab('حسابات التحديث','/api/v3/admin/accounts',[
    action('إنشاء حساب','/api/v3/admin/accounts',[field('login','اسم الدخول'),field('fullName','الاسم'),
      field('role','الدور','role'),json('regions','المناطق JSON',false),password('password','كلمة المرور'),password('passwordConfirmation','تأكيد كلمة المرور')]),
    action('تجهيز بيانات الدخول','/api/v3/admin/accounts/:id/credential',[field('role','الدور','role'),password('password','كلمة المرور'),
      password('passwordConfirmation','تأكيد كلمة المرور')],'POST',true)
  ])],
  health:[tab('صحة خدمة التحديث','/api/v3/update/health')],
  settings:[tab('إعداد التشغيل','/api/v3/update/health')]
};
export const updateServiceGroups=groups;
export const exportsBySection={
  reports:[['تصدير تحليل الصيانة','/api/maintenance/analysis/export.xlsx'],
    ['تصدير الزيارات المعتمدة','/api/supervisor/reports/approved-visits.xlsx']],
  attendance:[['تصدير الحضور الشهري','/api/employees/attendance/export-monthly']],
  inventory:[['تصدير المخزون','/api/warehouse/export.xlsx']]
};

function actionAllowed(role,a) {
  if (role==='admin') return true;
  if (role!=='workshop') return false;
  const p=a.path;
  if (p.startsWith('/api/workshop/') && !p.includes('/costing-rates')) return true;
  if (p.startsWith('/api/warehouse/')) return true;
  return false;
}

function element(tag,text,cls) {
  const node=document.createElement(tag);
  if (text!==undefined) node.textContent=text;
  if (cls) node.className=cls;
  return node;
}
function rowsOf(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data!=='object') return [];
  const arrays=Object.values(data).filter(Array.isArray);
  return arrays.length ? arrays.flat() : [data];
}
function recordId(row) { return row?.id ?? row?.cardId ?? row?.visitId ?? row?.orderId; }
function labelOf(row) {
  if (typeof row!=='object' || row===null) return String(row);
  return [row.code??row.order_code??row.quotation_code??row.invoice_code, row.name_ar??row.name??row.title??row.full_name??row.machineCode??row.status]
    .filter(v=>v!==undefined && v!==null).join(' · ') || 'سجل '+String(recordId(row)??'');
}
function safeDisplay(row) {
  return JSON.stringify(row,(key,value)=>/password|token|secret|hash/i.test(key)?undefined:value,2);
}
export async function operationKey(path,method,body) {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([path,method,body])));
  const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  const storageKey='madar-update-operation-'+hash;
  const key=sessionStorage.getItem(storageKey) || crypto.randomUUID();
  sessionStorage.setItem(storageKey,key);
  return {key,clear:()=>sessionStorage.removeItem(storageKey)};
}

export function renderUpdateServicePanel({content,section,apiRequest,updateBreadcrumb,role}) {
  let tabs=groups[section];
  if (!tabs) return false;
  if (role==='workshop') tabs=tabs.filter(t=>!t.path.includes('costing-rates') && !t.path.includes('/finance/'));
  if (['finance','accountant'].includes(role)) tabs=tabs.filter(t=>t.path!=='/api/v3/update/stock-counts');
  let active=0, selected=null, selectedRow=null, generation=0;
  content.replaceChildren();
  const heading=element('section',undefined,'page-heading');
  heading.append(element('h1',tabs[0].label),element('p','خدمات التحديث المستقلة'));
  const nav=element('div',undefined,'filter-panel'), area=element('section',undefined,'table-card');
  content.append(heading,nav,area);
  updateBreadcrumb(['مساحة التحديث',tabs[0].label]);
  async function load() {
    const current=++generation, config=tabs[active];
    selected=null;selectedRow=null;area.replaceChildren(element('p','جار تحميل البيانات…'));
    nav.replaceChildren();
    tabs.forEach((item,i)=>{
      const b=element('button',item.label,'button button-quiet'); b.type='button';
      b.setAttribute('aria-pressed',String(i===active));b.onclick=()=>{active=i;load();};nav.append(b);
    });
    try {
      const month=new Date().toLocaleDateString('sv-SE').slice(0,7);
      const path=['attendance','payroll'].includes(section)?config.path+'?month='+month:config.path;
      const data=await apiRequest(path);
      if (current!==generation || !area.isConnected) return;
      area.replaceChildren();
      const list=element('div',undefined,'machine-history-list'), detail=element('pre');
      detail.style.whiteSpace='pre-wrap';detail.style.overflowWrap='anywhere';
      const controls=element('div',undefined,'filter-panel');
      const refresh=element('button','تحديث','button button-quiet');refresh.onclick=load;controls.append(refresh);
      for (const [label,url] of exportsBySection[section]??[]) {
        if (section==='inventory' && !['admin','finance','accountant'].includes(role)) continue;
        const button=element('button',label,'button button-quiet');button.type='button';
        button.onclick=async()=>{
          button.disabled=true;
          try {
            const path=section==='attendance'?url+'?month='+month:url;
            const response=await fetch(path,{cache:'no-store'});
            if (!response.ok) throw Error('تعذر التصدير.');
            const objectUrl=URL.createObjectURL(await response.blob()), link=element('a');
            link.href=objectUrl;link.download='madar-report.xlsx';link.click();
            setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);
          } catch(error) {detail.textContent=error.message;}
          finally {button.disabled=false;}
        };
        controls.append(button);
      }
      const pictures=element('div',undefined,'filter-panel');
      const select=row=>{
      selected=recordId(row);selectedRow=row;detail.textContent=safeDisplay(row);pictures.replaceChildren();
        if(section==='invoices' && selected) {
          const id=selected;
          apiRequest('/api/finance/invoices/'+id).then(invoice=>{
            if(selected===id && detail.isConnected) detail.textContent=safeDisplay(invoice);
          }).catch(error=>{if(selected===id) detail.textContent=error.message;});
        }
        for (const photo of [...(row.beforePhotos??[]),...(row.afterPhotos??[])]) {
          if (typeof photo.url!=='string' || !photo.url.startsWith('/api/v3/update/files/')) {
            pictures.append(element('p','الصورة التاريخية غير متاحة.'));continue;
          }
          const image=element('img');image.src=photo.url;
          image.alt='صورة الصيانة';image.style.maxWidth='220px';image.loading='lazy';
          image.onerror=()=>image.replaceWith(element('p','تعذر قراءة الصورة المحفوظة.'));
          pictures.append(image);
        }
      };
      const rows=rowsOf(data);
      if (!rows.length) list.append(element('p','لا توجد سجلات.'));
      for (const row of rows) {
        const button=element('button',labelOf(row),'button button-quiet');button.onclick=()=>select(row);list.append(button);
      }
      area.append(controls,list,pictures,detail);
      for (const a of config.actions) {
        if (!actionAllowed(role,a)) continue;
        const button=element('button',a.label,'button button-primary');button.type='button';
        button.onclick=()=>{
          const office=selectedRow?.source==='office' && ['supervisor','photo-review'].includes(section);
          if (office && role!=='admin') {detail.textContent='مراجعة صور المكتب متاحة لمدير النظام.';return;}
          if (a.selected && (!Number.isSafeInteger(Number(selected)) || (!office && Number(selected)<1))) {
            detail.textContent='اختر سجلًا أولًا.';return;
          }
          const current=office?{...a,path:'/api/supervisor/card-photos/:id/review',
            fields:a.method.includes('RES')?[field('note','سبب الإعادة')]:[],
            method:a.method.includes('RES')?'RESHOOT':'APPROVE'}:a;
          const dialog=element('dialog',undefined,'form-dialog'), form=element('form',undefined,'record-form');
          form.append(element('h2',a.label));
          const inputs={};
          for (const f of current.fields) {
            const label=element('label',f.label), input=element(f.type==='json'?'textarea':f.type==='role'?'select':'input');
            if (f.type==='role') for (const [value,label] of [['admin','Administrator'],['rep','مندوب'],['workshop','مسؤول الورشة']]) {const option=element('option',label);option.value=value;input.append(option);}
            if (f.type==='integer'||f.type==='number') {input.type='number';input.step=f.type==='integer'?'1':'any';}
            if (['image','pdf'].includes(f.type)) {input.type='file';input.accept=f.type==='pdf'?'.pdf':'.jpg,.jpeg,.png,.webp';}
            if (f.type==='password') {input.type='password';input.autocomplete='new-password';}
            input.required=!f.optional;label.append(input);form.append(label);inputs[f.key]=input;
          }
          const error=element('p','','inline-error'), save=element('button','حفظ','button button-primary'),
            cancel=element('button','إلغاء','button button-quiet');
          cancel.type='button';cancel.onclick=()=>dialog.close();save.type='submit';form.append(error,save,cancel);
          form.onsubmit=async event=>{
            event.preventDefault();save.disabled=true;error.textContent='';
            try {
              const body={};
              let upload=null;
              for (const f of current.fields) {
                if (['image','pdf'].includes(f.type)) {upload={field:f.key,file:inputs[f.key].files[0]};continue;}
                const value=inputs[f.key].value;
                if (!value && f.optional) continue;
                body[f.key]=f.type==='json'?JSON.parse(value):['integer','number'].includes(f.type)?Number(value):value;
              }
              let path=current.path.replace(':id',String(office?selectedRow.cardId:selected)).replace(':photoId',String(body.photoId));delete body.photoId;
              if (office) body.revision=selectedRow.revision;
              let method=current.method;
              if (method.endsWith('_BODY')) {Object.assign(body,body.input);delete body.input;method=method.split('_')[0];}
              if (method.includes('APPROVE')) {body.action='approve';method='POST';}
              if (method.includes('RESOOT')||method==='RESHOOT') {body.action='reshoot';method='POST';}
              let payload=JSON.stringify(body), fingerprint=body;
              if (upload) {
                const hash=await crypto.subtle.digest('SHA-256',await upload.file.arrayBuffer());
                fingerprint=[upload.file.name,upload.file.type,Array.from(new Uint8Array(hash))];
                payload=new FormData();payload.append(upload.field,upload.file);
              }
              const sensitive=current.fields.some(f=>f.type==='password');
              const op=sensitive?null:await operationKey(path,method,fingerprint);
              await apiRequest(path,{method,headers:op?{'Idempotency-Key':op.key}:{},body:payload});
              op?.clear();dialog.close();await load();
            } catch(e) {error.textContent=e.message||'تعذر الحفظ. احتفظ بالطلب عند إعادة المحاولة.';}
            finally {save.disabled=false;}
          };
          dialog.append(form);document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
        };
        controls.append(button);
      }
    } catch(error) {
      if (current===generation) {area.replaceChildren(element('p',error.message||'تعذر تحميل البيانات.'));const retry=element('button','إعادة المحاولة','button');retry.onclick=load;area.append(retry);}
    }
  }
  void load();return true;
}
