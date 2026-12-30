// Synthetic workshop transactions for the isolated browser preview only.
export const PREVIEW_WORKSHOP_COMMANDS = new Set([
  'workshop.order.assign','workshop.order.accept','workshop.order.start','workshop.order.complete',
  'workshop.stage.start','workshop.stage.complete','workshop.production.record',
  'workshop.material-issue.reconcile','workshop.preview.quality-photo','workshop.quality.decide',
  'workshop.preview.cost-approve'
]);

export function applyPreviewWorkshop({db,cmd,env,p,profile,uuid,now,fail,reason,checkVersion}) {
  const deny=()=>fail('FORBIDDEN','العملية غير متاحة لهذا الدور.',403);
  const bad=(code,msg)=>fail(code,msg);
  const admin=()=>{if(profile.role!=='admin') deny();};
  const worker=()=>{if(!['admin','operations'].includes(profile.role)) deny();};
  const orderFor=id=>{
    const o=db.workshopOrders.find(x=>x.id===id);
    if(!o) fail('WORKSHOP_ORDER_NOT_FOUND','أمر الورشة غير موجود.',404);
    return o;
  };
  const assigned=o=>{worker(); if(profile.role!=='admin' && o.employee_id!==profile.employeeId) deny();};
  const bump=o=>{o.version=Number(o.version||1)+1;return {entityVersion:o.version};};
  const movement=(bal,kind,quantity,amount,sourceId)=>{
    db.previewStockMovements ||= [];
    db.previewStockMovements.unshift({id:uuid(),materialId:bal.materialId,materialCode:bal.materialCode,
      warehouseCode:bal.warehouseCode,movementKind:kind,quantityDelta:String(quantity),amountPiasters:String(amount),sourceId,occurredAt:now()});
  };
  const scaled=v=>{
    const m=/^(\d{1,10})(?:\.(\d{1,4}))?$/.exec(String(v??''));
    if(!m) bad('WORKSHOP_QUANTITY_INVALID','الكمية غير صالحة.');
    return BigInt(m[1])*10000n+BigInt((m[2]||'').padEnd(4,'0'));
  };
  const fmt=n=>`${n/10000n}.${String(n%10000n).padStart(4,'0')}`;
  const dim=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<0||n>1000000) bad('WORKSHOP_DIMENSION_INVALID','المقاسات غير صالحة.');return n;};
  const issue=cmd==='workshop.material-issue.reconcile' ? (db.previewMaterialIssues||[]).find(i=>i.id===env.entityId) : null;
  if(cmd==='workshop.material-issue.reconcile' && !issue) bad('WORKSHOP_ISSUE_NOT_FOUND','صرف الخامة غير موجود.');
  const o=orderFor(issue?.orderId || env.entityId);
  checkVersion(issue||o,env);
  if(cmd==='workshop.order.assign') {
    admin();
    if(p.workOrderId!==o.id || !['queued','approved'].includes(o.status)) bad('WORKSHOP_ORDER_UNAVAILABLE','لا يمكن تغيير التعيين بعد بدء التصنيع.');
    const e=db.employees.find(x=>x.id===p.employeeId && x.status==='active' && x.departmentName==='الورشة');
    if(!e) bad('WORKSHOP_WORKER_REQUIRED','اختر موظف ورشة نشطًا.');
    o.employee_id=e.id;o.employee_name=e.name;return bump(o);
  }
  if(cmd==='workshop.order.accept') {
    worker();
    if(!['queued','approved'].includes(o.status)||o.received_at) bad('WORKSHOP_ORDER_ALREADY_RECEIVED','الأمر غير متاح للاستلام.');
    if(profile.role==='operations' && o.employee_id && o.employee_id!==profile.employeeId) deny();
    const e=db.employees.find(x=>x.id===(o.employee_id||profile.employeeId) && x.status==='active' && x.departmentName==='الورشة');
    if(!e) bad('WORKSHOP_WORKER_REQUIRED','عيّن عامل ورشة أولًا.');
    o.employee_id=e.id;o.employee_name=e.name;o.received_at=now();return bump(o);
  }
  if(cmd==='workshop.order.start') {
    assigned(o);
    if(o.status!=='queued'||!o.received_at||!o.employee_id) bad('WORKSHOP_ORDER_NOT_RECEIVED','سجل استلام الأمر أولًا.');
    const groups=new Map();
    for(const product of o.previewProducts||[]) for(const m of product.materials||[]) {
      if(m.customerOwned) continue;
      if(!m.materialId || !m.sheetWidthMm || !m.sheetLengthMm || !m.partWidthMm || !m.partLengthMm || !m.grid)
        bad('PREVIEW_SHEET_REQUIRED','المعاينة تدعم خامات الألواح ذات المقاسات المحددة فقط.');
      const definition=db.materials.find(x=>x.id===m.materialId);
      if(!definition || Number(definition.sheetWidthMm)!==Number(m.sheetWidthMm) || Number(definition.sheetLengthMm)!==Number(m.sheetLengthMm))
        bad('PREVIEW_SHEET_DIMENSIONS','مقاس اللوح في العرض لا يطابق مقاس الخامة المسجلة.');
      const g=groups.get(m.materialId)||{materialId:m.materialId,quantity:0,layouts:[],shared:new Map()};
      if(m.grid.sharedPulledSheets) {
        const key=JSON.stringify([m.sheetWidthMm,m.sheetLengthMm,m.partWidthMm,m.partLengthMm,m.marginMm||0,m.kerfMm||0]);
        if(!g.shared.has(key)) {g.quantity+=Number(m.grid.sharedPulledSheets);g.shared.set(key,true);}
        g.layouts.push(null);
      } else {g.quantity+=Number(m.grid.pulledSheets);g.layouts.push(m);}
      groups.set(m.materialId,g);
    }
    const issues=[];
    for(const g of groups.values()) {
      const material=db.materials.find(m=>m.id===g.materialId && (!m.status||m.status==='active'));
      const bal=db.stockBalances.find(b=>b.materialId===g.materialId && b.unit==='sheet');
      if(!material||!bal||!Number.isSafeInteger(g.quantity)||g.quantity<1||Number(bal.quantity)<g.quantity)
        bad('WORKSHOP_STOCK_INSUFFICIENT','رصيد الألواح غير كافٍ أو الخامة غير متاحة.');
      const available=Number(bal.quantity),value=BigInt(bal.valuePiasters);
      if(!Number.isSafeInteger(available)||available<1||value<=0n) bad('WORKSHOP_COST_REQUIRED','تكلفة المخزون غير متاحة.');
      const cost=(value*BigInt(g.quantity)+BigInt(available)/2n)/BigInt(available);
      bal.quantity=String(available-g.quantity);bal.valuePiasters=String(value-cost);
      const i={id:uuid(),orderId:o.id,materialId:g.materialId,materialName:material.name,status:'open',version:1,
        issued:String(g.quantity),issuedCostPiasters:String(cost),layout:g.layouts.length===1?g.layouts[0]:null,issuedAt:now()};
      movement(bal,'workshop_issue',-g.quantity,-cost,i.id);
      issues.push(i);
    }
    db.previewMaterialIssues ||= [];db.previewMaterialIssues.push(...issues);
    o.material_issues=issues.map(({id,materialName,status,issued,version})=>({id,materialName,status,issued,version}));
    o.status='in_progress';o.manufacturing_started_at=now();return bump(o);
  }
  if(cmd==='workshop.material-issue.reconcile') {
    admin();if(issue.status!=='open') bad('WORKSHOP_ISSUE_NOT_OPEN','الصرف تمت تسويته بالفعل.');
    reason(p.reason);
    const consumed=scaled(p.consumed),scrap=scaled(p.scrap),returned=scaled(p.returned),total=scaled(issue.issued);
    if(returned%10000n || (p.offcutIds||[]).length) bad('WORKSHOP_ISSUE_INVALID','المرتجع الكامل وحدات صحيحة. سجل الباقي التجريبي في النموذج.');
    if(issue.layout) {
      const l=issue.layout,required=BigInt(l.grid.requestedQuantity)*BigInt(l.partWidthMm)*BigInt(l.partLengthMm)*10000n;
      const area=BigInt(l.sheetWidthMm)*BigInt(l.sheetLengthMm);
      if(consumed*area<required || Number((total-returned)/10000n)*Number(l.grid.piecesPerSheet)<Number(l.grid.requestedQuantity))
        bad('WORKSHOP_ISSUE_MISMATCH','التسوية لا تكفي لمساحة القطع المطلوبة.');
    } else if(returned) bad('PREVIEW_OFFCUT_LAYOUT_REQUIRED','راجع المرتجع الكامل في التخطيط المشترك يدويًا خارج هذه المعاينة.');
    let offcut=0n, staged=null;
    if(p.previewOffcut) {
      const l=issue.layout;
      if(!l||Number(l.grid.pulledSheets)!==1) bad('PREVIEW_OFFCUT_LAYOUT_REQUIRED','توثيق الباقي متاح لتخطيط لوح واحد واضح فقط.');
      const x=dim(p.previewOffcut.x),y=dim(p.previewOffcut.y),w=dim(p.previewOffcut.width),h=dim(p.previewOffcut.length);
      const sw=dim(l.sheetWidthMm),sh=dim(l.sheetLengthMm),pw=dim(l.partWidthMm),ph=dim(l.partLengthMm);
      const margin=dim(l.marginMm||0),kerf=dim(l.kerfMm||0),cols=Number(l.grid.columns);
      if(!w||!h||!cols||x<margin||y<margin||x+w>sw-margin||y+h>sh-margin) bad('PREVIEW_OFFCUT_INVALID','الباقي خارج حدود اللوح.');
      const count=Number(l.grid.requestedQuantity);
      for(let n=0;n<count;n++) {
        const px=margin+(n%cols)*(pw+kerf),py=margin+Math.floor(n/cols)*(ph+kerf);
        if(x<px+pw+kerf && x+w>px-kerf && y<py+ph+kerf && y+h>py-kerf)
          bad('PREVIEW_OFFCUT_OVERLAP','الباقي يتداخل مع القطع أو مسار القص.');
      }
      const area=BigInt(sw)*BigInt(sh),a=BigInt(w)*BigInt(h)*10000n;
      if(a%area) bad('PREVIEW_OFFCUT_PRECISION','اختر مقاسات يمكن تسجيلها بدقة أربع منازل.');
      offcut=a/area;staged={id:uuid(),materialId:issue.materialId,materialName:issue.materialName,width:String(w),length:String(h),
        remainingArea:String(w*h),quality:'usable',status:'available',warehouseName:'مخزن البواقي الفرعي',sourceIssueId:issue.id,x,y};
    }
    if(consumed+scrap+returned+offcut!==total) bad('WORKSHOP_ISSUE_MISMATCH','المستهلك والهالك والمرتجع والباقي لازم يساووا الصرف.');
    const cost=BigInt(issue.issuedCostPiasters),part=n=>(cost*n+total/2n)/total;
    const returnCost=part(returned),offcutCost=part(returned+offcut)-returnCost;
    const bal=db.stockBalances.find(b=>b.materialId===issue.materialId && b.unit==='sheet');
    if(!bal) bad('WORKSHOP_STOCK_INSUFFICIENT','سجل مخزون الخامة غير موجود.');
    if(returned) {bal.quantity=String(Number(bal.quantity)+Number(returned/10000n));bal.valuePiasters=String(BigInt(bal.valuePiasters)+returnCost);
      movement(bal,'workshop_return',Number(returned/10000n),returnCost,issue.id);}
    if(staged) {staged.bookValuePiasters=String(offcutCost);db.offcuts.push(staged);
      movement({...bal,warehouseCode:'SUB-OFF'},'workshop_offcut',fmt(offcut),offcutCost,staged.id);}
    Object.assign(issue,{status:'reconciled',consumed:fmt(consumed),scrap:fmt(scrap),returned:fmt(returned),
      offcutId:staged?.id||null,netCostPiasters:String(cost-returnCost-offcutCost),reason:p.reason,reconciledAt:now(),version:2});
    o.material_issues=(o.material_issues||[]).map(i=>i.id===issue.id?{...i,status:'reconciled'}:i);
    return {issueId:issue.id,entityVersion:issue.version};
  }
  if(cmd==='workshop.preview.quality-photo') {
    assigned(o);if(!['in_progress','quality_review','ready'].includes(o.status)) bad('WORKSHOP_QUALITY_NOT_PENDING','الأمر غير متاح لتوثيق الجودة.');
    db.previewQualityEvidence ||= [];const id=uuid();
    db.previewQualityEvidence.push({id,fileId:id,orderId:o.id,role:'quality_final',downloadable:true,accepted:true,synthetic:true,displayName:'صورة جودة صناعية للمعاينة'});
    return {fileId:id,...bump(o)};
  }
  if(cmd==='workshop.quality.decide') {
    worker();if(!['quality_review','ready'].includes(o.status)) bad('WORKSHOP_QUALITY_NOT_PENDING','الأمر ليس في مراجعة الجودة.');
    reason(p.reason);
    if(p.decision!=='approved') bad('PREVIEW_OPERATION_UNAVAILABLE','إعادة التشغيل من مراجعة الجودة غير مدعومة في هذه المعاينة.');
    const photo=(db.previewQualityEvidence||[]).find(f=>f.id===p.photoFileId && f.orderId===o.id && f.accepted);
    if(!photo) bad('WORKSHOP_QUALITY_PHOTO_REQUIRED','أرفق صورة الجودة التجريبية أولًا.');
    o.quality_approved=true;o.quality_photo_id=photo.id;o.status='ready';return bump(o);
  }
  if(cmd==='workshop.preview.cost-approve') {
    admin();reason(p.reason);
    if(!['ready','delivered'].includes(o.status)||o.previewFinalCost) bad('WORKSHOP_COST_NOT_OPEN','التكلفة غير متاحة للاعتماد.');
    const issues=(db.previewMaterialIssues||[]).filter(i=>i.orderId===o.id);
    if(issues.some(i=>i.status!=='reconciled')) bad('WORKSHOP_ISSUE_NOT_OPEN','سوّ الخامات أولًا.');
    if(o.previewEstimatedCostPiasters==null) bad('WORKSHOP_COST_REQUIRED','التكلفة التقديرية غير متاحة لهذا العرض.');
    const estimated=Number(o.previewEstimatedCostPiasters);
    const materialCost=issues.reduce((s,i)=>s+Number(i.netCostPiasters),0);
    const estimatedMaterial=Number(o.previewEstimatedMaterialPiasters||0);
    const other=Number(p.otherCostPiasters);
    if(p.otherCostPiasters==null||!Number.isSafeInteger(other)||other<0) bad('WORKSHOP_COST_REQUIRED','أدخل تكلفة التشغيل والمصروفات الفعلية غير الخامات بالقروش.');
    o.previewFinalCost={piasters:materialCost+other,materialPiasters:materialCost,otherEstimatedPiasters:other,
      estimatedPiasters:estimated,estimatedMaterialPiasters:estimatedMaterial,reason:p.reason,approvedAt:now(),actorId:profile.userId};return bump(o);
  }
  assigned(o);
  if(o.status!=='in_progress') bad('WORKSHOP_ORDER_UNAVAILABLE','الأمر ليس قيد التنفيذ.');
  if(cmd==='workshop.stage.start'||cmd==='workshop.stage.complete') {
    const stage=p.stageName,scope=o.accepted_scope?.stageNames||[];
    if(!scope.includes(stage)) bad('WORKSHOP_STAGE_OUT_OF_SCOPE','المرحلة خارج النطاق.');
    o.previewStages ||= {};const current=o.previewStages[stage];
    if(cmd==='workshop.stage.start' && current==='started' || cmd==='workshop.stage.complete' && current!=='started')
      bad('WORKSHOP_STAGE_INVALID','حالة المرحلة لا تسمح بالإجراء.');
    o.previewStages[stage]=cmd==='workshop.stage.start'?'started':'completed';return bump(o);
  }
  if(cmd==='workshop.production.record') {
    reason(p.reason);const item=(o.production_items||[]).find(i=>i.id===p.quoteItemId);
    const qty=scaled(p.quantity);
    if(!item||p.kind!=='produced'||qty<=0n||qty%10000n||Number(qty/10000n)+Number(item.good||0)>Number(item.required))
      bad('WORKSHOP_PRODUCTION_INVALID','راجع المنتج والكمية. المعاينة تدعم الإنتاج السليم حتى الكمية المطلوبة.');
    item.good=Number(item.good||0)+Number(qty/10000n);return bump(o);
  }
  if(cmd==='workshop.order.complete') {
    if((o.accepted_scope?.stageNames||[]).some(s=>o.previewStages?.[s]!=='completed') ||
      (o.production_items||[]).some(i=>Number(i.good||0)!==Number(i.required)) ||
      (o.material_issues||[]).some(i=>i.status!=='reconciled'))
      bad('WORKSHOP_STAGES_INCOMPLETE','أكمل المراحل والإنتاج وتسوية الخامات أولًا.');
    o.status='quality_review';return bump(o);
  }
  bad('PREVIEW_OPERATION_UNAVAILABLE','العملية غير مدعومة في المعاينة.');
}
