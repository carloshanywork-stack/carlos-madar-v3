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
