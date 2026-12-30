import { DomainError } from '../core/api-errors.mjs';

// Ratios convert the entered unit into the catalog's canonical unit.
const UNITS = Object.freeze({
  millimeter:['length',1n,1000n], centimeter:['length',1n,100n], meter:['length',1n,1n],
  gram:['mass',1n,1000n], kilogram:['mass',1n,1n],
  milliliter:['volume',1n,1000n], liter:['volume',1n,1n],
  square_centimeter:['area',1n,10000n], square_meter:['area',1n,1n],
  piece:['piece',1n,1n], sheet:['sheet',1n,1n], roll:['roll',1n,1n],
  set:['set',1n,1n], box:['box',1n,1n], unit:['unit',1n,1n]
});
export function convertInventoryQuantity(quantity, fromUnit, toUnit) {
  const from = UNITS[fromUnit], to = UNITS[toUnit];
  const m = /^(0|[1-9]\d{0,13})(?:\.(\d{1,4}))?$/.exec(String(quantity));
  if (!Object.hasOwn(UNITS,fromUnit) || !Object.hasOwn(UNITS,toUnit) || from[0] !== to[0])
    throw new DomainError('UNIT_CONVERSION_UNDEFINED',400,'الوحدات غير متوافقة أو معامل التحويل غير محدد.');
  if (!m) throw new DomainError('UNIT_QUANTITY_INVALID',400,'الكمية لازم تكون دقيقة لحد أربع خانات عشرية.');
  const scaled = BigInt(m[1])*10000n + BigInt((m[2] ?? '').padEnd(4,'0') || '0');
  const numerator = scaled*from[1]*to[2], denominator = from[2]*to[1];
  if (numerator <= 0n || numerator % denominator !== 0n)
    throw new DomainError('UNIT_CONVERSION_PRECISION',400,'الكمية المحولة لا يمكن تمثيلها بأربع خانات دون فقد.');
  const result = numerator/denominator;
  if (result >= 10n**18n) throw new DomainError('UNIT_QUANTITY_INVALID',400,'الكمية خارج الحد المسموح.');
  return Object.freeze({quantity:`${result/10000n}.${(result%10000n).toString().padStart(4,'0')}`,fromUnit,toUnit,
    sourceQuantity:String(quantity),numerator:(from[1]*to[2]).toString(),denominator:(from[2]*to[1]).toString()});
}
