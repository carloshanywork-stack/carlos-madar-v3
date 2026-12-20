import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE_RE = /^[a-z][a-z0-9_]{1,63}$/;
const ACTION_MEANINGS = new Set(['observation', 'assessment', 'required_work', 'executed_work', 'blocker']);
const DEFAULT_UNITS = new Set(['piece', 'set']);

export const DEFAULT_REASON_CATEGORIES = Object.freeze([
  { id: '91000000-0000-4000-8000-000000000001', code: 'electrical_lighting', label: 'الإضاءة والكهرباء' },
  { id: '91000000-0000-4000-8000-000000000002', code: 'spotlights_transformers', label: 'الكشافات والمحولات' },
  { id: '91000000-0000-4000-8000-000000000003', code: 'decoration_structural', label: 'الزينة والهيكل' },
  { id: '91000000-0000-4000-8000-000000000004', code: 'awnings_supports', label: 'المظلات والدعامات' },
  { id: '91000000-0000-4000-8000-000000000005', code: 'kits_accessories', label: 'الأطقم والإكسسوارات' },
  { id: '91000000-0000-4000-8000-000000000006', code: 'permits_access', label: 'التصاريح والوصول' },
  { id: '91000000-0000-4000-8000-000000000007', code: 'general_observation', label: 'ملاحظات عامة' }
]);

export const DEFAULT_ACTION_TYPES = Object.freeze([
  { id: '92000000-0000-4000-8000-000000000001', code: 'installation', label: 'تركيب' },
  { id: '92000000-0000-4000-8000-000000000002', code: 'repair', label: 'إصلاح' },
  { id: '92000000-0000-4000-8000-000000000003', code: 'replacement_full', label: 'تغيير كامل' },
  { id: '92000000-0000-4000-8000-000000000004', code: 'replacement_partial', label: 'تغيير جزئي' },
  { id: '92000000-0000-4000-8000-000000000005', code: 'inspection_only', label: 'فحص فقط' }
]);

function requireAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !UUID_RE.test(principal.userId ?? '')
      || !Array.isArray(principal.permissionCodes) || !principal.permissionCodes.includes('maintenance.manage')) {
    throw new DomainError('MAINTENANCE_CATALOG_FORBIDDEN', 403, 'إدارة دليل الأعطال متاحة لأدمن الصيانة فقط.');
  }
}

function invalid(message, field) {
  throw new DomainError('MAINTENANCE_CATALOG_INVALID', 400, message, field ? { fieldNames: [field] } : undefined);
}

async function runInTx(db, callback) {
  if (typeof db.transaction === 'function') return db.transaction(callback);
  await db.query('BEGIN');
  try {
    const out = await callback(db);
    await db.query('COMMIT');
    return out;
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

export async function ensureMaintenanceCatalogSchema(db) {
  if (!db || typeof db.query !== 'function') throw new TypeError('database adapter requires query()');
  await runInTx(db, async (tx) => {
    await tx.query(`
      ALTER TABLE reasons
        ADD COLUMN IF NOT EXISTS action_meaning TEXT CHECK (action_meaning IN ('observation', 'assessment', 'required_work', 'executed_work', 'blocker')),
        ADD COLUMN IF NOT EXISTS is_countable BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS default_unit TEXT CHECK (default_unit IN ('piece', 'set'))
    `);
    await tx.query(`
      ALTER TABLE visit_reasons
        ADD COLUMN IF NOT EXISTS part_label TEXT CHECK (char_length(part_label) <= 200),
        ADD COLUMN IF NOT EXISTS detail_note TEXT,
        ADD COLUMN IF NOT EXISTS quantity NUMERIC(12,2) CHECK (quantity > 0),
        ADD COLUMN IF NOT EXISTS unit_snapshot TEXT,
        ADD COLUMN IF NOT EXISTS quantity_justification TEXT
    `);
    await tx.query(`
      ALTER TABLE card_reasons
        ADD COLUMN IF NOT EXISTS part_label TEXT CHECK (char_length(part_label) <= 200),
        ADD COLUMN IF NOT EXISTS detail_note TEXT,
        ADD COLUMN IF NOT EXISTS quantity NUMERIC(12,2) CHECK (quantity > 0),
        ADD COLUMN IF NOT EXISTS unit_snapshot TEXT,
        ADD COLUMN IF NOT EXISTS quantity_justification TEXT
    `);
    await tx.query(`
      ALTER TABLE file_links
        ADD COLUMN IF NOT EXISTS rotation_angle INTEGER NOT NULL DEFAULT 0 CHECK (rotation_angle IN (0, 90, 180, 270))
    `);
    for (const cat of DEFAULT_REASON_CATEGORIES) {
      await tx.query(
        `INSERT INTO reason_categories (id, code, label, status) VALUES ($1, $2, $3, 'active') ON CONFLICT (code) DO NOTHING`,
        [cat.id, cat.code, cat.label]
      );
    }
    for (const act of DEFAULT_ACTION_TYPES) {
      await tx.query(
        `INSERT INTO action_types (id, code, label, status) VALUES ($1, $2, $3, 'active') ON CONFLICT (code) DO NOTHING`,
        [act.id, act.code, act.label]
      );
    }
  });
}

export async function listMaintenanceCatalog(db, principal) {
  requireAdmin(principal);
  await ensureMaintenanceCatalogSchema(db);
  const [categories, reasons, actionTypes] = await Promise.all([
    db.query('SELECT id, code, label, status FROM reason_categories ORDER BY label, code'),
    db.query(`
      SELECT DISTINCT ON (r.id) r.id, r.category_id, rc.label AS category_label, r.code, r.status,
             r.action_meaning, r.is_countable, r.default_unit,
             rv.id AS current_version_id, rv.version AS current_version, rv.label
      FROM reasons r
      JOIN reason_categories rc ON rc.id = r.category_id
      LEFT JOIN reason_versions rv ON rv.reason_id = r.id
      ORDER BY r.id, rv.version DESC NULLS LAST
    `),
    db.query('SELECT id, code, label, status FROM action_types ORDER BY label, code')
  ]);
  return Object.freeze({
    categories: categories.rows,
    reasons: reasons.rows.sort((a, b) => String(a.label ?? a.code).localeCompare(String(b.label ?? b.code), 'ar')),
    actionTypes: actionTypes.rows
  });
}

export async function upsertReasonCategory(db, principal, input) {
  requireAdmin(principal);
  const code = typeof input?.code === 'string' ? input.code.trim() : '';
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  const status = input?.status === 'inactive' ? 'inactive' : 'active';
  if (!CODE_RE.test(code)) invalid('كود التصنيف يجب أن يبدأ بحرف إنجليزي صغير (2-64 حرفاً).', 'code');
  if (!label || label.length > 120) invalid('اسم التصنيف مطلوب (بحد أقصى 120 حرفاً).', 'label');
  const id = UUID_RE.test(input?.id ?? '') ? input.id : randomUUID();
  const result = await db.query(`
    INSERT INTO reason_categories (id, code, label, status)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, status = EXCLUDED.status
    RETURNING id, code, label, status
  `, [id, code, label, status]);
  return result.rows[0];
}

export async function upsertActionType(db, principal, input) {
  requireAdmin(principal);
  const code = typeof input?.code === 'string' ? input.code.trim() : '';
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  const status = input?.status === 'inactive' ? 'inactive' : 'active';
  if (!CODE_RE.test(code)) invalid('كود نوع الإجراء يجب أن يبدأ بحرف إنجليزي صغير (2-64 حرفاً).', 'code');
  if (!label || label.length > 120) invalid('اسم نوع الإجراء مطلوب (بحد أقصى 120 حرفاً).', 'label');
  const id = UUID_RE.test(input?.id ?? '') ? input.id : randomUUID();
  const result = await db.query(`
    INSERT INTO action_types (id, code, label, status)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, status = EXCLUDED.status
    RETURNING id, code, label, status
  `, [id, code, label, status]);
  return result.rows[0];
}

export async function saveReason(db, principal, input) {
  requireAdmin(principal);
  const categoryId = input?.categoryId;
  const code = typeof input?.code === 'string' ? input.code.trim() : '';
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  const status = input?.status === 'inactive' ? 'inactive' : 'active';
  const actionMeaning = input?.actionMeaning ?? null;
  const isCountable = input?.isCountable === true;
  const defaultUnit = input?.defaultUnit ?? null;

  if (!UUID_RE.test(categoryId ?? '')) invalid('التصنيف الرئيسي غير صالح.', 'categoryId');
  if (!CODE_RE.test(code)) invalid('كود السبب يجب أن يبدأ بحرف إنجليزي صغير.', 'code');
  if (!label || label.length > 200) invalid('اسم السبب مطلوب (بحد أقصى 200 حرف).', 'label');
  if (actionMeaning !== null && !ACTION_MEANINGS.has(actionMeaning)) invalid('دلالة السبب غير صالحة.', 'actionMeaning');
  if (defaultUnit !== null && !DEFAULT_UNITS.has(defaultUnit)) invalid('الوحدة الافتراضية لازم تكون piece أو set.', 'defaultUnit');
  if (isCountable && !defaultUnit) invalid('السبب الذي يحتاج كمية لازم يحدد وحدة (قطعة أو طقم).', 'defaultUnit');

  return runInTx(db, async (tx) => {
    const existing = UUID_RE.test(input?.id ?? '')
      ? (await tx.query('SELECT id FROM reasons WHERE id=$1 FOR UPDATE', [input.id])).rows[0]
      : (await tx.query('SELECT id FROM reasons WHERE code=$1 FOR UPDATE', [code])).rows[0];

    const reasonId = existing?.id ?? randomUUID();
    if (existing) {
      await tx.query(`
        UPDATE reasons SET category_id=$2, status=$3, action_meaning=$4, is_countable=$5, default_unit=$6
        WHERE id=$1
      `, [reasonId, categoryId, status, actionMeaning, isCountable, isCountable ? defaultUnit : null]);
    } else {
      await tx.query(`
        INSERT INTO reasons (id, category_id, code, status, action_meaning, is_countable, default_unit)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [reasonId, categoryId, code, status, actionMeaning, isCountable, isCountable ? defaultUnit : null]);
    }

    const latestVersion = (await tx.query(
      'SELECT id, version, label FROM reason_versions WHERE reason_id=$1 ORDER BY version DESC LIMIT 1',
      [reasonId]
    )).rows[0];

    let versionRow = latestVersion;
    if (!latestVersion || latestVersion.label !== label) {
      const nextVer = (latestVersion?.version ?? 0) + 1;
      const versionId = randomUUID();
      await tx.query(
        'INSERT INTO reason_versions (id, reason_id, version, label, effective_at) VALUES ($1, $2, $3, $4, NOW())',
        [versionId, reasonId, nextVer, label]
      );
      versionRow = { id: versionId, version: nextVer, label };
    }

    return Object.freeze({
      id: reasonId,
      categoryId,
      code,
      status,
      actionMeaning,
      isCountable,
      defaultUnit: isCountable ? defaultUnit : null,
      currentVersionId: versionRow.id,
      currentVersion: versionRow.version,
      label: versionRow.label
    });
  });
}

export async function saveCardReasons(db, principal, cardId, items) {
  requireAdmin(principal);
  if (!UUID_RE.test(cardId ?? '')) invalid('معرّف الكارت غير صالح.', 'cardId');
  if (!Array.isArray(items) || items.length > 50) invalid('قائمة أسباب الكارت غير صالحة.', 'items');

  return runInTx(db, async (tx) => {
    const cardRes = await tx.query('SELECT id FROM maintenance_cards WHERE id=$1 AND deleted_at IS NULL FOR SHARE', [cardId]);
    if (!cardRes.rows[0]) throw new DomainError('MAINTENANCE_CARD_NOT_FOUND', 404, 'كارت الصيانة غير موجود.');

    const previousRows = (await tx.query(
      'SELECT reason_version_id, quantity FROM card_reasons WHERE card_id=$1',
      [cardId]
    )).rows;
    const prevQuantityByReasonVersion = new Map(previousRows.map((r) => [r.reason_version_id, r.quantity === null ? null : Number(r.quantity)]));

    const normalized = [];
    for (const [index, item] of items.entries()) {
      const reasonVersionId = item?.reasonVersionId;
      const actionTypeId = item?.actionTypeId || null;
      const partLabel = typeof item?.partLabel === 'string' ? item.partLabel.trim() : '';
      const detailNote = typeof item?.detailNote === 'string' ? item.detailNote.trim() : '';
      const quantity = item?.quantity === undefined || item?.quantity === null || item?.quantity === ''
        ? null
        : Number(item.quantity);
      const unitSnapshot = typeof item?.unitSnapshot === 'string' && item.unitSnapshot.trim() ? item.unitSnapshot.trim() : null;
      const quantityJustification = typeof item?.quantityJustification === 'string' ? item.quantityJustification.trim() : '';

      if (!UUID_RE.test(reasonVersionId ?? '')) invalid('معرّف نسخة السبب غير صالح.', `items.${index}.reasonVersionId`);
      if (actionTypeId && !UUID_RE.test(actionTypeId)) invalid('نوع الإجراء غير صالح.', `items.${index}.actionTypeId`);
      if (partLabel.length > 200) invalid('الجزء أو المكوّن بحد أقصى 200 حرف.', `items.${index}.partLabel`);

      const reasonMeta = (await tx.query(`
        SELECT r.is_countable, r.default_unit, rv.label
        FROM reason_versions rv
        JOIN reasons r ON r.id = rv.reason_id
        WHERE rv.id = $1
      `, [reasonVersionId])).rows[0];
      if (!reasonMeta) invalid('السبب المختار غير موجود.', `items.${index}.reasonVersionId`);

      if (reasonMeta.is_countable) {
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new DomainError('CARD_REASON_QUANTITY_REQUIRED', 400, `السبب "${reasonMeta.label}" يتطلب كمية موجبة إجبارياً.`);
        }
      } else if (quantity !== null && (!Number.isFinite(quantity) || quantity <= 0)) {
        invalid('الكمية يجب أن تكون رقماً موجباً.', `items.${index}.quantity`);
      }

      const prevQty = prevQuantityByReasonVersion.get(reasonVersionId);
      if (prevQty !== undefined && prevQty !== null && quantity !== null && prevQty !== quantity) {
        if (!quantityJustification) {
          throw new DomainError('CARD_REASON_JUSTIFICATION_REQUIRED', 400, 'تعديل كمية محفوظة مسبقاً يتطلب تبرير التعديل.');
        }
        await tx.query(`
          INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
          VALUES ($1, $2, $3, $4, 'maintenance.card_reason.quantity_adjusted', 'maintenance_card', $5, NOW(), $6::jsonb, $7::jsonb)
        `, [
          randomUUID(), principal.userId, principal.deviceId ?? principal.userId, randomUUID(), cardId,
          JSON.stringify({ reasonVersionId, quantity: prevQty }),
          JSON.stringify({ reasonVersionId, quantity, justification: quantityJustification })
        ]);
      }

      normalized.push({
        reasonVersionId,
        actionTypeId,
        displayPosition: index,
        partLabel: partLabel || null,
        detailNote: detailNote || null,
        quantity,
        unitSnapshot: unitSnapshot || (reasonMeta.is_countable ? reasonMeta.default_unit : null),
        quantityJustification: quantityJustification || null
      });
    }

    await tx.query('DELETE FROM card_reasons WHERE card_id=$1', [cardId]);
    for (const row of normalized) {
      await tx.query(`
        INSERT INTO card_reasons (
          card_id, reason_version_id, action_type_id, display_position,
          part_label, detail_note, quantity, unit_snapshot, quantity_justification
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [
        cardId, row.reasonVersionId, row.actionTypeId, row.displayPosition,
        row.partLabel, row.detailNote, row.quantity, row.unitSnapshot, row.quantityJustification
      ]);
    }

    return Object.freeze({ cardId, savedCount: normalized.length, items: normalized });
  });
}

export async function saveCardPublicNote(db, principal, cardId, input) {
  requireAdmin(principal);
  if (!UUID_RE.test(cardId ?? '')) invalid('معرّف الكارت غير صالح.', 'cardId');
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('بيانات الملاحظة العامة غير صالحة.', 'publicNote');
  const raw = input.publicNote;
  if (raw !== null && raw !== undefined && typeof raw !== 'string') invalid('الملاحظة العامة يجب أن تكون نصاً.', 'publicNote');
  const publicNote = typeof raw === 'string' ? raw.trim() : '';
  if (publicNote.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(publicNote)) {
    invalid('الملاحظة العامة أطول من الحد المسموح أو تحتوي على رموز غير صالحة.', 'publicNote');
  }
  const baseVersion = input.baseVersion === undefined || input.baseVersion === null ? null : Number(input.baseVersion);
  if (baseVersion !== null && (!Number.isSafeInteger(baseVersion) || baseVersion < 1)) {
    invalid('نسخة الكارت غير صالحة.', 'baseVersion');
  }
  const operationId = UUID_RE.test(input.operationId ?? '') ? input.operationId : randomUUID();
  return runInTx(db, async (tx) => {
    const current = await tx.query(`
      SELECT id, order_id, machine_id, public_note, version
      FROM maintenance_cards WHERE id=$1 AND deleted_at IS NULL FOR UPDATE
    `, [cardId]);
    const card = current.rows[0];
    if (!card) throw new DomainError('MAINTENANCE_CARD_NOT_FOUND', 404, 'كارت الصيانة غير موجود.');
    if (baseVersion !== null && Number(card.version) !== baseVersion) {
      throw new DomainError('MAINTENANCE_CARD_VERSION_CONFLICT', 409, 'تم تعديل الكارت من جهة أخرى؛ حدّث البيانات وأعد المحاولة.');
    }
    const stored = publicNote || null;
    const updated = await tx.query(`
      UPDATE maintenance_cards
      SET public_note=$2, updated_at=NOW(), version=version+1
      WHERE id=$1
      RETURNING id, public_note, version, updated_at
    `, [cardId, stored]);
    await tx.query(`
      INSERT INTO audit_log (id, actor_id, device_id, operation_id, action, entity_type, entity_id, occurred_at, before_data, after_data)
      VALUES ($1, $2, $3, $4, 'maintenance.card.public_note.updated', 'maintenance_card', $5, NOW(), $6::jsonb, $7::jsonb)
    `, [
      randomUUID(), principal.userId, principal.deviceId ?? null, operationId, cardId,
      JSON.stringify({ publicNote: card.public_note ?? null }),
      JSON.stringify({ publicNote: stored })
    ]);
    return Object.freeze({
      cardId,
      publicNote: updated.rows[0].public_note ?? '',
      version: Number(updated.rows[0].version),
      updatedAt: updated.rows[0].updated_at
    });
  });
}
