import { HttpError } from '../../../modules/http.js';

function supplied(value) {
  return (typeof value==='string' && value.trim().length>0) ||
    (Array.isArray(value) && value.length>0 && value.every(v=>typeof v==='string' && v.trim().length>0));
}
// V2 normalizes absent timestamps to capturedAt for legacy queues. Preserve
// that compatibility and label the fallback. Policy 2 requires actual values.
export function photoTimeEvidence(input,visit) {
  const before=supplied(input.beforeCapturedAt), after=supplied(input.afterCapturedAt);
  if (visit.photoPolicyVersion===2 && (!before || !after))
    throw new HttpError(400,'Policy 2 requires explicit timestamps for every photo.');
  const warnings=[];
  if (visit.beforeCapturedAt.length && visit.afterCapturedAt.length &&
      Math.max(...visit.beforeCapturedAt.map(Date.parse)) > Math.min(...visit.afterCapturedAt.map(Date.parse)))
    warnings.push('PHOTO_TIME_ORDER');
  const source=(value,explicit,count)=>!explicit?'legacy_visit_time':
    Array.isArray(value) && value.length===1 && count>1?'legacy_shared_time':'provided';
  return {beforeSource:source(input.beforeCapturedAt,before,visit.beforeCapturedAt.length),
    afterSource:visit.afterCapturedAt.length?source(input.afterCapturedAt,after,visit.afterCapturedAt.length):'none',
    warnings};
}
