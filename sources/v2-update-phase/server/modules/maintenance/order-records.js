// Shared V2 order persistence. Call only inside the caller's write transaction
// after validating the client, assignments and selected machines.
export function nextMaintenanceOrderCode(database) {
  const codes = database.prepare("SELECT order_code FROM maintenance_orders WHERE order_code GLOB 'MN-[0-9]*'").all();
  const largest = codes.reduce((max, row) => {
    const match = /^MN-(\d+)$/.exec(row.order_code);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 1000);
  return `MN-${String(largest + 1).padStart(4, '0')}`;
}

export function insertMaintenanceOrderRecords(database, {
  orderCode, clientId, area, notes = null, pettyCashDisbursedCents = 0,
  actorId, employeeIds = [], repUserIds = [], machineIds = [],
}) {
  const result = database.prepare(`INSERT INTO maintenance_orders
    (order_code, client_id, area, notes, petty_cash_disbursed_cents, created_by)
    VALUES (?, ?, ?, ?, ?, ?)`).run(orderCode, clientId, area, notes, pettyCashDisbursedCents, actorId);
  const id = Number(result.lastInsertRowid);
  const technician = database.prepare('INSERT INTO maintenance_order_technicians (order_id, employee_id) VALUES (?, ?)');
  const representative = database.prepare('INSERT INTO maintenance_order_reps (order_id, user_id, assigned_by) VALUES (?, ?, ?)');
  const card = database.prepare('INSERT INTO maintenance_cards (order_id, machine_id) VALUES (?, ?)');
  for (const employeeId of employeeIds) technician.run(id, employeeId);
  for (const userId of repUserIds) representative.run(id, userId, actorId);
  for (const machineId of machineIds) card.run(id, machineId);
  return id;
}
