import { deflateSync } from 'node:zlib';

function crc32(bytes) {
  let crc=0xffffffff;
  for (const b of bytes) { crc^=b; for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0); }
  return (crc^0xffffffff)>>>0;
}
export function png(color=12) {
  const chunk=(type,data)=>{
    const t=Buffer.from(type), n=Buffer.alloc(4), crc=Buffer.alloc(4);
    n.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([t,data])));
    return Buffer.concat([n,t,data,crc]);
  };
  const header=Buffer.alloc(13);header.writeUInt32BE(1,0);header.writeUInt32BE(1,4);header[8]=8;header[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
    chunk('IDAT',deflateSync(Buffer.from([0,color,0,0]))),chunk('IEND',Buffer.alloc(0))]);
}

