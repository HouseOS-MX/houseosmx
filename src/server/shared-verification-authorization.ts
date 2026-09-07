import {hasPermission,type AccessProfile} from "@/config/access/permissions";
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** Generic snapshots cannot manufacture canonical verification, including for ALL. */
export function sharedVerificationDenial(before:unknown,after:unknown,profile:AccessProfile):string|null{
 const old=object(before),next=object(after);
 if(profile.permissions==="ALL"&&["rooms","roomControls","tasks"].some(field=>field in old&&!(field in next)))return"Canonical room controls and tasks cannot be omitted from a replacement snapshot.";
 for(const field of ["rooms","roomControls"]){
  if(!(field in next)||equal(old[field],next[field]))continue;
  if(!hasPermission(profile,"ROOM_STATE_CHANGE"))return"Permission required: ROOM_STATE_CHANGE.";
  const prior=object(old[field]),rows=object(next[field]);
  if(!next[field]||typeof next[field]!=="object"||Array.isArray(next[field]))return"Room controls must be an object.";
  if(Object.keys(prior).some(id=>!(id in rows)))return"Room controls cannot be removed through a generic snapshot.";
  for(const [id,value] of Object.entries(rows)){
   if(equal(prior[id],value))continue;
   const status=field==="rooms"?value:object(value).status,previous=field==="rooms"?prior[id]:object(prior[id]).status;
   if(!["UNKNOWN","READY","OCCUPIED","CLEANING","INSPECTION_DUE","AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","SPECIAL_HOLD"].includes(String(status)))return"Invalid room operating status.";
   if(status==="READY"&&previous!=="READY")return"READY release must use canonical /api/housekeeping/work verification; a manual snapshot cannot release the bed.";
  }
 }
 if("tasks" in next&&!equal(old.tasks,next.tasks)){
  if(!hasPermission(profile,"SHIFT_EXECUTION"))return"Permission required: SHIFT_EXECUTION.";
  if(!Array.isArray(next.tasks))return"Tasks must be an array.";
  const prior=Array.isArray(old.tasks)?old.tasks.map(object):[],rows=next.tasks.map(object),ids=rows.map(row=>row.id);
  if(ids.some(id=>typeof id!=="string"||!id)||new Set(ids).size!==ids.length)return"Task IDs must be unique.";
  if(prior.some(row=>!rows.some(next=>next.id===row.id)))return"Canonical tasks cannot be removed through generic shared state.";
  for(const row of rows){
   const p=prior.find(p=>p.id===row.id);if(equal(p,row))continue;
   if(row.status==="VERIFIED"||p?.status==="VERIFIED"||!equal(p?.verifier,row.verifier))return"Task verification is server-owned. Generic snapshots cannot create, alter or revoke verified work.";
   if(!["OPEN","IN_PROGRESS","SUBMITTED","REJECTED"].includes(String(row.status)))return"Invalid task status.";
   if(!p&&["performedByUserIds","submittedByUserId","verifiedByUserId","verifiedAt","recoveryVerification"].some(key=>key in row))return"Task actor history is server-owned.";
   if(p&&["role","function","assignedPersonId","owner","performedByUserIds","submittedByUserId","verifiedByUserId","verifiedAt","recoveryVerification","verificationPolicy","evidencePolicy","acceptanceCriteria","source","sourceRef","requirementId","checklistId","checklistItemId"].some(key=>!equal(p[key],row[key])))return"Task verification policy and canonical provenance cannot be rewritten by a shared snapshot.";
  }
 }
 return null;
}
