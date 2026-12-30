// Never retry against a V2 or storage path when a phase file is unavailable.
export async function loadPhasePhoto(photoId, apiRequest, authorizedFetch) {
  if (!Number.isSafeInteger(photoId) || photoId < 1) throw new Error('INVALID_PHOTO');
  const path = '/api/v3/update-phase/files/visit_photo/' + photoId;
  const metadata = await apiRequest(path);
  if (metadata?.availability !== 'available') throw new Error('FILE_UNAVAILABLE_IN_UPDATE_PHASE');
  const response = await authorizedFetch(path + '/content');
  if (!response.ok) throw new Error('FILE_UNAVAILABLE_IN_UPDATE_PHASE');
  return response;
}
