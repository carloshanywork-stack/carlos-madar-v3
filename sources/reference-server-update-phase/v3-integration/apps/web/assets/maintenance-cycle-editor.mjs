export async function openMaintenanceCycleEditor(cycleId, orderId, references, send, reload, report, apiRequest, escapeHtmlSafe) {
  const url=`/api/v3/admin/maintenance/cycles/${encodeURIComponent(cycleId)}/orders/${encodeURIComponent(orderId)}`;
  const order=await apiRequest(url);
  const esc=v=>escapeHtmlSafe(String(v ?? ""));
  const options=(rows,id,label,selected)=>rows.map(r=>`<option value="${esc(r[id])}" ${selected.includes(Number(r[id]))?"selected":""}>${esc(r[label])}</option>`).join("");
  const dialog=document.createElement("dialog");
  dialog.className="panel";
  dialog.innerHTML=`<form class="form-grid"><h2>تعديل التكليف ${esc(order.orderCode)}</h2>
    <label>المندوب<select name="rep" required>${options(references.representatives,"employeeId","employeeName",[order.repEmployeeId])}</select></label>
    <label>الفنيون<select multiple name="tech">${options(references.technicians,"id","name",order.employeeIds)}</select></label>
    <label>التاريخ<input type="date" name="date" value="${esc(order.plannedDate)}"></label>
    <label>الملاحظات<textarea name="note" maxlength="2000">${esc(order.notes)}</textarea></label>
    <p data-error role="alert"></p><button type="submit" class="button button-primary">حفظ</button>
    <button type="button" data-close class="button button-quiet">إغلاق</button></form>`;
  document.body.append(dialog);
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  dialog.querySelector("[data-close]").onclick=()=>dialog.close();
  dialog.querySelector("form").onsubmit=async e=>{
    e.preventDefault();
    const form=e.currentTarget, button=form.querySelector('[type="submit"]'), error=form.querySelector("[data-error]");
    const payload={repEmployeeId:Number(form.elements.rep.value),employeeIds:Array.from(form.elements.tech.selectedOptions,o=>Number(o.value)),
      plannedDate:form.elements.date.value||null,note:form.elements.note.value,expectedVersion:order.version,expectedSnapshot:order.snapshot};
    button.disabled=true;
    try {await send("edit:"+orderId,payload,url,"PATCH");dialog.close();await reload();}
    catch(err){error.textContent=err.message;report(err.message,true);}
    finally {button.disabled=false;}
  };
  dialog.showModal();
}
