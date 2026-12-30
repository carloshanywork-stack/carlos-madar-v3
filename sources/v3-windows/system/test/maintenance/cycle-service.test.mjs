import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Readable } from 'node:stream';
import { createApiHandler } from '../../apps/api/server.mjs';
import { createV3ApiIntegrations } from '../../apps/api/integrations.mjs';
import { exerciseMaintenanceCycleUi } from '../helpers/exercise-maintenance-cycle-ui.mjs';
import { listAssignedMaintenanceWork } from '../../src/maintenance/assigned-work-service.mjs';
import { getCommandCenterSummary } from '../../src/dashboard/command-center-service.mjs';
import {
  createMonthlyMaintenanceCycle,
  finishMaintenanceVisit,
  listMaintenanceCycleReferences,
  listMonthlyMaintenanceCycles,
  publishMaintenanceArea,
  reopenMaintenanceCard,
  startMaintenanceVisit
} from '../../src/maintenance/cycle-service.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = [
  'POSTGRES-SCHEMA-DRAFT.sql',
  'POSTGRES-FINANCE-DRAFT.sql',
  'POSTGRES-WORKSHOP-INVENTORY-DRAFT.sql',
  'POSTGRES-SYNC-OPERATIONS-DRAFT.sql'
];

function adminActor(userId, entityId = randomUUID(), entityType = 'maintenance_order') {
  return { role: 'admin', requiredPermission: 'maintenance.manage', userId, operationId: randomUUID(), entityId, entityType };
}

function repActor(userId, employeeId, deviceId, entityId = randomUUID()) {
  return {
    role: 'rep', requiredPermission: 'visit.create', appCode: 'rep-android', entityType: 'visit',
    userId, employeeId, deviceId, operationId: randomUUID(), entityId
  };
}

test('maintenance cycles and area publication are CIB-only, idempotent, and month-aware', async () => {
  const db = new PGlite();
  try {
    for (const file of schemaFiles) await db.exec(await readFile(resolve(root, 'db/design', file), 'utf8'));

    const ids = Object.fromEntries([
      'department', 'adminEmployee', 'adminUser', 'repEmployee', 'repUser', 'secondRepEmployee', 'secondRepUser',
      'adminRole', 'repRole', 'cibClient', 'otherClient', 'area', 'otherArea', 'site', 'otherSite',
      'machine1', 'machine2', 'machine3', 'cycleDecember', 'cycleJanuary', 'repDevice',
      'reasonCategory', 'reason', 'reasonVersion', 'actionType'
    ].map((name) => [name, randomUUID()]));
    await db.query('INSERT INTO departments (id, code, name, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
      [ids.department, 'MAINT-OPS', 'Synthetic maintenance']);
    await db.query(`
      INSERT INTO employees (id, department_id, employee_code, full_name, start_date, status, created_at, updated_at) VALUES
        ($1, $2, 'ADM-1', 'Synthetic admin', CURRENT_DATE, 'active', NOW(), NOW()),
        ($3, $2, 'REP-1', 'Synthetic rep', CURRENT_DATE, 'active', NOW(), NOW()),
        ($4, $2, 'REP-2', 'Synthetic second rep', CURRENT_DATE, 'active', NOW(), NOW())
    `, [ids.adminEmployee, ids.department, ids.repEmployee, ids.secondRepEmployee]);
    await db.query(`
      INSERT INTO users (id, employee_id, login, login_key, password_hash, status, created_at, updated_at) VALUES
        ($1, $2, 'synthetic.admin', 'synthetic.admin', 'synthetic-only', 'active', NOW(), NOW()),
        ($3, $4, 'synthetic.rep', 'synthetic.rep', 'synthetic-only', 'active', NOW(), NOW()),
        ($5, $6, 'synthetic.rep2', 'synthetic.rep2', 'synthetic-only', 'active', NOW(), NOW())
    `, [ids.adminUser, ids.adminEmployee, ids.repUser, ids.repEmployee, ids.secondRepUser, ids.secondRepEmployee]);
    await db.query("INSERT INTO roles (id, code, name) VALUES ($1, 'admin', 'Admin'), ($2, 'rep', 'Rep')", [ids.adminRole, ids.repRole]);
    await db.query(`
      INSERT INTO user_roles (user_id, role_id, app_code, valid_from) VALUES
        ($1, $2, 'rep-android', NOW() - INTERVAL '1 minute'),
        ($3, $2, 'rep-android', NOW() - INTERVAL '1 minute')
    `, [ids.repUser, ids.repRole, ids.secondRepUser]);
    await db.query(`
      INSERT INTO app_access (user_id, app_code, enabled, changed_at) VALUES
        ($1, 'rep-android', TRUE, NOW()), ($2, 'rep-android', TRUE, NOW())
    `, [ids.repUser, ids.secondRepUser]);
    await db.query(`
      INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, approved_at, created_at)
      VALUES ($1, $2, 'rep-android', 'android', 'synthetic-rep-installation', 'approved', NOW(), NOW())
    `, [ids.repDevice, ids.repUser]);
    const adminDevice = randomUUID(), secondDevice = randomUUID();
    const adminSession = randomUUID(), repSession = randomUUID(), secondSession = randomUUID();
    await db.query(`INSERT INTO devices (id,owner_user_id,app_code,platform,installation_id,status,approved_at,created_at)
      VALUES ($1,$2,'web','test','synthetic-admin','approved',NOW(),NOW()),
             ($3,$4,'rep-android','android','synthetic-second','approved',NOW(),NOW())`,
    [adminDevice, ids.adminUser, secondDevice, ids.secondRepUser]);
    await db.query(`INSERT INTO sessions (id,user_id,device_id,token_hash,issued_at,expires_at)
      VALUES ($1,$2,$3,$4,NOW(),NOW()+INTERVAL '1 hour'),
             ($5,$6,$7,$8,NOW(),NOW()+INTERVAL '1 hour'),
             ($9,$10,$11,$12,NOW(),NOW()+INTERVAL '1 hour')`,
    [adminSession, ids.adminUser, adminDevice, 'a'.repeat(64), repSession, ids.repUser, ids.repDevice,
      'b'.repeat(64), secondSession, ids.secondRepUser, secondDevice, 'c'.repeat(64)]);
    await db.query(`INSERT INTO permissions (id,code,scope,action)
      VALUES ($1,'maintenance.manage','maintenance','manage'),($2,'visit.create','visit','create')`, [randomUUID(), randomUUID()]);
    await db.query(`INSERT INTO role_permissions (role_id,permission_id)
      SELECT r.id,p.id FROM roles r JOIN permissions p
      ON (r.code='admin' AND p.code='maintenance.manage') OR (r.code='rep' AND p.code='visit.create')`);
    await db.query("INSERT INTO user_roles (user_id,role_id,app_code,valid_from) VALUES ($1,$2,'web',NOW()-INTERVAL '1 minute')", [ids.adminUser, ids.adminRole]);
    await db.query("INSERT INTO app_access (user_id,app_code,enabled,changed_at) VALUES ($1,'web',TRUE,NOW())", [ids.adminUser]);
    await db.query(`
      INSERT INTO clients (id, client_code, name, status, created_at, updated_at) VALUES
        ($1, 'CIB', 'Synthetic CIB client', 'active', NOW(), NOW()),
        ($2, 'OTHER', 'Synthetic non-maintenance client', 'active', NOW(), NOW())
    `, [ids.cibClient, ids.otherClient]);
    await db.query(`
      INSERT INTO areas (id, client_id, name, normalized_name, status, created_at, updated_at) VALUES
        ($1, $2, 'Airport', 'airport', 'active', NOW(), NOW()),
        ($3, $4, 'Other area', 'other area', 'active', NOW(), NOW())
    `, [ids.area, ids.cibClient, ids.otherArea, ids.otherClient]);
    await db.query(`
      INSERT INTO sites (id, area_id, name, created_at, updated_at) VALUES
        ($1, $2, 'Airport terminal', NOW(), NOW()),
        ($3, $4, 'Other site', NOW(), NOW())
    `, [ids.site, ids.area, ids.otherSite, ids.otherArea]);
    await db.query(`
      INSERT INTO machines (id, client_id, site_id, code, status, effective_month, created_at, updated_at) VALUES
        ($1, $4, $5, 'ATM-A', 'active', NULL, NOW(), NOW()),
        ($2, $4, $5, 'ATM-B', 'active', '2026-12', NOW(), NOW()),
        ($3, $4, $5, 'ATM-C', 'active', '2027-01', NOW(), NOW())
    `, [ids.machine1, ids.machine2, ids.machine3, ids.cibClient, ids.site]);

    await assert.rejects(
      createMonthlyMaintenanceCycle(db, adminActor(ids.adminUser, randomUUID(), 'maintenance_cycle'), { clientId: ids.otherClient, month: '2026-12' }),
      (error) => error?.code === 'MAINTENANCE_CIB_CLIENT_REQUIRED'
    );
    const principal = { userId: ids.adminUser, deviceId: adminDevice, sessionId: adminSession,
      role: 'admin', appCode: 'web', permissionCodes: ['maintenance.manage'] };
    const repPrincipal = { userId: ids.repUser, deviceId: ids.repDevice, sessionId: repSession,
      role: 'rep', appCode: 'rep-android', permissionCodes: ['visit.create','maintenance.work.read'] };
    const secondPrincipal = { ...repPrincipal, userId: ids.secondRepUser, deviceId: secondDevice, sessionId: secondSession };
    let activePrincipal = principal;
    const handler = createApiHandler({ MADAR_V3_MODE: 'local-test', MADAR_V3_HOST: '127.0.0.1',
      MADAR_V3_API_PORT: '4174', MADAR_V3_WEB_PORT: '4173', MADAR_V3_DATA_ROOT: './.local-data' },
    { ...createV3ApiIntegrations(db), resolvePrincipal: async () => activePrincipal });
    let lastResponse, loseNextPublish = false;
    const apiRequest = async (url, options = {}) => {
      const req = Readable.from(options.body ? [Buffer.from(options.body)] : []);
      req.method = options.method ?? 'GET'; req.url = url;
      req.headers = { authorization: 'Bearer synthetic', ...(options.body ? { 'content-type': 'application/json' } : {}) };
      const res = { writeHead(status) { this.status = status; }, end(body) { this.body = body; } };
      await handler(req, res);
      const body = JSON.parse(res.body);
      if (res.status >= 400) throw Object.assign(new Error(body.error.message), { code: body.error.code });
      if (options.method === 'POST') lastResponse = body;
      if (loseNextPublish && url.endsWith('/areas')) {
        loseNextPublish = false;
        throw new Error('Synthetic response lost after commit');
      }
      return body;
    };
    const references = await apiRequest('/api/v3/admin/maintenance/cycle-references');
    const state = { reportMonth: '2026-12', maintenanceCycles: [], maintenanceCycleReferences: references,
      maintenanceCycleOperations: Object.create(null) };
    const firstPublishActor = adminActor(ids.adminUser);
    const sync = async (actor, command, entityType, entityId, payload, operationId = randomUUID(), occurredAt = new Date().toISOString()) => {
      activePrincipal = actor;
      try {
        const result = await apiRequest('/api/v3/sync/push', { method: 'POST', body: JSON.stringify({ operations: [{
          command, envelope: { operationId, entityType, entityId, schemaVersion: 1, baseVersion: null, occurredAt }, payload
        }] }) });
        const entry = result.results[0];
        if (entry.error || entry.response?.status !== 'applied') throw Object.assign(new Error('sync rejected'), {
          code: entry.error?.code ?? entry.response?.errorCode
        });
        return entry.response;
      } finally { activePrincipal = principal; }
    };
    const ui = await exerciseMaintenanceCycleUi({ state, apiRequest,
      submit: (command, entityType, entityId, payload) => sync(principal, command, entityType, entityId, payload),
      ids: [ids.cycleDecember, randomUUID(), firstPublishActor.entityId, firstPublishActor.operationId] });
    ui.get('#cycle-client').value = ids.cibClient;
    ui.get('#cycle-month').value = '2026-12';
    await ui.get('#cycle-create').fire('click');
    const firstCycle = lastResponse;
    assert.equal(firstCycle.duplicate, false);
    const cycleReplay = await createMonthlyMaintenanceCycle(db, adminActor(ids.adminUser, ids.cycleDecember, 'maintenance_cycle'), { clientId: ids.cibClient, month: '2026-12' });
    assert.equal(cycleReplay.duplicate, true);
    assert.equal(cycleReplay.cycleId, ids.cycleDecember);
    const manager = { role: 'admin', permissionCodes: ['maintenance.manage'] };
    const listedCycles = await listMonthlyMaintenanceCycles(db, manager);
    assert.equal(listedCycles.length, 1);
    assert.equal(listedCycles[0].cycleId, ids.cycleDecember);
    const cycleReferences = await listMaintenanceCycleReferences(db, manager);
    assert.equal(cycleReferences.clients[0].clientId, ids.cibClient);
    assert.equal(cycleReferences.areas[0].areaId, ids.area);
    assert.equal(cycleReferences.representatives.some((rep) => rep.employeeId === ids.repEmployee), true);
    await assert.rejects(() => listMonthlyMaintenanceCycles(db, { role: 'rep', permissionCodes: [] }),
      (error) => error?.code === 'MAINTENANCE_FORBIDDEN');
    await assert.rejects(
      createMonthlyMaintenanceCycle(db, adminActor(ids.adminUser, randomUUID(), 'maintenance_cycle'), { clientId: ids.cibClient, month: '2026-12' }),
      (error) => error?.code === 'MAINTENANCE_CYCLE_EXISTS'
    );

    state.maintenanceCycles = (await apiRequest('/api/v3/admin/maintenance/cycles')).cycles;
    await assert.rejects(() => publishMaintenanceArea(db, adminActor(ids.adminUser), {
      cycleId: ids.cycleDecember, areaId: ids.area, repEmployeeId: ids.repEmployee,
      machineIds: [ids.machine3]
    }), (error) => error.code === 'MAINTENANCE_MACHINE_NOT_ELIGIBLE');
    assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM maintenance_orders')).rows[0].n, 0);
    await assert.rejects(() => publishMaintenanceArea(db, adminActor(ids.adminUser), {
      cycleId: ids.cycleDecember, areaId: ids.area, repEmployeeId: ids.repEmployee,
      machineIds: [ids.machine1, ids.machine1]
    }), (error) => error.code === 'MAINTENANCE_MACHINES_INVALID');
    ui.render();
    ui.get('[data-cycle-area="' + ids.cycleDecember + '"]').value = ids.area;
    await ui.get('[data-cycle-area="' + ids.cycleDecember + '"]').fire('change');
    assert.match(ui.get('[data-cycle-machines="' + ids.cycleDecember + '"]').innerHTML, new RegExp(ids.machine1));
    assert.doesNotMatch(ui.get('[data-cycle-machines="' + ids.cycleDecember + '"]').innerHTML, new RegExp(ids.machine3));
    ui.get('[data-cycle-rep="' + ids.cycleDecember + '"]').value = ids.repEmployee;
    ui.get('[data-cycle-note="' + ids.cycleDecember + '"]').value = 'Synthetic access notes';
    ui.get('[data-cycle-machines="' + ids.cycleDecember + '"]').selectedOptions = [
      { value: ids.machine1 }, { value: ids.machine2 }
    ];
    loseNextPublish = true;
    await ui.get('[data-cycle-publish="' + ids.cycleDecember + '"]').fire('click');
    const firstPublish = lastResponse;
    assert.match(ui.get('#cycle-status').innerHTML, /Synthetic response lost/);
    await ui.get('[data-cycle-publish="' + ids.cycleDecember + '"]').fire('click');
    assert.equal(lastResponse.duplicate, true);
    assert.equal(lastResponse.orderId, firstPublish.orderId);
    activePrincipal = secondPrincipal;
    try {
      await assert.rejects(() => apiRequest('/api/v3/admin/maintenance/cycles/' + ids.cycleDecember + '/areas', {
        method: 'POST', body: JSON.stringify({ operationId: randomUUID(), orderId: firstPublish.orderId,
          areaId: ids.area, repEmployeeId: ids.secondRepEmployee, machineIds: [ids.machine1] })
      }), (error) => error.code === 'FORBIDDEN');
    } finally { activePrincipal = principal; }
    assert.equal(firstPublish.createdCount, 2);
    assert.equal(firstPublish.reusedCount, 0);
    assert.equal(firstPublish.machineCount, 2);
    assert.equal(firstPublish.orderId, firstPublishActor.entityId);
    await assert.rejects(
      publishMaintenanceArea(db, adminActor(ids.adminUser), {
        cycleId: ids.cycleDecember, areaId: ids.area, repEmployeeId: ids.repEmployee, note: 'Synthetic access notes'
      }),
      (error) => error?.code === 'MAINTENANCE_ORDER_EXISTS'
    );

    await db.query("INSERT INTO reason_categories (id, code, label, status) VALUES ($1, 'ACCESS', 'Access', 'active')", [ids.reasonCategory]);
    await db.query("INSERT INTO reasons (id, category_id, code, status) VALUES ($1, $2, 'SITE_ACCESS', 'active')", [ids.reason, ids.reasonCategory]);
    await db.query("INSERT INTO reason_versions (id, reason_id, version, label, effective_at) VALUES ($1, $2, 1, 'Synthetic access reason', NOW() - INTERVAL '1 day')", [ids.reasonVersion, ids.reason]);
    await db.query("INSERT INTO action_types (id, code, label, status) VALUES ($1, 'REQUEST_PERMIT', 'Request permit', 'active')", [ids.actionType]);
    const firstCardId = (await db.query('SELECT id FROM maintenance_cards WHERE order_id=$1 ORDER BY machine_id LIMIT 1', [firstPublish.orderId])).rows[0].id;
    assert.equal((await listAssignedMaintenanceWork(db, repPrincipal)).items.length, 2);
    assert.equal((await listAssignedMaintenanceWork(db, { ...repPrincipal, userId: ids.secondRepUser })).items.length, 0);
    await assert.rejects(startMaintenanceVisit(db, repActor(ids.secondRepUser, ids.secondRepEmployee, randomUUID()), { cardId: firstCardId }),
      (error) => error.code === 'MAINTENANCE_ASSIGNMENT_REQUIRED');
    const visitId = randomUUID(), startOp = randomUUID(), startAt = new Date().toISOString();
    await assert.rejects(() => sync(secondPrincipal, 'maintenance.visit.start', 'visit', randomUUID(), { cardId: firstCardId }),
      (error) => error.code === 'MAINTENANCE_ASSIGNMENT_REQUIRED');
    await sync(repPrincipal, 'maintenance.visit.start', 'visit', visitId, { cardId: firstCardId }, startOp, startAt);
    await assert.rejects(() => sync(principal, 'maintenance.card.reopen', 'maintenance_card', firstCardId,
      { cardId: firstCardId, reason: 'Synthetic premature reopen' }),
      (error) => error.code === 'MAINTENANCE_CARD_NOT_REOPENABLE');
    assert.equal((await sync(repPrincipal, 'maintenance.visit.start', 'visit', visitId,
      { cardId: firstCardId }, startOp, startAt)).duplicate, true);
    const startedVisit = { visitId };
    await assert.rejects(
      startMaintenanceVisit(db, repActor(ids.repUser, ids.repEmployee, ids.repDevice), { cardId: firstCardId }),
      (error) => error?.code === 'VISIT_ALREADY_ACTIVE'
    );
    await assert.rejects(
      finishMaintenanceVisit(db, repActor(ids.repUser, ids.repEmployee, ids.repDevice, startedVisit.visitId), {
        visitId: startedVisit.visitId, outcome: 'completed', reasons: []
      }),
      (error) => error?.code === 'VISIT_REASON_REQUIRED'
    );
    await assert.rejects(
      finishMaintenanceVisit(db, repActor(ids.repUser, ids.repEmployee, ids.repDevice), {
        visitId: startedVisit.visitId, outcome: 'completed', reasons: [{ reasonVersionId: ids.reasonVersion }]
      }),
      (error) => error?.code === 'VISIT_ENTITY_MISMATCH'
    );
    const finishPayload = {
      visitId: startedVisit.visitId,
      outcome: 'no_access',
      permitRequired: true,
      reasons: [{ reasonVersionId: ids.reasonVersion, actionTypeId: ids.actionType }],
      publicReason: 'Entrance unavailable',
      privateNote: 'Arrange gate permit for next visit'
    };
    const finishOp = randomUUID(), finishAt = new Date().toISOString();
    await sync(repPrincipal, 'maintenance.visit.finish', 'visit', visitId, finishPayload, finishOp, finishAt);
    assert.equal((await sync(repPrincipal, 'maintenance.visit.finish', 'visit', visitId, finishPayload, finishOp, finishAt)).duplicate, true);
    assert.deepEqual((await db.query('SELECT status,permit_required FROM maintenance_cards WHERE id=$1', [firstCardId])).rows[0],
      { status: 'deferred', permit_required: true });
    assert.deepEqual((await db.query('SELECT outcome, public_reason, private_note FROM visits WHERE id=$1', [startedVisit.visitId])).rows[0], {
      outcome: 'no_access', public_reason: 'Entrance unavailable', private_note: 'Arrange gate permit for next visit'
    });
    const followUp = await db.query('SELECT source_month, due_month, follow_up_text, status FROM follow_ups WHERE source_visit_id=$1', [startedVisit.visitId]);
    assert.deepEqual(followUp.rows[0], {
      source_month: '2026-12', due_month: '2027-01', follow_up_text: 'Arrange gate permit for next visit', status: 'pending_admin'
    });
    const visitAudit = await db.query("SELECT after_data::text AS after_data FROM audit_log WHERE action='maintenance.visit.finished' AND entity_id=$1", [startedVisit.visitId]);
    assert.doesNotMatch(visitAudit.rows[0].after_data, /Arrange gate permit/);

    const secondVisitActor = repActor(ids.repUser, ids.repEmployee, ids.repDevice);
    const secondVisit = await startMaintenanceVisit(db, secondVisitActor, { cardId: firstCardId });
    assert.notEqual(secondVisit.visitId, startedVisit.visitId);
    const completedVisit = await finishMaintenanceVisit(db, repActor(ids.repUser, ids.repEmployee, ids.repDevice, secondVisit.visitId), {
      visitId: secondVisit.visitId,
      outcome: 'completed',
      reasons: [{ reasonVersionId: ids.reasonVersion }]
    });
    assert.equal(completedVisit.cardStatus, 'completed');
    assert.equal(completedVisit.permitRequired, false);
    const beforeReopen = (await getCommandCenterSummary(db, principal)).sources.maintenance.data;
    assert.deepEqual([beforeReopen.executionCompleted, beforeReopen.executionTotal, beforeReopen.executionPercent], [1, 2, 50]);
    ui.get('#cycles-reopen-card').fire('click');
    await ui.context.dialog.onSubmit({ cardId: firstCardId, reason: 'Synthetic review requested a new visit' });
    assert.equal((await db.query('SELECT status FROM maintenance_cards WHERE id=$1', [firstCardId])).rows[0].status, 'assigned');
    assert.equal((await db.query('SELECT status FROM maintenance_orders WHERE id=$1', [firstPublish.orderId])).rows[0].status, 'reopened');
    const afterReopen = (await getCommandCenterSummary(db, principal)).sources.maintenance.data;
    assert.deepEqual([afterReopen.executionCompleted, afterReopen.executionTotal, afterReopen.executionPercent], [0, 2, 0]);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM visits WHERE card_id=$1', [firstCardId])).rows[0].count, 2);

    const repeated = await publishMaintenanceArea(db, adminActor(ids.adminUser, firstPublish.orderId), {
      cycleId: ids.cycleDecember,
      areaId: ids.area,
      repEmployeeId: ids.repEmployee,
      note: 'Synthetic access notes'
    });
    assert.equal(repeated.orderId, firstPublish.orderId);
    assert.equal(repeated.duplicate, true);
    assert.equal(repeated.createdCount, 0);
    assert.equal(repeated.reusedCount, 2);

    const decemberMachine4 = randomUUID();
    await db.query(`
      INSERT INTO machines (id, client_id, site_id, code, status, effective_month, created_at, updated_at)
      VALUES ($1, $2, $3, 'ATM-D', 'active', '2026-12', NOW(), NOW())
    `, [decemberMachine4, ids.cibClient, ids.site]);
    const addedCurrentMonth = await publishMaintenanceArea(db, adminActor(ids.adminUser, firstPublish.orderId), {
      cycleId: ids.cycleDecember,
      areaId: ids.area,
      repEmployeeId: ids.repEmployee,
      note: 'Synthetic access notes'
    });
    assert.equal(addedCurrentMonth.createdCount, 1);
    assert.equal(addedCurrentMonth.reusedCount, 2);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM maintenance_cards')).rows[0].count, 3);

    await assert.rejects(
      publishMaintenanceArea(db, adminActor(ids.adminUser, firstPublish.orderId), {
        cycleId: ids.cycleDecember, areaId: ids.area, repEmployeeId: ids.secondRepEmployee, note: 'Changed rep'
      }),
      (error) => error?.code === 'MAINTENANCE_AREA_ALREADY_ASSIGNED'
    );
    await assert.rejects(
      publishMaintenanceArea(db, adminActor(ids.adminUser), {
        cycleId: ids.cycleDecember, areaId: ids.otherArea, repEmployeeId: ids.repEmployee, note: ''
      }),
      (error) => error?.code === 'MAINTENANCE_AREA_CLIENT_MISMATCH'
    );
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM maintenance_orders')).rows[0].count, 1);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM order_assignments WHERE unassigned_at IS NULL')).rows[0].count, 1);

    const januaryActor = adminActor(ids.adminUser, ids.cycleJanuary, 'maintenance_cycle');
    const januaryCycle = await createMonthlyMaintenanceCycle(db, januaryActor, { clientId: ids.cibClient, month: '2027-01' });
    assert.equal(januaryCycle.cycleId, ids.cycleJanuary);
    const januaryPublished = await publishMaintenanceArea(db, adminActor(ids.adminUser), {
      cycleId: ids.cycleJanuary, areaId: ids.area, repEmployeeId: ids.repEmployee, machineIds: [ids.machine1], note: 'January synthetic route'
    });
    assert.equal(januaryPublished.createdCount, 1);
    assert.equal(januaryPublished.machineCount, 1);
    const expanded = await publishMaintenanceArea(db, adminActor(ids.adminUser, januaryPublished.orderId), {
      cycleId: ids.cycleJanuary, areaId: ids.area, repEmployeeId: ids.repEmployee, note: 'January synthetic route'
    });
    assert.equal(expanded.createdCount, 3);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM maintenance_cycles')).rows[0].count, 2);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM maintenance_cards')).rows[0].count, 7);
  } finally {
    await db.close();
  }
});
