import { createHash } from 'node:crypto';

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function encodeCodeBars(text) {
  const hash = createHash('sha256').update(String(text)).digest();
  const bars = [];
  // Quiet start guard
  bars.push(1, 0, 1);
  for (let i = 0; i < Math.min(20, hash.length); i += 1) {
    const byte = hash[i];
    bars.push((byte & 0x80) ? 1 : 0);
    bars.push((byte & 0x20) ? 1 : 0);
    bars.push((byte & 0x08) ? 1 : 0);
  }
  // End guard
  bars.push(1, 0, 1);
  return bars;
}

export function generateOffcutBarcode({
  materialCode = 'MAT',
  thicknessMm = 0,
  widthMm = 0,
  lengthMm = 0,
  bookValuePiasters = 0,
  id = ''
} = {}) {
  const cleanCode = String(materialCode || 'MAT').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8) || 'MAT';
  const w = Math.max(0, Math.round(Number(widthMm) || 0));
  const l = Math.max(0, Math.round(Number(lengthMm) || 0));
  const thick = Number(thicknessMm) > 0 ? `${Math.round(Number(thicknessMm))}MM-` : '';
  const seq = String(id || '0').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase().padStart(4, '0');
  const barcode = `MADAR-OFC-${cleanCode}-${thick}${w}X${l}-${seq}`;
  const checksum = createHash('sha256').update(barcode).digest('hex').slice(0, 6).toUpperCase();
  const valueEgp = (Number(bookValuePiasters || 0) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  const modules = encodeCodeBars(`${barcode}-${checksum}`);
  const barWidth = 2;
  const totalWidth = modules.length * barWidth + 16;
  const rects = [];
  modules.forEach((on, idx) => {
    if (on) {
      rects.push(`<rect x="${8 + idx * barWidth}" y="8" width="${barWidth}" height="42" fill="#09090b"/>`);
    }
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} 68" role="img" aria-label="${escapeXml(barcode)}"><rect width="${totalWidth}" height="68" fill="#ffffff"/>${rects.join('')}<text x="${totalWidth / 2}" y="62" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9" fill="#09090b">${escapeXml(barcode)}-${escapeXml(checksum)}</text></svg>`;

  return Object.freeze({
    barcode,
    checksum,
    displayLabel: `باقي ${cleanCode} (${w}×${l} mm)`,
    bookValueEgp: `${valueEgp} ج.م`,
    svg
  });
}
