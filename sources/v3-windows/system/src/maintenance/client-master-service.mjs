import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../core/api-errors.mjs';

const moduleDir = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(moduleDir, '../../db/migrations/002-clients-master.sql');
const MIGRATION_VERSION = '002-clients-master';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EXT_ARABIC_INDIC = '۰۱۲۳۴۵۶۷۸۹';

function toAsciiDigits(raw) {
  let out = '';
  for (const ch of String(raw ?? '')) {
    const i1 = ARABIC_INDIC.indexOf(ch);
    if (i1 >= 0) { out += String(i1); continue; }
    const i2 = EXT_ARABIC_INDIC.indexOf(ch);
    if (i2 >= 0) { out += String(i2); continue; }
    out += ch;
  }
  return out;
}

/**
 * Normalize Egyptian phone numbers to canonical form for DB uniqueness:
 *  - Mobile (010/011/012/015 + 8 digits): 201XXXXXXXXX (12 digits)
 *  - +20 / 0020 / 20 prefixes and separators/Arabic digits collapsed cleanly.
 *  - Landlines or other Egyptian numbers keep stripped digits with leading 20 if applicable.
 */
export function normalizeEgyptianPhone(raw) {
  if (typeof raw !== 'string') return null;
  const ascii = toAsciiDigits(raw).trim();
  if (!ascii) return null;
  let digits = ascii.replace(/\D+/g, '');
  if (!digits) return null;
  if (digits.startsWith('0020')) digits = digits.slice(2);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  // 010/011/012/015 local 11-digit mobile -> 201XXXXXXXXX
  if (/^01[0125]\d{8}$/.test(digits)) return `20${digits.slice(1)}`;
  // 10-digit missing leading 0 (e.g. 1012345678)
  if (/^1[0125]\d{8}$/.test(digits)) return `20${digits}`;
  // Already 201XXXXXXXXX
  if (/^201[0125]\d{8}$/.test(digits)) return digits;
  // Egyptian landline starting with 0 (8-10 digits)
  if (/^0[2-9]\d{7,8}$/.test(digits)) return `20${digits.slice(1)}`;
  // Fallback for valid phone length (7..15 digits)
  if (digits.length >= 7 && digits.length <= 15) return digits;
  return null;
}

function assertAuthenticated(principal) {
  if (!principal?.userId) throw new DomainError('UNAUTHENTICATED', 401, 'سجّل الدخول الأول.');
}

function assertClientManager(principal) {
  assertAuthenticated(principal);
  const perms = new Set(principal.permissionCodes ?? principal.permissions ?? []);
  if (principal.role !== 'admin' || (!perms.has('directory.manage') && !perms.has('finance.manage') && !perms.has('users.manage'))) {
    throw new DomainError('FORBIDDEN', 403, 'إدارة بيانات العملاء متاحة للمالك المخوّل فقط.');
  }
}

function hasPerm(principal, code) {
  const perms = new Set(principal?.permissionCodes ?? principal?.permissions ?? []);
  return perms.has(code);
}

// The normalized-phone unique index protects new numbers; legacy primary
// numbers may predate that table and must also participate in the check.
export async function assertClientPhoneAvailable(tx, normalizedPhone, clientId=null) {
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`client-phone:${normalizedPhone}`]);
  const existing=(await tx.query('SELECT client_id FROM client_phones WHERE normalized_phone=$1',[normalizedPhone])).rows[0];
  if(existing&&existing.client_id!==clientId) throw new DomainError('CLIENT_PHONE_EXISTS',409,'الرقم مسجل لعميل آخر بالفعل.');
  const legacy=(await tx.query('SELECT id,phone FROM clients WHERE phone IS NOT NULL AND deleted_at IS NULL')).rows;
  if(legacy.some(c=>c.id!==clientId&&normalizeEgyptianPhone(c.phone)===normalizedPhone))
    throw new DomainError('CLIENT_PHONE_EXISTS',409,'الرقم مسجل لعميل آخر بالفعل.');
}

async function execSql(client, sql) {
  if (typeof client.exec === 'function') return client.exec(sql);
  return client.query(sql);
}

const ensuredPools = new WeakSet();
const ensurePromises = new WeakMap();

export async function ensureClientMasterSchema(db) {
  if (ensuredPools.has(db)) return;
  if (ensurePromises.has(db)) return ensurePromises.get(db);
  const promise = (async () => {
    const sql = await readFile(migrationPath, 'utf8');
    const run = async (client) => {
      const exists = await client.query(`SELECT to_regclass('public.client_phones') AS t1, to_regclass('public.client_branches') AS t2, to_regclass('public.schema_migrations') AS t3`);
      const row = exists.rows[0] ?? {};
      if (!row.t1 || !row.t2 || !row.t3) {
        await execSql(client, sql);
      }
      await client.query(
        `INSERT INTO schema_migrations (version, description) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING`,
        [MIGRATION_VERSION, 'Stage 04 client normalized phones and unlimited branches']
      );
    };
    if (typeof db.transaction === 'function') {
      await db.transaction(run);
    } else {
      await run(db);
    }
    ensuredPools.add(db);
  })();
  ensurePromises.set(db, promise);
  try {
    await promise;
  } finally {
    ensurePromises.delete(db);
  }
}

function makeClientCode(normalizedPhone) {
  const tail = normalizedPhone.slice(-6);
  const rand = randomUUID().replaceAll('-', '').slice(0, 4).toUpperCase();
  return `CL-${tail}-${rand}`;
}

export async function quickCreateClient(db, principal, input = {}) {
  assertClientManager(principal);
  await ensureClientMasterSchema(db);
  const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  const rawPhone = typeof input.phone === 'string' ? input.phone.trim() : '';
  const normalizedPhone = normalizeEgyptianPhone(rawPhone);
  if (!name || name.length > 200) {
    throw new DomainError('INVALID_CLIENT_NAME', 400, 'اسم العميل مطلوب.');
  }
  if (!normalizedPhone) {
    throw new DomainError('INVALID_CLIENT_PHONE', 400, 'رقم الموبايل مطلوب بصيغة مصرية صحيحة.');
  }
  const extraPhones = Array.isArray(input.extraPhones) ? input.extraPhones : [];
  const normalizedExtras = [];
  const seenPhones = new Set([normalizedPhone]);
  for (const entry of extraPhones) {
    const pRaw = typeof entry === 'string' ? entry.trim() : String(entry?.phone ?? '').trim();
    const label = typeof entry === 'object' && entry?.label ? String(entry.label).trim().slice(0, 80) : null;
    if (!pRaw) continue;
    const pNorm = normalizeEgyptianPhone(pRaw);
    if (!pNorm) throw new DomainError('INVALID_CLIENT_PHONE', 400, `رقم إضافي غير صالح: ${pRaw}`);
    if (seenPhones.has(pNorm)) continue;
    seenPhones.add(pNorm);
    normalizedExtras.push({ rawPhone: pRaw, normalizedPhone: pNorm, label });
  }

  const branches = Array.isArray(input.branches) ? input.branches : [];
  const clientCode = (typeof input.clientCode === 'string' && input.clientCode.trim()
    ? input.clientCode.trim().toUpperCase()
    : makeClientCode(normalizedPhone));
  const address = typeof input.address === 'string' && input.address.trim() ? input.address.trim().slice(0, 500) : null;
  const notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim().slice(0, 2000) : null;
  const clientId = UUID_RE.test(input.id ?? '') ? input.id : randomUUID();

  return db.transaction(async (tx) => {
    // Advisory lock per normalized phone prevents race conditions across concurrent requests
    for(const phone of [...seenPhones].sort()) await assertClientPhoneAvailable(tx,phone);
    try {
      await tx.query(`
        INSERT INTO clients (id, client_code, name, phone, address, notes, status, created_at, updated_at, version)
        VALUES ($1, $2, $3, $4, $5, $6, 'active', NOW(), NOW(), 1)
      `, [clientId, clientCode, name, rawPhone, address, notes]);
    } catch (error) {
      if (error?.code === '23505') throw new DomainError('CLIENT_CODE_EXISTS', 409, 'كود العميل مستخدم بالفعل.');
      throw error;
    }
    try {
      await tx.query(`
        INSERT INTO client_phones (id, client_id, raw_phone, normalized_phone, label, is_primary, created_by)
        VALUES ($1, $2, $3, $4, 'أساسي', TRUE, $5)
      `, [randomUUID(), clientId, rawPhone, normalizedPhone, principal.userId]);
      for (const extra of normalizedExtras) {
        await tx.query(`
          INSERT INTO client_phones (id, client_id, raw_phone, normalized_phone, label, is_primary, created_by)
          VALUES ($1, $2, $3, $4, $5, FALSE, $6)
        `, [randomUUID(), clientId, extra.rawPhone, extra.normalizedPhone, extra.label, principal.userId]);
      }
    } catch (error) {
      if (error?.code === '23505') {
        throw new DomainError('CLIENT_PHONE_EXISTS', 409, 'رقم الموبايل ده مسجل لعميل آخر بالفعل.');
      }
      throw error;
    }

    const insertedBranches = [];
    for (const br of branches) {
      const bLabel = typeof br?.label === 'string' ? br.label.trim().slice(0, 120) : '';
      const bAddr = typeof br?.address === 'string' ? br.address.trim().slice(0, 500) : '';
      if (!bLabel || !bAddr) continue;
      const bId = randomUUID();
      await tx.query(`
        INSERT INTO client_branches (id, client_id, label, address, notes, active, created_by)
        VALUES ($1, $2, $3, $4, $5, TRUE, $6)
      `, [bId, clientId, bLabel, bAddr, br?.notes ? String(br.notes).trim().slice(0, 500) : null, principal.userId]);
      insertedBranches.push({ id: bId, label: bLabel, address: bAddr });
    }

    return Object.freeze({
      id: clientId,
      clientCode,
      name,
      phone: rawPhone,
      normalizedPhone,
      extraPhones: normalizedExtras,
      branches: insertedBranches
    });
  });
}

export async function addClientPhone(db, principal, clientId, input = {}) {
  assertClientManager(principal);
  await ensureClientMasterSchema(db);
  if (!UUID_RE.test(clientId ?? '')) throw new DomainError('INVALID_CLIENT_ID', 400, 'معرّف العميل غير صالح.');
  const rawPhone = typeof input.phone === 'string' ? input.phone.trim() : '';
  const normalizedPhone = normalizeEgyptianPhone(rawPhone);
  if (!normalizedPhone) throw new DomainError('INVALID_CLIENT_PHONE', 400, 'رقم الموبايل غير صالح.');
  const label = typeof input.label === 'string' && input.label.trim() ? input.label.trim().slice(0, 80) : null;

  return db.transaction(async (tx) => {
    await assertClientPhoneAvailable(tx,normalizedPhone,clientId);
    const c = await tx.query('SELECT id FROM clients WHERE id=$1 AND deleted_at IS NULL', [clientId]);
    if (!c.rows[0]) throw new DomainError('CLIENT_NOT_FOUND', 404, 'العميل غير موجود.');
    const id = randomUUID();
    try {
      await tx.query(`
        INSERT INTO client_phones (id, client_id, raw_phone, normalized_phone, label, is_primary, created_by)
        VALUES ($1, $2, $3, $4, $5, FALSE, $6)
      `, [id, clientId, rawPhone, normalizedPhone, label, principal.userId]);
    } catch (error) {
      if (error?.code === '23505') {
        throw new DomainError('CLIENT_PHONE_EXISTS', 409, 'الرقم ده مسجل بالفعل لعميل (أساسي أو إضافي).');
      }
      throw error;
    }
    return Object.freeze({ id, clientId, rawPhone, normalizedPhone, label, isPrimary: false });
  });
}

export async function changeClientPrimaryPhone(db,principal,clientId,input={}) {
  assertClientManager(principal);await ensureClientMasterSchema(db);
  const phone=typeof input.phone==='string'?input.phone.trim():'', normalized=normalizeEgyptianPhone(phone);
  const reason=typeof input.reason==='string'?input.reason.trim():'';
  if(!UUID_RE.test(clientId??'')||!normalized||reason.length<3||reason.length>500)
    throw new DomainError('CLIENT_PHONE_INVALID',400,'حدد الرقم الجديد وسبب التغيير.');
  return db.transaction(async tx=>{
    const client=(await tx.query('SELECT id,phone,version FROM clients WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[clientId])).rows[0];
    if(!client) throw new DomainError('CLIENT_NOT_FOUND',404,'العميل غير موجود.');
    if(!Number.isSafeInteger(input.expectedVersion)||Number(client.version)!==input.expectedVersion)
      throw new DomainError('CLIENT_VERSION_CONFLICT',409,'بيانات العميل اتغيرت. حدّث الملف.');
    await assertClientPhoneAvailable(tx,normalized,clientId);
    const old=normalizeEgyptianPhone(client.phone);
    if(old===normalized) return {status:'unchanged',version:Number(client.version)};
    if(old) await tx.query(`INSERT INTO client_phones(id,client_id,raw_phone,normalized_phone,label,is_primary,created_by)
      VALUES ($1,$2,$3,$4,'سابق',FALSE,$5) ON CONFLICT(normalized_phone) DO NOTHING`,[randomUUID(),clientId,client.phone,old,principal.userId]);
    await tx.query('UPDATE client_phones SET is_primary=FALSE WHERE client_id=$1',[clientId]);
    await tx.query(`INSERT INTO client_phones(id,client_id,raw_phone,normalized_phone,label,is_primary,created_by)
      VALUES ($1,$2,$3,$4,'أساسي',TRUE,$5) ON CONFLICT(normalized_phone) DO UPDATE SET is_primary=TRUE,raw_phone=EXCLUDED.raw_phone`,
      [randomUUID(),clientId,phone,normalized,principal.userId]);
    const version=(await tx.query('UPDATE clients SET phone=$2,version=version+1,updated_at=NOW() WHERE id=$1 RETURNING version',[clientId,phone])).rows[0].version;
    await tx.query(`INSERT INTO audit_log(id,actor_id,operation_id,action,entity_type,entity_id,occurred_at,before_data,after_data)
      VALUES ($1,$2,$3,'client.phone.changed','client',$4,NOW(),$5::jsonb,$6::jsonb)`,
      [randomUUID(),principal.userId,randomUUID(),clientId,JSON.stringify({phone:client.phone}),JSON.stringify({phone,reason,version})]);
    return {status:'changed',version:Number(version)};
  });
}

export async function addClientBranch(db, principal, clientId, input = {}) {
  assertClientManager(principal);
  await ensureClientMasterSchema(db);
  if (!UUID_RE.test(clientId ?? '')) throw new DomainError('INVALID_CLIENT_ID', 400, 'معرّف العميل غير صالح.');
  const label = typeof input.label === 'string' ? input.label.trim().slice(0, 120) : '';
  const address = typeof input.address === 'string' ? input.address.trim().slice(0, 500) : '';
  const notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim().slice(0, 500) : null;
  if (!label || !address) throw new DomainError('INVALID_BRANCH', 400, 'اسم الفرع والعنوان مطلوبان.');

  const c = await db.query('SELECT id FROM clients WHERE id=$1 AND deleted_at IS NULL', [clientId]);
  if (!c.rows[0]) throw new DomainError('CLIENT_NOT_FOUND', 404, 'العميل غير موجود.');
  const id = randomUUID();
  const res = await db.query(`
    INSERT INTO client_branches (id, client_id, label, address, notes, active, created_by)
    VALUES ($1, $2, $3, $4, $5, TRUE, $6)
    RETURNING id, client_id, label, address, notes, active, created_at, updated_at
  `, [id, clientId, label, address, notes, principal.userId]);
  return Object.freeze(res.rows[0]);
}

export async function getClientUnifiedProfile(db, principal, clientId) {
  assertClientManager(principal);
  await ensureClientMasterSchema(db);
  if (!UUID_RE.test(clientId ?? '')) throw new DomainError('INVALID_CLIENT_ID', 400, 'معرّف العميل غير صالح.');
  const canFinance = hasPerm(principal, 'finance.manage') || hasPerm(principal, 'users.manage');

  const clientRes = await db.query(`
    SELECT id, client_code, name, name_ar, name_en, contact_name, phone, email, address, notes, status, version, created_at, updated_at
    FROM clients WHERE id = $1 AND deleted_at IS NULL
  `, [clientId]);
  const client = clientRes.rows[0];
  if (!client) throw new DomainError('CLIENT_NOT_FOUND', 404, 'العميل غير موجود.');

  const [phonesRes, branchesRes, quotesRes, maintenanceRes, financeData] = await Promise.all([
    db.query(`SELECT id, raw_phone, normalized_phone, label, is_primary, created_at FROM client_phones WHERE client_id=$1 ORDER BY is_primary DESC, created_at ASC`, [clientId]),
    db.query(`SELECT id, label, address, notes, active, created_at, updated_at FROM client_branches WHERE client_id=$1 ORDER BY active DESC, created_at ASC`, [clientId]),
    db.query(`SELECT id, display_number, status, created_at FROM quotations WHERE client_id=$1 ORDER BY created_at DESC LIMIT 50`, [clientId]),
    db.query(`
      SELECT mc.id, mc.month, mc.status,
             (SELECT COUNT(*)::int FROM maintenance_orders mo WHERE mo.cycle_id = mc.id) AS order_count
      FROM maintenance_cycles mc
      WHERE mc.client_id = $1
      ORDER BY mc.month DESC LIMIT 24
    `, [clientId]),
    canFinance ? (async () => {
      const invRes = await db.query(`
        SELECT i.id, i.document_number, i.status, i.total_piasters, i.due_date, i.issued_at,
               COALESCE((
                 SELECT SUM(pa.amount_piasters)::bigint
                 FROM effective_payment_allocations pa
                 JOIN payments p ON p.id = pa.payment_id AND p.status = 'posted'
                 WHERE pa.invoice_id = i.id
               ), 0)::bigint AS paid_piasters
        FROM invoices i
        WHERE i.client_id = $1 AND i.deleted_at IS NULL
        ORDER BY i.created_at DESC LIMIT 50
      `, [clientId]);
      const payRes = await db.query(`
        SELECT id, method, amount_piasters, received_at, status
        FROM payments WHERE client_id = $1 ORDER BY received_at DESC LIMIT 50
      `, [clientId]);
      let outstandingPiasters = 0;
      for (const inv of invRes.rows) {
        if (['cancelled', 'reversed'].includes(inv.status)) continue;
        outstandingPiasters += Math.max(0, Number(inv.total_piasters) - Number(inv.paid_piasters));
      }
      return {
        invoices: invRes.rows,
        payments: payRes.rows,
        outstandingPiasters,
        balanceAlert: outstandingPiasters > 0 ? {
          hasBalance: true,
          outstandingPiasters,
          blocksNewOrder: false,
          message: 'يوجد رصيد مستحق على العميل — تنبيه للمراجعة فقط دون تعطيل الطلب.'
        } : { hasBalance: false, outstandingPiasters: 0, blocksNewOrder: false, message: null }
      };
    })() : Promise.resolve(null)
  ]);

  return Object.freeze({
    client,
    phones: phonesRes.rows,
    branches: branchesRes.rows,
    quotations: quotesRes.rows,
    maintenanceCycles: maintenanceRes.rows,
    finance: financeData
  });
}

/**
 * Read-only review of legacy duplicate phone numbers in `clients.phone`.
 * Never merges or modifies any client records automatically.
 */
export async function reviewDuplicateLegacyPhones(db, principal) {
  assertClientManager(principal);
  const res = await db.query(`
    SELECT id, client_code, name, phone, status, created_at
    FROM clients
    WHERE deleted_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> ''
    ORDER BY created_at ASC
  `);
  const groups = new Map();
  for (const row of res.rows) {
    const norm = normalizeEgyptianPhone(row.phone);
    if (!norm) continue;
    if (!groups.has(norm)) groups.set(norm, []);
    groups.get(norm).push(row);
  }
  const duplicates = [];
  for (const [normalizedPhone, clients] of groups.entries()) {
    if (clients.length > 1) {
      duplicates.push({ normalizedPhone, count: clients.length, clients, autoMerged: false });
    }
  }
  return Object.freeze({ duplicates, totalGroups: duplicates.length, autoMergeAllowed: false });
}

/**
 * D063 / D064: Explicit administrator-authorized merge of two duplicate clients.
 * Preserves all historical documents, phones, branches, invoices, payments,
 * quotations, maintenance cycles, and records an immutable audit trail entry.
 * Soft-deletes the source duplicate client (never hard-deletes).
 */
export async function mergeClients(db, principal, targetClientId, input = {}) {
  assertClientManager(principal);
  await ensureClientMasterSchema(db);
  const sourceClientId = typeof input.sourceClientId === 'string' ? input.sourceClientId.trim() : '';
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!UUID_RE.test(targetClientId ?? '') || !UUID_RE.test(sourceClientId)) {
    throw new DomainError('INVALID_CLIENT_ID', 400, 'معرّفات العملاء المطلوب دمجها غير صالحة.');
  }
  if (targetClientId === sourceClientId) {
    throw new DomainError('CLIENT_MERGE_SAME', 400, 'لا يمكن دمج العميل مع نفسه.');
  }
  if (reason.length < 3 || reason.length > 500) {
    throw new DomainError('CLIENT_MERGE_REASON_REQUIRED', 400, 'سبب دمج العميلين مطلوب (3 أحرف على الأقل).');
  }
  if(input.confirmed!==true) throw new DomainError('CLIENT_MERGE_APPROVAL_REQUIRED',409,'أكد موافقتك على دمج العميلين.');

  return db.transaction(async (tx) => {
    const orderedIds = [targetClientId, sourceClientId].sort();
    const locked = await tx.query(
      `SELECT id, client_code, name, phone, deleted_at, version FROM clients WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
      [orderedIds]
    );
    const target = locked.rows.find((r) => r.id === targetClientId);
    const source = locked.rows.find((r) => r.id === sourceClientId);
    if (!target || target.deleted_at) throw new DomainError('CLIENT_NOT_FOUND', 404, 'العميل الأساسي غير موجود أو محذوف.');
    if (!source || source.deleted_at) throw new DomainError('CLIENT_NOT_FOUND', 404, 'العميل المكرر غير موجود أو تم دمجه بالفعل.');
    const collisions=(await tx.query(`SELECT 'area' AS kind,a.normalized_name AS label,a.id AS "sourceId",b.id AS "targetId"
      FROM areas a JOIN areas b ON b.normalized_name=a.normalized_name AND b.client_id=$1 AND b.deleted_at IS NULL
      WHERE a.client_id=$2 AND a.deleted_at IS NULL
      UNION ALL SELECT 'branch',a.label,a.id,b.id FROM client_branches a JOIN client_branches b
        ON b.client_id=$1 AND b.active AND (lower(trim(b.label))=lower(trim(a.label)) OR lower(trim(b.address))=lower(trim(a.address)))
        WHERE a.client_id=$2 AND a.active
      UNION ALL SELECT 'maintenance_cycle',a.month,a.id,b.id FROM maintenance_cycles a
        JOIN maintenance_cycles b ON b.month=a.month AND b.client_id=$1 WHERE a.client_id=$2
      UNION ALL SELECT 'machine',a.code,a.id,b.id FROM machines a JOIN machines b ON b.code=a.code
        AND b.client_id=$1 AND b.deleted_at IS NULL AND b.status='active'
        WHERE a.client_id=$2 AND a.deleted_at IS NULL AND a.status='active'
      UNION ALL SELECT 'report',a.month||' '||a.report_kind||' v'||a.version,a.id,b.id FROM report_versions a
        JOIN report_versions b ON b.client_id=$1 AND b.month=a.month AND b.report_kind=a.report_kind AND b.version=a.version
        WHERE a.client_id=$2
      UNION ALL SELECT 'revenue',a.month,a.id,b.id FROM maintenance_revenues a
        JOIN maintenance_revenues b ON b.client_id=$1 AND b.month=a.month WHERE a.client_id=$2`,
      [targetClientId,sourceClientId])).rows;
    const phones=(await tx.query('SELECT client_id,raw_phone,normalized_phone FROM client_phones WHERE client_id=ANY($1::uuid[])',
      [orderedIds])).rows;
    const relevant=new Set([...phones.map(p=>p.normalized_phone),normalizeEgyptianPhone(target.phone),normalizeEgyptianPhone(source.phone)].filter(Boolean));
    for(const phone of [...relevant].sort()) await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['client-phone:'+phone]);
    const thirdParties=(await tx.query(`SELECT id,phone FROM clients WHERE deleted_at IS NULL AND id<>ALL($1::uuid[])
      UNION ALL SELECT c.id,p.raw_phone AS phone FROM client_phones p JOIN clients c ON c.id=p.client_id
        WHERE c.deleted_at IS NULL AND c.id<>ALL($1::uuid[])`,[orderedIds])).rows;
    for(const p of thirdParties) if(relevant.has(normalizeEgyptianPhone(p.phone)))
      collisions.push({kind:'phone',label:normalizeEgyptianPhone(p.phone),sourceId:null,targetId:p.id});
    if(collisions.length) throw new DomainError('CLIENT_MERGE_CONFLICT',409,
      'الدمج متوقف لحين مراجعة التعارضات. لم تتغير بيانات العميلين.',{mergeConflicts:collisions});

    // Transfer related records without deleting history
    const counts = {};
    const transfer = async (table, col = 'client_id', extraSet = '') => {
      const reg = await tx.query(
        `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2 LIMIT 1`,
        [table, col]
      );
      if (!reg.rows[0]) { counts[table] = 0; return; }
      const res = await tx.query(
        `UPDATE ${table} SET ${col} = $1${extraSet} WHERE ${col} = $2`,
        [targetClientId, sourceClientId]
      );
      counts[table] = res.rowCount ?? 0;
    };

    for(const [client,primary] of [[target,true],[source,false]]) {
      const normalized=normalizeEgyptianPhone(client.phone);
      if(normalized) {
        const existing=(await tx.query('SELECT client_id FROM client_phones WHERE normalized_phone=$1',[normalized])).rows[0];
        if(existing&&![targetClientId,sourceClientId].includes(existing.client_id))
          throw new DomainError('CLIENT_PHONE_EXISTS',409,'الرقم مرتبط بعميل ثالث؛ راجع التكرار قبل الدمج.');
        if(!existing) await tx.query(`INSERT INTO client_phones(id,client_id,raw_phone,normalized_phone,label,is_primary,created_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7)`,[randomUUID(),client.id,client.phone,normalized,primary?'أساسي':'سابق',primary,principal.userId]);
      }
    }
    await transfer('client_phones', 'client_id', ', is_primary = FALSE');
    await transfer('client_branches');
    await transfer('client_code_aliases');
    await transfer('quotations');
    await transfer('quote_versions');
    await transfer('invoices');
    await transfer('payments');
    await transfer('maintenance_cycles');
    await transfer('maintenance_unmatched_folders');
    await transfer('report_versions');
    await transfer('maintenance_revenues');
    await transfer('areas');
    await transfer('machines');
    await transfer('refund_obligations');
    const primary=normalizeEgyptianPhone(target.phone);
    if(primary) {
      await tx.query('UPDATE client_phones SET is_primary=FALSE WHERE client_id=$1',[targetClientId]);
      await tx.query('UPDATE client_phones SET is_primary=TRUE WHERE client_id=$1 AND normalized_phone=$2',[targetClientId,primary]);
    }

    const mergeNote = `تم دمج العميل المكرر ${source.client_code} (${source.name}) بواسطة ${principal.login || principal.userId}: ${reason}`;
    await tx.query(
      `UPDATE clients SET version = version + 1, updated_at = NOW(), notes = CASE WHEN COALESCE(notes,'') = '' THEN $2 ELSE notes || E'\n' || $2 END WHERE id = $1`,
      [targetClientId, mergeNote]
    );
    await tx.query(
      `UPDATE clients SET status = 'inactive', deleted_at = NOW(), version = version + 1, updated_at = NOW(), notes = CASE WHEN COALESCE(notes,'') = '' THEN $2 ELSE notes || E'\n' || $2 END WHERE id = $1`,
      [sourceClientId, `تم الدمج داخل العميل ${target.client_code} (${targetClientId}): ${reason}`]
    );

    const opId = input.operationId && UUID_RE.test(input.operationId) ? input.operationId : randomUUID();
    await tx.query(
      `INSERT INTO audit_log (id, actor_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
       VALUES ($1,$2,$3,'client.merged','client',$4,NOW(),$5::jsonb,$6::jsonb)`,
      [
        randomUUID(), principal.userId, opId, targetClientId,
        JSON.stringify({ sourceClientId, sourceCode: source.client_code, sourcePhone: source.phone }),
        JSON.stringify({ targetClientId, targetCode: target.client_code, reason, transferred: counts })
      ]
    );

    return Object.freeze({
      status: 'merged',
      targetClientId,
      sourceClientId,
      reason,
      transferred: Object.freeze(counts)
    });
  });
}

/**
 * D063 / D064: Read complete phone history & merge audit trail for a client.
 * Never exposes deleted unrelated clients; preserves prior phone numbers across merges.
 */
export async function listClientPhoneHistory(db, principal, clientId) {
  assertClientManager(principal);
  await ensureClientMasterSchema(db);
  if (!UUID_RE.test(clientId ?? '')) throw new DomainError('INVALID_CLIENT_ID', 400, 'معرّف العميل غير صالح.');
  const clientRes = await db.query(
    `SELECT id, client_code, name, phone, deleted_at FROM clients WHERE id = $1`,
    [clientId]
  );
  if (!clientRes.rows[0]) throw new DomainError('CLIENT_NOT_FOUND', 404, 'العميل غير موجود.');
  const phonesRes = await db.query(
    `SELECT id, raw_phone, normalized_phone, label, is_primary, created_by, created_at
     FROM client_phones
     WHERE client_id = $1
     ORDER BY is_primary DESC, created_at ASC`,
    [clientId]
  );
  const mergesRes = await db.query(
    `SELECT id, actor_id, occurred_at, before_data, after_data
     FROM audit_log
     WHERE action IN ('client.merged','client.phone.changed') AND entity_id = $1
     ORDER BY occurred_at DESC
     LIMIT 50`,
    [clientId]
  );
  return Object.freeze({
    client: clientRes.rows[0],
    phones: phonesRes.rows,
    mergeHistory: mergesRes.rows
  });
}
