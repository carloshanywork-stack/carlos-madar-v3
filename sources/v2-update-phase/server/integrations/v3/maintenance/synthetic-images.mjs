import { inflateSync } from 'node:zlib';
import { HttpError } from '../../../modules/http.js';

const signature = Buffer.from([137,80,78,71,13,10,26,10]);
const invalid = () => { throw new HttpError(400, 'Invalid synthetic PNG image.'); };
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i=0;i<8;i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
// Deliberately limited to small, non-interlaced 8-bit RGB/RGBA PNG fixtures.
// This is not a production image decoder or an upload endpoint.
export function validateSyntheticPng(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 45 || bytes.length > 1024*1024
      || !bytes.subarray(0,8).equals(signature)) return invalid();
  let offset=8, width, height, channels, ended=false, sawData=false;
  const data=[];
  while (offset < bytes.length) {
    if (offset+12 > bytes.length) return invalid();
    const length=bytes.readUInt32BE(offset), end=offset+12+length;
    if (end>bytes.length) return invalid();
    const type=bytes.toString('ascii',offset+4,offset+8), chunk=bytes.subarray(offset+8,end-4);
    if (crc32(bytes.subarray(offset+4,end-4)) !== bytes.readUInt32BE(end-4)) return invalid();
    if (type==='IHDR') {
      if (offset!==8 || length!==13) return invalid();
      width=chunk.readUInt32BE(0); height=chunk.readUInt32BE(4);
      channels=chunk[9]===2?3:chunk[9]===6?4:0;
      if (!width || !height || width>1024 || height>1024 || !channels || chunk[8]!==8 || chunk[10] || chunk[11] || chunk[12]) return invalid();
    } else if (type==='IDAT') {
      if (!channels || ended) return invalid();
      sawData=true; data.push(chunk);
    } else if (type==='IEND') {
      if (length || !sawData || end!==bytes.length) return invalid();
      ended=true;
    } else return invalid();
    offset=end;
  }
  if (!ended) return invalid();
  const stride=1+width*channels, expected=stride*height;
  let pixels;
  try { pixels=inflateSync(Buffer.concat(data), {maxOutputLength:expected}); } catch { return invalid(); }
  if (pixels.length!==expected) return invalid();
  for (let y=0;y<height;y++) if (pixels[y*stride]>4) return invalid();
  return {width,height};
}
