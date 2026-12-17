const VERCEL_URL = (process.env.VERCEL_APP_URL || 'https://carlos-madar-v3.vercel.app').replace(/\/+$/, '');
const LOCAL_URL = (process.env.MADAR_LOCAL_URL || 'http://127.0.0.1:4174').replace(/\/+$/, '');
const SYNC_SECRET = process.env.MADAR_SYNC_SECRET || '';

if (!SYNC_SECRET) {
  console.error('Missing MADAR_SYNC_SECRET environment variable.');
  process.exit(1);
}

const listRes = await fetch(`${VERCEL_URL}/api/v3/cloud-buffer/list`, {
  headers: { 'x-madar-sync-secret': SYNC_SECRET }
});
if (!listRes.ok) {
  console.error('Failed to list cloud buffer:', listRes.status, await listRes.text());
  process.exit(1);
}
const { blobs = [] } = await listRes.json();
console.log(`Found ${blobs.length} buffered item(s) in Vercel Blob.`);

const acked = [];
for (const blob of blobs) {
  const readRes = await fetch(`${VERCEL_URL}/api/v3/cloud-buffer/read?pathname=${encodeURIComponent(blob.pathname)}`, {
    headers: { 'x-madar-sync-secret': SYNC_SECRET }
  });
  if (!readRes.ok) continue;
  const item = await readRes.json();
  const pushHeaders = { 'content-type': 'application/json' };
  if (item.authorization) pushHeaders['authorization'] = item.authorization;
  const localRes = await fetch(`${LOCAL_URL}${item.targetPath}`, {
    method: 'POST',
    headers: pushHeaders,
    body: JSON.stringify(item.body)
  });
  if (localRes.ok) {
    acked.push(blob.pathname);
    console.log('Drained:', blob.pathname);
  } else {
    console.warn('Skipped (local rejected):', blob.pathname, localRes.status);
  }
}

if (acked.length) {
  await fetch(`${VERCEL_URL}/api/v3/cloud-buffer/ack`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-madar-sync-secret': SYNC_SECRET },
    body: JSON.stringify({ pathnames: acked })
  });
  console.log(`Cleaned ${acked.length} item(s) from Vercel Blob.`);
}
