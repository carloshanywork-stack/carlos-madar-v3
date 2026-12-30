import { createHmac, randomUUID } from 'node:crypto';
import { DomainError } from '../core/api-errors.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function requireSystemAdmin(principal) {
  if (!principal || principal.role !== 'admin' || !UUID_RE.test(principal.userId ?? '')
      || !Array.isArray(principal.permissionCodes) || !principal.permissionCodes.includes('users.manage')) {
    throw new DomainError('N8N_WEBHOOK_FORBIDDEN', 403, 'إعدادات n8n Webhooks متاحة لأدمن النظام فقط.');
  }
}

export function resolveN8nConfig(env = process.env) {
  const rawUrl = String(env?.N8N_WEBHOOK_URL || env?.MADAR_N8N_WEBHOOK_URL || '').trim();
  const secret = String(env?.N8N_WEBHOOK_SECRET || env?.MADAR_N8N_WEBHOOK_SECRET || '').trim();
  if (!rawUrl) {
    return Object.freeze({ enabled: false, url: null, host: null, secretConfigured: Boolean(secret) });
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return Object.freeze({ enabled: false, url: null, host: null, secretConfigured: Boolean(secret), error: 'INVALID_URL' });
  }
  const isLocal = LOCAL_HOSTS.has(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    return Object.freeze({ enabled: false, url: null, host: parsed.host, secretConfigured: Boolean(secret), error: 'HTTPS_REQUIRED' });
  }
  return Object.freeze({ enabled: true, url: parsed.toString(), host: parsed.host, secretConfigured: Boolean(secret), secret });
}

export function signWebhookPayload(payloadText, secret) {
  return createHmac('sha256', String(secret || '')).update(String(payloadText || ''), 'utf8').digest('hex');
}

export async function getN8nWebhookStatus(db, principal, { env = process.env } = {}) {
  requireSystemAdmin(principal);
  const cfg = resolveN8nConfig(env);
  const recentRes = await db.query(`
    SELECT id, event_type, target_host, http_status, status, error_message, created_at, delivered_at
    FROM n8n_event_deliveries
    ORDER BY created_at DESC
    LIMIT 20
  `).catch(() => ({ rows: [] }));

  return Object.freeze({
    enabled: cfg.enabled,
    targetHost: cfg.host,
    secretConfigured: cfg.secretConfigured,
    configError: cfg.error ?? null,
    recentDeliveries: recentRes.rows.map((r) => ({
      id: r.id,
      eventType: r.event_type,
      targetHost: r.target_host,
      httpStatus: r.http_status,
      status: r.status,
      errorMessage: r.error_message,
      createdAt: new Date(r.created_at).toISOString(),
      deliveredAt: r.delivered_at ? new Date(r.delivered_at).toISOString() : null
    }))
  });
}

export async function dispatchN8nWebhookEvent(db, principal, { eventType, payload = {} } = {}, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
  if (principal) requireSystemAdmin(principal);
  const safeType = typeof eventType === 'string' && /^[a-z0-9_.-]{2,80}$/i.test(eventType.trim()) ? eventType.trim() : '';
  if (!safeType) throw new DomainError('N8N_EVENT_INVALID', 400, 'نوع حدث Webhook غير صالح.');
  const safePayload = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};

  const cfg = resolveN8nConfig(env);
  const deliveryId = randomUUID();
  const bodyObj = { eventId: deliveryId, eventType: safeType, emittedAt: new Date().toISOString(), data: safePayload };
  const bodyText = JSON.stringify(bodyObj);

  if (!cfg.enabled) {
    if (db?.query) {
      await db.query(`
        INSERT INTO n8n_event_deliveries (id, event_type, payload_json, target_host, status, error_message, created_at, created_by)
        VALUES ($1, $2, $3::jsonb, $4, 'disabled', $5, NOW(), $6)
      `, [deliveryId, safeType, bodyText, cfg.host, cfg.error ?? 'N8N_WEBHOOK_URL not configured', principal?.userId ?? null]).catch(() => {});
    }
    return Object.freeze({ enabled: false, delivered: 0, id: deliveryId, status: 'disabled', reason: cfg.error ?? 'not_configured' });
  }

  const signature = cfg.secret ? signWebhookPayload(bodyText, cfg.secret) : '';
  let httpStatus = null;
  let status = 'failed';
  let errorMessage = null;
  let deliveredAt = null;
  try {
    const res = await fetchImpl(cfg.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(signature ? { 'x-madar-signature': `sha256=${signature}` } : {})
      },
      body: bodyText,
      signal: AbortSignal.timeout(5000)
    });
    httpStatus = res.status;
    if (res.ok) {
      status = 'delivered';
      deliveredAt = new Date().toISOString();
    } else {
      errorMessage = `HTTP ${res.status}`;
    }
  } catch (err) {
    errorMessage = String(err?.message || 'dispatch_failed').slice(0, 240);
  }

  if (db?.query) {
    await db.query(`
      INSERT INTO n8n_event_deliveries (id, event_type, payload_json, signature_sha256, target_host, http_status, status, error_message, created_at, delivered_at, created_by)
      VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, NOW(), $9, $10)
    `, [deliveryId, safeType, bodyText, signature || null, cfg.host, httpStatus, status, errorMessage, deliveredAt, principal?.userId ?? null]).catch(() => {});
  }

  return Object.freeze({
    enabled: true,
    delivered: status === 'delivered' ? 1 : 0,
    id: deliveryId,
    status,
    httpStatus,
    signatureSha256: signature || null,
    errorMessage
  });
}
