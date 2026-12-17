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

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const subPath = url.searchParams.get('path') || '';
  const forwardParams = new URLSearchParams(url.searchParams);
  forwardParams.delete('path');
  const qs = forwardParams.toString();
  const targetPath = `/api/v3/${subPath}${qs ? `?${qs}` : ''}`;

  if (subPath === 'cloud-buffer/status') {
    return sendJson(res, 200, {
      ok: true,
      mode: 'vercel-proxy',
      originConfigured: Boolean(process.env.MADAR_ORIGIN_URL),
      r2Configured: Boolean(process.env.R2_ACCOUNT_ID && process.env.R2_BUCKET_NAME)
    });
  }

  const originBase = (process.env.MADAR_ORIGIN_URL || '').replace(/\/+$/, '');
  if (!originBase) {
    return sendJson(res, 503, {
      error: {
        code: 'ORIGIN_NOT_CONFIGURED',
        message: 'السيرفر المحلي غير مربوط بعد (أضف MADAR_ORIGIN_URL في إعدادات Vercel بعد تشغيل Cloudflare Tunnel).'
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
    const method = (req.method || 'GET').toUpperCase();
    const body = ['GET', 'HEAD'].includes(method) ? undefined : await readRawBody(req);
    const upstream = await fetch(`${originBase}${targetPath}`, {
      method,
      headers,
      body,
      signal: controller.signal
    });
    res.statusCode = upstream.status;
    upstream.headers.forEach((value, key) => {
      if (!['content-encoding', 'transfer-encoding', 'connection'].includes(key.toLowerCase())) {
        res.setHeader(key, value);
      }
    });
    const buf = Buffer.from(await upstream.arrayBuffer());
    return res.end(buf);
  } catch (err) {
    return sendJson(res, 503, {
      error: {
        code: 'ORIGIN_OFFLINE',
        message: 'تعذر الوصول إلى السيرفر المحلي حالياً. تأكد من تشغيل السيرفر وCloudflare Tunnel.'
      }
    });
  } finally {
    clearTimeout(timer);
  }
}
