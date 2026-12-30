import { operationKey } from './update-service-panels.mjs';

const field=(key,label,type='text')=>({key,label,type});
const id=(key,label)=>field(key,label,'number');
const reason=field('reason','سبب الإجراء');
export const definitions=[
  ['دمج عميل','/api/v3/update/client-merges',[id('sourceId','العميل المصدر'),id('targetId','العميل المستهدف'),reason]],
  ['عكس الدمج','/api/v3/update/client-merges/:id/reverse',[id('id','رقم الدمج')]],
  ['إشعار دائن','/api/v3/update/invoices/:id/credits',[id('id','رقم الفاتورة'),id('netCents','الصافي بالقروش'),reason]],
  ['عكس الإشعار الدائن','/api/v3/update/credits/:id/reverse',[id('id','رقم الإشعار'),reason]],
  ['استلام مرتجع منتج','/api/v3/update/finished-returns',[id('invoiceId','رقم الفاتورة'),id('lineId','رقم بند الفاتورة'),
    id('quantity','الكمية'),reason,field('received','أؤكد استلام المنتج للحجر','checkbox')]],
  ['صرف مستحق المرتجع','/api/v3/update/finished-returns/:id/refund',[id('id','رقم المرتجع'),reason]],
  ['عكس مرتجع غير مصروف','/api/v3/update/finished-returns/:id/reverse',[id('id','رقم المرتجع'),reason]],
  ['إعادة تقييم المخزون','/api/v3/update/inventory/revaluations',[id('materialId','رقم الخامة'),id('unitCostCents','تكلفة الوحدة بالقروش'),reason]],
  ['عكس إعادة التقييم','/api/v3/update/inventory/revaluations/:id/reverse',[id('id','رقم التقييم'),reason]],
  ['مراجعة عملية معلقة','/api/v3/update/operations-pending/:actor/:id/reconcile',[
    id('actor','رقم المستخدم'),field('id','معرف العملية'),field('outcome','النتيجة','select'),
    field('evidence','مرجع الدليل'),reason,field('confirmed','أؤكد مراجعة الدليل','checkbox')]]
];
function el(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
export function renderUpdateOperations(content,apiRequest) {
  content.replaceChildren(el('h1','إجراءات التكامل'));
  const notice=el('p','الإشعارات الدائنة تخص الرصيد المستحق. رد النقد يحتاج إجراءً ماليًا مستقلًا.');
  content.append(notice);
  for(const [label,template,fields] of definitions) {
    const details=el('details'),title=el('summary',label),form=el('form'),message=el('p');
    details.append(title,form,message);content.append(details);
    const inputs={};
    for(const f of fields) {
      const wrapper=el('label',f.label),input=el(f.type==='select'?'select':'input');
      if(f.type==='select') for(const [v,t] of [['committed','تم الحفظ'],['not_committed','لم يتم الحفظ']]) {
        const option=el('option',t);option.value=v;input.append(option);
      } else input.type=f.type;
      input.required=true;wrapper.append(input);form.append(wrapper);inputs[f.key]=input;
    }
    const button=el('button','تنفيذ');button.type='submit';form.append(button);
    form.onsubmit=async e=>{
      e.preventDefault();button.disabled=true;
      try {
        let path=template,body={};
        for(const f of fields) {
          const v=f.type==='checkbox'?inputs[f.key].checked:f.type==='number'?Number(inputs[f.key].value):inputs[f.key].value;
          if(path.includes(':'+f.key)) path=path.replace(':'+f.key,encodeURIComponent(v));
          else body[f.key]=v;
        }
        if(!confirm('تأكيد الإجراء؟')) return;
        const operation=await operationKey(path,'POST',body);
        const result=await apiRequest(path,{method:'POST',headers:{'Idempotency-Key':operation.key},body:JSON.stringify(body)});
        message.textContent=JSON.stringify(result);operation.clear();
      } catch(error){message.textContent=error.message;} finally{button.disabled=false;}
    };
  }
  for(const [label,path] of [['سجل الدمج','/api/v3/update/client-merges'],['سجل المرتجعات','/api/v3/update/finished-returns'],['سجل التقييم','/api/v3/update/inventory/revaluations'],
    ['العمليات المعلقة','/api/v3/update/operations-pending']]) {
    const button=el('button',label),output=el('pre');button.onclick=async()=>{
      try {output.textContent=JSON.stringify(await apiRequest(path),null,2);} catch(error){output.textContent=error.message;}
    };content.append(button,output);
  }
  const form=el('form'),title=el('h2','تصدير مستند'),entity=el('select'),format=el('select'),number=el('input');
  for(const [v,t] of [['quote','عرض'],['order','أمر تشغيل'],['invoice','فاتورة'],['maintenance','تقرير صيانة YYYYMM'],['finance','تقرير مالي YYYYMM']]) {const o=el('option',t);o.value=v;entity.append(o);}
  for(const v of ['pdf','pptx','docx']) {const o=el('option',v);o.value=v;format.append(o);}
  number.type='number';number.min='1';number.required=true;number.placeholder='رقم السجل';
  const button=el('button','تنزيل');button.type='submit';form.append(entity,number,format,button);content.append(title,form);
  form.onsubmit=async e=>{
    e.preventDefault();
    const response=await fetch('/api/v3/update/exports/'+entity.value+'/'+number.value+'/'+format.value);
    if(!response.ok){notice.textContent='تعذر تصدير المستند.';return;}
    const url=URL.createObjectURL(await response.blob()),a=el('a');a.href=url;a.download=entity.value+'-'+number.value+'.'+format.value;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
}

