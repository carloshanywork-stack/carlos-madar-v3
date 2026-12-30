export function parseWorkshopVersion(value) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const version = Number(value);
  return Number.isSafeInteger(version) ? version : null;
}
