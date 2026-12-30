const validMonth = value => typeof value === "string" && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
export function eligibleMachinesForCycle(references, cycle, areaId, branchId = "", siteId = "") {
  if (!cycle || !validMonth(cycle.month) || !areaId) return [];
  return (references.machines ?? []).filter(m =>
    String(m.clientId) === String(cycle.clientId) && m.areaId === areaId &&
    (!branchId || m.branchId === branchId) && (!siteId || m.siteId === siteId) &&
    (m.eligibility === "unbounded" && m.effectiveMonth === null ||
     m.eligibility === "month" && validMonth(m.effectiveMonth) && m.effectiveMonth <= cycle.month));
}

// Retain the same request identity after an uncertain network result.
export function cycleCommandIdentity(operations, key, payload, randomUUID = () => crypto.randomUUID()) {
  const signature = JSON.stringify(payload);
  const previous = operations[key];
  if (previous && previous.signature !== signature) throw new Error("توجد محاولة غير مؤكدة ببيانات مختلفة. حدّث الدورة للتحقق أولًا.");
  return operations[key] ??= { requestId: randomUUID(), signature };
}

// The V3 form always sends an explicit machine selection. An omitted list has
// a different meaning in the legacy V2 contract.
export function buildCyclePublication(fields) {
  const positive=value=>Number.isSafeInteger(Number(value)) && Number(value)>0;
  const machines=Array.from(fields.machineIds??[],Number);
  const technicians=Array.from(fields.employeeIds??[],Number);
  if (!fields.areaId || !positive(fields.repEmployeeId) || !machines.length
      || !machines.every(positive) || new Set(machines).size!==machines.length
      || !technicians.every(positive) || new Set(technicians).size!==technicians.length)
    throw new Error('اختر المنطقة والمندوب وماكينة واحدة على الأقل.');
  return {areaId:fields.areaId,branchId:fields.branchId||null,siteId:fields.siteId||null,
    repEmployeeId:Number(fields.repEmployeeId),employeeIds:technicians,machineIds:machines,
    plannedDate:fields.plannedDate||null,note:fields.note??''};
}
