/** Fixed diagnostic categories only: no payload, actor, record, credential or intent hash. */
export function houseConflictDiagnostic(request:Request,body:unknown,reason:'REVISION_PRECHECK'|'READ_RACE'|'CAS_RACE'|'PROTECTED_GUEST_CASE',readSource:'METADATA_ONLY'|'CANONICAL'|'REVISION_REVALIDATED'){
  const input=body as {expectedRevision?:unknown;houseDelta?:{fields?:unknown;collections?:unknown}}|null;
  const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
  const delta=object(input?.houseDelta),fields=Object.keys(object(delta.fields)),collections=Object.keys(object(delta.collections));
  const roster=fields.length===1&&fields[0]==='publishedRoster'&&collections.every(key=>key==='auditTrail');
  console.info(JSON.stringify({event:'house_shared_conflict',reason,
    protocol:request.headers.get('x-houseos-house-stale-save')==='metadata-v1'?'METADATA_V1':'LEGACY',
    intent:roster?'ROSTER_DELTA':input?.houseDelta?'OTHER_DELTA':'SNAPSHOT',expectedZero:input?.expectedRevision===0,readSource}));
}
