import { randomUUID } from 'node:crypto';
import { put, list, del, get } from '@vercel/blob';
import { matchesSyncSecret, originOfflinePayload, shouldReportOriginOffline } from './proxy-guard.mjs';

const ORIGIN_TIMEOUT_MS = 6500;

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(data));
}

async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function isAuthorizedSync(req) {
  const expected = process.env.MADAR_SYNC_SECRET || '';
  const providedHeader = req.headers['x-madar-sync-secret'];
  const provided = Array.isArray(providedHeader) ? providedHeader[0] : providedHeader;
  return matchesSyncSecret(expected, provided || '');
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const subPath = url.searchParams.get('path') || '';
  const forwardParams = new URLSearchParams(url.searchParams);
  forwardParams.delete('path');
  const qs = forwardParams.toString();
  const targetPath = `/api/v3/${subPath}${qs ? `?${qs}` : ''}`;
  const hasBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN);

  if (subPath === 'cloud-buffer/status') {
    return sendJson(res, 200, {
      ok: true,
      mode: 'vercel-proxy',
      originConfigured: Boolean(process.env.MADAR_ORIGIN_URL),
      blobConfigured: hasBlob,
      syncSecretConfigured: Boolean(process.env.MADAR_SYNC_SECRET)
    });
  }

  if (subPath === 'cloud-buffer/list') {
    if (!hasBlob) return sendJson(res, 503, { error: { code: 'BLOB_NOT_CONFIGURED', message: 'Vercel Blob غير مفعّل.' } });
    if (!isAuthorizedSync(req)) return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'مفتاح المزامنة غير صحيح.' } });
    const result = await list({ prefix: 'buffer/', limit: 100 });
    return sendJson(res, 200, { blobs: result.blobs.map((b) => ({ pathname: b.pathname, size: b.size, uploadedAt: b.uploadedAt })) });
  }

  if (subPath === 'cloud-buffer/read') {
    if (!hasBlob) return sendJson(res, 503, { error: { code: 'BLOB_NOT_CONFIGURED', message: 'Vercel Blob غير مفعّل.' } });
    if (!isAuthorizedSync(req)) return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'مفتاح المزامنة غير صحيح.' } });
    const pathname = url.searchParams.get('pathname') || '';
    if (!pathname.startsWith('buffer/')) return sendJson(res, 400, { error: { code: 'INVALID_PATH', message: 'مسار غير صالح.' } });
    const blobResult = await get(pathname, { access: 'private' });
    if (!blobResult || blobResult.statusCode !== 200) return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'العنصر غير موجود.' } });
    const text = await new Response(blobResult.stream).text();
    res.statusCode = 200;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    return res.end(text);
  }

  if (subPath === 'cloud-buffer/ack' && (req.method || '').toUpperCase() === 'POST') {
    if (!hasBlob) return sendJson(res, 503, { error: { code: 'BLOB_NOT_CONFIGURED', message: 'Vercel Blob غير مفعّل.' } });
    if (!isAuthorizedSync(req)) return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'مفتاح المزامنة غير صحيح.' } });
    const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
    const pathnames = Array.isArray(body.pathnames) ? body.pathnames.filter((p) => typeof p === 'string' && p.startsWith('buffer/')) : [];
    if (pathnames.length) await del(pathnames);
    return sendJson(res, 200, { deleted: pathnames.length });
  }

  const originBase = (process.env.MADAR_ORIGIN_URL || '').replace(/\/+$/, '');
  const method = (req.method || 'GET').toUpperCase();
  const rawBody = ['GET', 'HEAD'].includes(method) ? undefined : await readRawBody(req);

  const tryBufferWrite = async () => {
    if (!hasBlob || method !== 'POST' || subPath !== 'sync/push') return false;
    const key = `buffer/${Date.now()}-${randomUUID()}.json`;
    const envelope = JSON.stringify({
      bufferedAt: new Date().toISOString(),
      targetPath,
      authorization: req.headers['authorization'] || null,
      body: JSON.parse((rawBody || Buffer.from('{}')).toString('utf8'))
    });
    await put(key, envelope, { access: 'private', contentType: 'application/json' });
    sendJson(res, 202, {
      status: 'queued_in_cloud_buffer',
      blobPath: key,
      message: 'السيرفر المحلي غير متصل حالياً؛ تم حفظ العملية مؤقتاً في Vercel Blob وسيتم تفريغها فور عودة السيرفر.'
    });
    return true;
  };

  if (!originBase) {
    if (await tryBufferWrite()) return;
    return sendJson(res, 503, {
      error: {
        code: 'ORIGIN_NOT_CONFIGURED',
        message: 'السيرفر المحلي غير مربوط بعد (أضف MADAR_ORIGIN_URL في إعدادات Vercel).'
      }
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ORIGIN_TIMEOUT_MS);
  try {
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (!v || ['host', 'connection', 'content-length'].includes(k.toLowerCase())) continue;
      headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    }
    const upstream = await fetch(`${originBase}${targetPath}`, {
      method,
      headers,
      body: rawBody,
      signal: controller.signal
    });
    const status = upstream.status;
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (status >= 502 && (await tryBufferWrite())) return;
    const contentType = upstream.headers.get('content-type') || '';
    if (shouldReportOriginOffline(status, contentType, buf.toString('utf8'))) {
      return sendJson(res, 502, originOfflinePayload());
    }
    res.statusCode = status;
    upstream.headers.forEach((value, key) => {
      if (!['content-encoding', 'transfer-encoding', 'connection'].includes(key.toLowerCase())) {
        res.setHeader(key, value);
      }
    });
    return res.end(buf);
  } catch {
    if (await tryBufferWrite()) return;
    return sendJson(res, 503, originOfflinePayload());
  } finally {
    clearTimeout(timer);
  }
}
