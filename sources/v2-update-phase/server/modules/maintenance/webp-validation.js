export async function validateWebp(buffer, maxSize, sharp) {
  if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.toString('ascii', 8, 12) !== 'WEBP' || buffer.readUInt32LE(4) + 8 !== buffer.length) return false;
  try {
    const image = sharp(buffer, { failOn: 'error', limitInputPixels: 3840 * 3840 });
    const metadata = await image.metadata();
    if (metadata.format !== 'webp' || !metadata.width || !metadata.height ||
        metadata.width > maxSize || metadata.height > maxSize) return false;
    await image.clone().raw().toBuffer();
    return true;
  } catch { return false; }
}

