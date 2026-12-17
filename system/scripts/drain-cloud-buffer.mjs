import { pathToFileURL } from 'node:url';

export async function drainCloudBuffer({
  vercelUrl = process.env.VERCEL_APP_URL || 'https://carlos-madar-v3.vercel.app',
  localUrl = process.env.MADAR_LOCAL_URL || 'http://127.0.0.1:4174',
  syncSecret = process.env.MADAR_SYNC_SECRET || '',
  fetchImpl = fetch,
  logger = console
} = {}) {
  const cleanVercelUrl = String(vercelUrl).replace(/\/+$/, '');
  const cleanLocalUrl = String(localUrl).replace(/\/+$/, '');
  if (!syncSecret) {
    throw new Error('MISSING_MADAR_SYNC_SECRET');
  }

  const listRes = await fetchImpl(`${cleanVercelUrl}/api/v3/cloud-buffer/list`, {
    headers: { 'x-madar-sync-secret': syncSecret }
  });
  if (!listRes.ok) {
    const body = await listRes.text().catch(() => '');
    throw new Error(`CLOUD_BUFFER_LIST_FAILED:${listRes.status}:${body}`);
  }
  const { blobs = [] } = await listRes.json();
  logger.log(`Found ${blobs.length} buffered item(s) in Vercel Blob.`);

  const acked = [];
  const skipped = [];
  for (const blob of blobs) {
    const readRes = await fetchImpl(`${cleanVercelUrl}/api/v3/cloud-buffer/read?pathname=${encodeURIComponent(blob.pathname)}`, {
      headers: { 'x-madar-sync-secret': syncSecret }
    });
    if (!readRes.ok) {
      skipped.push({ pathname: blob.pathname, reason: `read:${readRes.status}` });
      continue;
    }
    const item = await readRes.json();
    const targetPath = typeof item?.targetPath === 'string' && item.targetPath.startsWith('/api/v3/')
      ? item.targetPath
      : '/api/v3/sync/push';
    const pushHeaders = { 'content-type': 'application/json' };
    if (item?.authorization) pushHeaders['authorization'] = item.authorization;
    const localRes = await fetchImpl(`${cleanLocalUrl}${targetPath}`, {
      method: 'POST',
      headers: pushHeaders,
      body: JSON.stringify(item?.body ?? {})
    });
    if (localRes.ok) {
      acked.push(blob.pathname);
      logger.log('Drained:', blob.pathname);
    } else {
      skipped.push({ pathname: blob.pathname, reason: `local:${localRes.status}` });
      logger.warn('Skipped (local rejected):', blob.pathname, localRes.status);
    }
  }

  let deleted = 0;
  if (acked.length) {
    const ackRes = await fetchImpl(`${cleanVercelUrl}/api/v3/cloud-buffer/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-madar-sync-secret': syncSecret },
      body: JSON.stringify({ pathnames: acked })
    });
    if (!ackRes.ok) {
      const body = await ackRes.text().catch(() => '');
      throw new Error(`CLOUD_BUFFER_ACK_FAILED:${ackRes.status}:${body}`);
    }
    const ackJson = await ackRes.json().catch(() => ({}));
    deleted = Number(ackJson?.deleted ?? acked.length);
    logger.log(`Cleaned ${deleted} item(s) from Vercel Blob.`);
  }

  return { listed: blobs.length, drained: acked.length, deleted, skipped };
}

async function runCli() {
  const args = process.argv.slice(2);
  const loop = args.includes('--loop');
  const intervalArg = args.find((arg) => arg.startsWith('--interval-ms='));
  const intervalMs = intervalArg ? Math.max(5_000, Number(intervalArg.split('=')[1]) || 30_000) : 30_000;

  if (!process.env.MADAR_SYNC_SECRET) {
    console.error('Missing MADAR_SYNC_SECRET environment variable.');
    process.exit(1);
  }

  const runOnce = async () => {
    try {
      await drainCloudBuffer();
    } catch (error) {
      console.error('Cloud buffer drain failed:', error?.message ?? error);
      if (!loop) process.exitCode = 1;
    }
  };

  await runOnce();
  if (loop) {
    setInterval(runOnce, intervalMs);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runCli();
}
