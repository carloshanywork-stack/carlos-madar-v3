import { renderMaintenanceCyclesConsole } from '/assets/maintenance-cycle-console.mjs';
import { eligibleMachinesForCycle, cycleCommandIdentity, buildCyclePublication } from '/assets/maintenance-cycle-scope.mjs';
import { openMaintenanceCycleEditor } from '/assets/maintenance-cycle-editor.mjs';
import { openCycleProgress } from '/assets/maintenance-cycle-progress.mjs';

const state={reportMonth:'2026-12'};
const escapeHtmlSafe=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function apiRequest(path,options={}) {
  const response=await fetch(path,{...options,headers:{'Content-Type':'application/json'}});
  const body=await response.json();
  if (!response.ok) throw new Error(body.error?.message||body.error||'Request failed');
  return body;
}
async function loadMaintenanceCycles() {
  const base='/api/v3/admin/maintenance';
  const [cycles,references]=await Promise.all([apiRequest(base+'/cycles'),apiRequest(base+'/cycle-references')]);
  state.maintenanceCycles=cycles.cycles;
  state.maintenanceCycleReferences=references;
  renderMaintenanceCyclesConsole({state,apiRequest,authorizedFetch:fetch,loadMaintenanceCycles,escapeHtmlSafe,
    openCycleProgress,openMaintenanceCycleEditor,eligibleMachinesForCycle,cycleCommandIdentity,buildCyclePublication,
    reviewRequest:apiRequest});
}
const status=document.querySelector('#rep-status');
const route=document.querySelector('#rep-route');
const draft=document.querySelector('#rep-draft');
const storageKey='madar-isolated-test-visit';
const readDraft=()=>JSON.parse(localStorage.getItem(storageKey)||'null');
const saveDraft=value=>localStorage.setItem(storageKey,JSON.stringify(value));
const button=(text,action)=>{
  const b=document.createElement('button');
  b.type='button';b.textContent=text;
  b.onclick=async()=>{try {await action();} catch(error) {status.textContent=error.message;}};
  return b;
};
function renderDraft() {
  draft.replaceChildren();
  const current=readDraft();
  if (!current) return;
  const label=document.createElement('p');
  label.textContent='زيارة محلية '+current.visitUuid+' · '+current.stage;
  draft.append(label);
  if (current.stage==='started') draft.append(button('حفظ صورة قبل',()=>{current.stage='before';saveDraft(current);renderDraft();}));
  if (current.stage==='before') draft.append(button('حفظ صورة بعد',()=>{current.stage='ready';saveDraft(current);renderDraft();}));
  if (current.stage==='ready') {
    const submit=async loseResponse=>{
      await apiRequest('/__test/rep/submit',{method:'POST',body:JSON.stringify({...current,loseResponse})});
      localStorage.removeItem(storageKey);renderDraft();status.textContent='تم إرسال الزيارة.';await loadRoute();
    };
    draft.append(button('إرسال مع فقد الرد',()=>submit(true)),button('إرسال أو إعادة المحاولة',()=>submit(false)));
  }
}
async function loadRoute() {
  const data=await apiRequest('/__test/rep/route');
  route.replaceChildren();
  for (const region of data.regions) for (const machine of region.machines) {
    const row=document.createElement('p');
    row.textContent=machine.machineCode+' · '+machine.workStatus+' ';
    if (machine.canVisit && !readDraft()) row.append(button('بدء الزيارة',async()=>{
      if (readDraft()) throw Error('توجد مسودة محلية.');
      const current={cardId:machine.cardId,visitUuid:crypto.randomUUID(),stage:'started'};
      await apiRequest('/__test/rep/start',{method:'POST',body:JSON.stringify(current)});
      saveDraft(current);renderDraft();await loadRoute();
    }));
    route.append(row);
  }
}
document.querySelector('#rep-refresh').onclick=()=>loadRoute().catch(e=>status.textContent=e.message);
renderDraft();
await Promise.all([loadMaintenanceCycles(),loadRoute()]);
