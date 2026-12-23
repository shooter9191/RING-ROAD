// Explicit new format is part of the signed packet. Missing fields preserve deployed v1 clients.
export function readFormat(raw) {
  return raw===undefined ? 'legacy10' : raw==='unified15' ? raw : null;
}
export function queryFormat(request) {
  return readFormat(request ? new URL(request.url).searchParams.get('competitionFormat') ?? undefined : undefined);
}
export function boardName(key,format) {
  return format==='unified15' ? key+':unified15' : key;
}
export function signedFields(parts,format) {
  return format==='unified15' ? [...parts,format] : parts;
}
export function formatTag(format) {
  return format==='unified15' ? {competitionFormat:format} : {};
}
