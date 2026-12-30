import { randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$/;

function requireWorkshopAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !UUID_RE.test(principal.userId ?? '')
      || !Array.isArray(principal.permissionCodes)
      || !(principal.permissionCodes.includes('workshop.production') || principal.permissionCodes.includes('finance.manage') || principal.permissionCodes.includes('users.manage'))) {
    throw new DomainError('JOB_TEMPLATE_FORBIDDEN', 403, 'إدارة قوالب الشغل متاحة للإدارة فقط.');
  }
}

export async function listJobTemplates(db, principal, { includeInactive = false } = {}) {
  requireWorkshopAdmin(principal);
  const res = await db.query(`
    SELECT id, code, name, category, default_complexity, spec_json, active, created_at, updated_at
    FROM job_templates
    WHERE ($1::boolean = TRUE OR active = TRUE)
    ORDER BY name ASC, code ASC
    LIMIT 100
  `, [Boolean(includeInactive)]);
  return Object.freeze({
    templates: res.rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      category: r.category,
      defaultComplexity: r.default_complexity,
      spec: r.spec_json ?? {},
      active: r.active,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString()
    }))
  });
}

export async function saveJobTemplate(db, principal, input) {
  requireWorkshopAdmin(principal);
  const code = typeof input?.code === 'string' ? input.code.trim() : '';
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const category = typeof input?.category === 'string' ? input.category.trim().slice(0, 60) : 'general';
  const defaultComplexity = input?.defaultComplexity === 'large_or_difficult' ? 'large_or_difficult' : 'standard';
  const active = input?.active !== false;
  const spec = input?.spec && typeof input.spec === 'object' && !Array.isArray(input.spec) ? input.spec : {};

  if (!CODE_RE.test(code)) throw new DomainError('JOB_TEMPLATE_INVALID', 400, 'كود قالب الشغل غير صالح.');
  if (!name || name.length > 140) throw new DomainError('JOB_TEMPLATE_INVALID', 400, 'اسم قالب الشغل مطلوب (بحد أقصى 140 حرفاً).');

  const id = UUID_RE.test(input?.id ?? '') ? input.id : randomUUID();
  const res = await db.query(`
    INSERT INTO job_templates (id, code, name, category, default_complexity, spec_json, active, created_by, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, NOW(), NOW())
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      category = EXCLUDED.category,
      default_complexity = EXCLUDED.default_complexity,
      spec_json = EXCLUDED.spec_json,
      active = EXCLUDED.active,
      updated_at = NOW()
    RETURNING id, code, name, category, default_complexity, spec_json, active, created_at, updated_at
  `, [id, code, name, category, defaultComplexity, JSON.stringify(spec), active, principal.userId]);
  const r = res.rows[0];
  return Object.freeze({
    id: r.id,
    code: r.code,
    name: r.name,
    category: r.category,
    defaultComplexity: r.default_complexity,
    spec: r.spec_json ?? {},
    active: r.active,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString()
  });
}
