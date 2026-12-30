export function renderMaintenanceCyclesConsole({ state, apiRequest, authorizedFetch, loadMaintenanceCycles,
  escapeHtmlSafe, openCycleProgress, openMaintenanceCycleEditor, eligibleMachinesForCycle,
  cycleCommandIdentity, buildCyclePublication, readAll, renderUnmatchedFoldersList,
  readFileAsBase64, renderAnalysisResults, downloadAuthorizedFile, reviewRequest = null }) {
  const results = document.querySelector("#results"), references = state.maintenanceCycleReferences;
  if (!results || !references) return;
  const title = document.querySelector("#page-title"), subtitle = document.querySelector("#page-subtitle");
  if (title) title.textContent = "دورات الصيانة الشهرية";
  if (subtitle) subtitle.textContent = "إنشاء التكليفات من الماكينات ذات الأهلية الشهرية الموثقة.";
  const createButton=document.querySelector("#create-button"), filters=document.querySelector("#filters");
  if (createButton) createButton.hidden=true;
  if (filters) filters.hidden=true;
  const clients=references.clients ?? [], areas=references.areas ?? [], reps=references.representatives ?? [];
  const esc=escapeHtmlSafe, option=(id,label)=>`<option value="${esc(String(id))}">${esc(String(label))}</option>`;
  const opts=(rows,id,label)=>rows.map(r=>option(r[id],r[label])).join("");
  const rows=(state.maintenanceCycles ?? []).map(c=>{
    const published=c.publishedAreas ?? [], available=areas.filter(a=>a.clientId===c.clientId && !published.some(p=>p.areaId===a.areaId));
    return `<article class="panel v3-section-gap"><h3>${esc(c.clientName)} · ${esc(c.month)}</h3>
      <p class="muted">نسخة ${esc(String(c.version))} · ${esc(String(c.orderCount))} تكليف</p>
      ${published.map(p=>`<div class="panel-head"><span>${esc(p.areaName)} · ${esc(p.repName || "")} · ${esc(p.orderCode)}</span>
        <button type="button" class="button button-quiet" data-cycle-progress="${p.orderId}" data-cycle-id="${esc(c.cycleId)}">متابعة الزيارات</button>
        <button type="button" class="button button-quiet" data-cycle-edit="${p.orderId}" data-cycle-id="${esc(c.cycleId)}">تعديل التكليف</button></div>`).join("")}
      ${available.length ? `<fieldset class="form-grid" data-cycle-form="${esc(c.cycleId)}" ${references.enabled ? "" : "disabled"}>
        <label class="filter-field"><span>المنطقة</span><select data-field="area" class="toolbar-control">${opts(available,"areaId","areaName")}</select></label>
        <label class="filter-field"><span>الفرع</span><select data-field="branch" class="toolbar-control"></select></label>
        <label class="filter-field"><span>الموقع</span><select data-field="site" class="toolbar-control"></select></label>
        <label class="filter-field"><span>المندوب</span><select data-field="rep" class="toolbar-control">${option("","اختر المندوب")}${opts(reps,"employeeId","employeeName")}</select></label>
        <label class="filter-field"><span>الظرف الزمني</span><input data-field="date" type="date" class="toolbar-control"></label>
        <label class="filter-field"><span>الفنيون</span><select multiple data-field="tech" class="toolbar-control">${opts(references.technicians ?? [],"id","name")}</select></label>
        <label class="filter-field"><span>الماكينات المؤهلة</span><select multiple data-field="machines" class="toolbar-control"></select></label>
        <label class="filter-field"><span>الملاحظات</span><input data-field="note" maxlength="2000" class="toolbar-control"></label>
        <button type="button" class="button button-primary" data-field="publish">حفظ التكليف</button>
      </fieldset>` : ""}</article>`;
  }).join("");
  results.innerHTML=`<section class="panel"><h2>إنشاء دورة صيانة</h2>
    ${references.enabled ? "" : `<p class="inline-error">التفعيل مغلق لحين مراجعة مصادر الأهلية. سجلات تحتاج مراجعة: ${esc(String(references.reviewCount ?? 0))}</p>`}
    <fieldset class="form-grid" ${references.enabled ? "" : "disabled"}>
    <label class="filter-field"><span>العميل</span><select id="cycle-client" class="toolbar-control">${opts(clients,"clientId","clientName")}</select></label>
    <label class="filter-field"><span>الشهر</span><input id="cycle-month" type="month" class="toolbar-control" value="${esc(state.reportMonth)}"></label>
    <button type="button" class="button button-primary" id="cycle-create">إنشاء الدورة</button></fieldset>
    <button type="button" class="button button-quiet" id="cycles-refresh">تحديث</button>
    <button type="button" class="button button-quiet" id="cycle-review-load">قائمة مراجعة الأهلية</button>
    <div id="cycle-review-list"></div>
    <div id="cycle-status" aria-live="polite"></div></section>
    <section class="v3-section-gap"><h2>الدورات الحالية</h2>${rows || '<p class="muted">لا توجد دورات.</p>'}</section>
    <section class="panel v3-section-gap" id="trip-folder-panel">
      <div class="panel-head"><div><h2>صور الرحلة (ZIP)</h2><p class="muted">استيراد المجلدات التاريخية يحتاج مراجعة المطابقة ومسار الملفات المعتمد. الأدوات مغلقة في هذه النسخة.</p></div></div>
      <div class="form-grid">
        <label class="filter-field"><span>رقم أمر الصيانة (Order ID)</span><input id="trip-order-id" class="toolbar-control" type="text" dir="ltr" lang="en" placeholder="00000000-0000-0000-0000-000000000000"></label>
        <label class="filter-field"><span>أرشيف ZIP</span><input id="trip-zip-file" class="toolbar-control" type="file" accept=".zip,application/zip"></label>
        <div><button type="button" class="button button-primary" id="trip-zip-upload" disabled title="يتطلب ربط الخدمة قبل التفعيل">رفع أرشيف الرحلة</button></div>
        <div><button type="button" class="button button-quiet" id="trip-folders-load" disabled title="يتطلب ربط الخدمة قبل التفعيل">عرض المجلدات غير المطابقة</button></div>
      </div>
      <div id="trip-folder-status" aria-live="polite"></div>
      <div id="trip-unmatched-list" class="v3-section-gap"></div>
    </section>
    <section class="panel v3-section-gap" id="maintenance-analysis-panel">
      <div class="panel-head"><div><h2>تحليل المناطق والبنود</h2>
        <p class="muted">إنجاز المناطق وسجل بنود الفحص لجميع العملاء وتصدير Excel. الملاحظات الخاصة مستبعدة.</p></div></div>
      <div class="form-grid">
        <label class="filter-field"><span>الشهر (اختياري)</span><input id="analysis-month" class="toolbar-control" type="text" inputmode="numeric" dir="ltr" lang="en" pattern="[0-9]{4}-(0[1-9]|1[0-2])" placeholder="2026-11" value="${escapeHtmlSafe(state.reportMonth)}"></label>
        <div><button type="button" class="button button-primary" id="analysis-load">عرض التحليل</button></div>
        <div><button type="button" class="button button-quiet" id="analysis-export">تصدير Excel</button></div>
      </div>
      <div id="analysis-status" aria-live="polite"></div>
      <div id="analysis-results" class="v3-section-gap"></div>
    </section>`;
  const status=document.querySelector("#cycle-status");
  const report=(message,error=false)=>{if(status){status.textContent=message;status.className=error?"inline-error":"success-note";}};
  const operations=state.maintenanceCycleOperations ??= {};
  async function send(key,payload,url,method="POST") {
    const op=cycleCommandIdentity(operations,key,payload);
    await apiRequest(url,{method,body:JSON.stringify({...payload,requestId:op.requestId})});
    delete operations[key];
  }
  document.querySelector("#cycles-refresh")?.addEventListener("click",loadMaintenanceCycles);
  document.querySelector("#cycle-review-load")?.addEventListener("click",async e=>{
    const button=e.currentTarget, target=document.querySelector("#cycle-review-list");
    button.disabled=true;
    try {
      const {rows}=await apiRequest("/api/v3/admin/maintenance/directory/review");
      const labels={no_verified_source:"لا يوجد مصدر موثق",unknown_month:"الشهر غير محسوم",invalid_mapping:"المطابقة غير صالحة"};
      target.replaceChildren();
      const list=document.createElement("ul");
      for (const row of rows) {
        const item=document.createElement("li");
        item.textContent=String(row.machineCode)+" · "+(labels[row.reason] || row.reason)+" · روابط عملاء نشطة "+row.activeClientLinks;
        list.append(item);
      }
      if (!rows.length) {const item=document.createElement("li");item.textContent="لا توجد سجلات تحتاج مراجعة.";list.append(item);}
      target.append(list);
    } catch(err){report(err.message,true);} finally {button.disabled=false;}
  });
  document.querySelector("#cycle-create")?.addEventListener("click",async e=>{
    const button=e.currentTarget, clientId=document.querySelector("#cycle-client").value, month=document.querySelector("#cycle-month").value;
    if (!clientId || !/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month)) return report("اختر العميل والشهر.",true);
    button.disabled=true;
    try { await send("cycle:"+clientId+":"+month,{clientId:Number(clientId),month},"/api/v3/admin/maintenance/cycles"); await loadMaintenanceCycles(); }
    catch(err){report(err.message,true);} finally {button.disabled=false;}
  });
  for (const form of results.querySelectorAll("[data-cycle-form]")) {
    const c=state.maintenanceCycles.find(x=>x.cycleId===form.dataset.cycleForm);
    const field=name=>form.querySelector(`[data-field="${name}"]`);
    const fill=(el,rows,id,label,all)=>{el.innerHTML=option("",all)+opts(rows,id,label);};
    const updateMachines=()=>{
      field("machines").innerHTML=opts(eligibleMachinesForCycle(references,c,field("area").value,field("branch").value,field("site").value),"machineId","machineCode");
    };
    const updateSites=()=>{
      fill(field("site"),(references.sites ?? []).filter(s=>s.clientId===c.clientId && s.areaId===field("area").value && (!field("branch").value || s.branchId===field("branch").value)),"siteId","siteName","كل المواقع الموثقة");
      updateMachines();
    };
    const updateArea=()=>{
      const branchIds=new Set((references.sites ?? []).filter(s=>s.clientId===c.clientId && s.areaId===field("area").value).map(s=>s.branchId));
      fill(field("branch"),(references.branches ?? []).filter(b=>b.clientId===c.clientId && branchIds.has(b.branchId)),"branchId","branchName","كل الفروع الموثقة");
      updateSites();
    };
    field("area").addEventListener("change",updateArea);
    field("branch").addEventListener("change",updateSites);
    field("site").addEventListener("change",updateMachines);
    updateArea();
    field("publish").addEventListener("click",async e=>{
      const button=e.currentTarget, selected=name=>Array.from(field(name).selectedOptions,o=>Number(o.value));
      let payload;
      try {
        payload=buildCyclePublication({areaId:field("area").value,branchId:field("branch").value,siteId:field("site").value,
          repEmployeeId:field("rep").value,employeeIds:selected("tech"),machineIds:selected("machines"),
          plannedDate:field("date").value,note:field("note").value});
      } catch(error) {return report(error.message,true);}
      button.disabled=true;
      try {await send("publish:"+c.cycleId+":"+payload.areaId,payload,`/api/v3/admin/maintenance/cycles/${c.cycleId}/areas`); await loadMaintenanceCycles();}
      catch(err){report(err.message,true);} finally{button.disabled=false;}
    });
  }
  for (const button of results.querySelectorAll("[data-cycle-progress]")) button.addEventListener("click",async()=>{
    try {await openCycleProgress(button.dataset.cycleId,button.dataset.cycleProgress,apiRequest,authorizedFetch,reviewRequest);}
    catch(err){report(err.message,true);}
  });
  for (const button of results.querySelectorAll("[data-cycle-edit]")) button.addEventListener("click",async()=>{
    try {await openMaintenanceCycleEditor(button.dataset.cycleId,button.dataset.cycleEdit,references,send,loadMaintenanceCycles,report,apiRequest,escapeHtmlSafe);}
    catch(err){report(err.message,true);}
  });
  const tripStatus = document.querySelector("#trip-folder-status"), unmatchedList = document.querySelector("#trip-unmatched-list"), setTripStatus = (message, isError = !1) => {
    if (!tripStatus) return;
    tripStatus.replaceChildren();
    const p = document.createElement("p");
    p.className = isError ? "inline-error" : "success-note", p.textContent = message, tripStatus.append(p);
  }, UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  async function loadUnmatchedFolders() {
    const orderId = document.querySelector("#trip-order-id")?.value.trim() ?? "";
    if (!UUID_PATTERN.test(orderId)) throw new Error("أدخل رقم أمر صيانة صحيح.");
    setTripStatus("جاري تحميل المجلدات غير المطابقة...");
    const [folderResult, machines] = await Promise.all([
      apiRequest(`/api/v3/maintenance/orders/${encodeURIComponent(orderId)}/unmatched-folders`),
      readAll("machines")
    ]), folders = folderResult.folders ?? [];
    renderUnmatchedFoldersList(unmatchedList, folders, machines, async () => {
      await loadUnmatchedFolders();
    }, setTripStatus);
    const pending = folders.filter((folder) => folder.status !== "linked").length;
    setTripStatus(folders.length ? `المجلدات غير المطابقة: ${folders.length} (بانتظار الربط: ${pending}).` : "لا توجد مجلدات غير مطابقة لهذا الأمر.");
  }
  document.querySelector("#trip-zip-upload")?.addEventListener("click", async (event) => {
    const button = event.currentTarget, orderId = document.querySelector("#trip-order-id")?.value.trim() ?? "", file = document.querySelector("#trip-zip-file")?.files?.[0];
    if (!UUID_PATTERN.test(orderId)) {
      setTripStatus("أدخل رقم أمر صيانة صحيح.", !0);
      return;
    }
    if (!file) {
      setTripStatus("اختر ملف ZIP لأرشيف الرحلة.", !0);
      return;
    }
    button.disabled = !0, setTripStatus("جاري رفع أرشيف الرحلة وتحليل الصور...");
    try {
      const contentBase64 = await readFileAsBase64(file), result = await apiRequest(`/api/v3/maintenance/orders/${encodeURIComponent(orderId)}/trip-folders/import`, {
        method: "POST",
        body: JSON.stringify({ operationId: crypto.randomUUID(), contentBase64, fileName: file.name })
      });
      await loadUnmatchedFolders(), setTripStatus(`تم استيراد أرشيف الرحلة: ${result.matchedFolders} مجلد مطابق (${result.importedPhotos} صورة) و${result.unmatchedFolders} مجلد غير مطابق (${result.unmatchedPhotos} صورة) على ${result.cardsTouched} كارت.`);
    } catch (error) {
      setTripStatus(error.message || "تعذر استيراد أرشيف الرحلة.", !0);
    } finally {
      button.isConnected && (button.disabled = !1);
    }
  }), document.querySelector("#trip-folders-load")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = !0;
    try {
      await loadUnmatchedFolders();
    } catch (error) {
      setTripStatus(error.message || "تعذر تحميل المجلدات غير المطابقة.", !0);
    } finally {
      button.isConnected && (button.disabled = !1);
    }
  }), results.querySelectorAll("[data-trip-order]").forEach((button) => {
    button.addEventListener("click", async () => {
      const orderId = button.getAttribute("data-trip-order") ?? "", orderInput = document.querySelector("#trip-order-id");
      orderInput && (orderInput.value = orderId);
      try {
        await loadUnmatchedFolders();
      } catch (error) {
        setTripStatus(error.message || "تعذر تحميل المجلدات غير المطابقة.", !0);
      }
    });
  });
  const analysisStatus = document.querySelector("#analysis-status"), setAnalysisStatus = (message, isError = !1) => {
    if (!analysisStatus) return;
    analysisStatus.replaceChildren();
    const p = document.createElement("p");
    p.className = isError ? "inline-error" : "success-note", p.textContent = message, analysisStatus.append(p);
  }, analysisQuery = () => {
    const query = new URLSearchParams(), month = document.querySelector("#analysis-month")?.value.trim() ?? "";
    return month && query.set("month", month), query;
  }, loadAnalysis = async () => {
    const query = analysisQuery().toString(), suffix = query ? `?${query}` : "";
    setAnalysisStatus("جاري تحميل تحليل المناطق والملاحظات...");
    try {
      const result=await apiRequest(`/api/v3/update/maintenance-analysis${suffix}`);
      renderAnalysisResults(result), setAnalysisStatus("تم تحميل التحليل.");
    } catch (error) {
      setAnalysisStatus(error.message || "تعذر تحميل التحليل.", !0);
    }
  };
  document.querySelector("#analysis-load")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = !0;
    try {
      await loadAnalysis();
    } finally {
      button.isConnected && (button.disabled = !1);
    }
  }), document.querySelector("#analysis-export")?.addEventListener("click", async (event) => {
    const button = event.currentTarget, query = analysisQuery().toString();
    button.disabled = !0;
    try {
      await downloadAuthorizedFile(`/api/maintenance/analysis/export.xlsx${query ? `?${query}` : ""}`, "MADAR-maintenance-analysis.xlsx", "بدأ تنزيل ملف تحليل الصيانة.");
    } catch (error) {
      setAnalysisStatus(error.message || "تعذر تصدير ملف التحليل.", !0);
    } finally {
      button.isConnected && (button.disabled = !1);
    }
  });
}
