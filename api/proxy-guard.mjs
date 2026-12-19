import { createHash, timingSafeEqual } from 'node:crypto';

export const ORIGIN_OFFLINE_STATUSES = Object.freeze([502, 503, 504]);

export function matchesSyncSecret(expectedSecret, providedSecret) {
  const expected = typeof expectedSecret === 'string' ? expectedSecret : '';
  if (!expected) return false;
  const provided = typeof providedSecret === 'string' ? providedSecret : '';
  const left = createHash('sha256').update(expected, 'utf8').digest();
  const right = createHash('sha256').update(provided, 'utf8').digest();
  return timingSafeEqual(left, right);
}

export function isJsonContentType(contentType) {
  return /^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(String(contentType || '').trim());
}

export function isJsonPayload(bodyText) {
  const text = String(bodyText ?? '').trim();
  if (!text || (text[0] !== '{' && text[0] !== '[')) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export function shouldReportOriginOffline(status, contentType, bodyText = '') {
  if (!ORIGIN_OFFLINE_STATUSES.includes(Number(status))) return false;
  if (isJsonContentType(contentType)) return false;
  if (isJsonPayload(bodyText)) return false;
  return true;
}

export function originOfflinePayload() {
  return {
    error: {
      code: 'ORIGIN_OFFLINE',
      message: 'تعذر الوصول إلى السيرفر المحلي حالياً. تأكد من تشغيل السيرفر وTailscale Funnel.'
    }
  };
}
