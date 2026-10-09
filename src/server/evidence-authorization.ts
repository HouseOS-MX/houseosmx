import {hasPermission,hasPropertyAccess,type AccessProfile} from "@/config/access/permissions";
import {cloudbedsRequirementSourceRef,normalizeCloudbedsWorkRecord} from "@/domain/cloudbeds-work";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {getSharedDocument,saveSharedDocument,type StoredUser} from "@/server/house-store";
import {listAllRequirements} from "@/server/binding-store";
import {canonicalPersonForUser} from "@/server/person-model";
import {applyRequirementLifecycle} from "@/domain/requirement-lifecycle";
import {getRequirementLifecycleControl} from "@/server/requirement-lifecycle-store";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
type EvidenceGrant={propertyId:string;kind:"HOUSEKEEPING";date:string;workId:string;requirementId:string;assignedPersonId:string;uploadedByUserId:string};
const scope=(path:string)=>`evidence-access:${path}`; // Never accepted by /api/shared.
const safe=(value:string)=>value.replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,120)||"evidence";
export function evidencePropertyAllowed(profile:AccessProfile|null):profile is AccessProfile{return Boolean(profile&&hasPropertyAccess(profile,PROPERTY_ID));}

export async function authorizeEvidenceUpload(date:string,workId:string,user:StoredUser,profile:AccessProfile):Promise<EvidenceGrant|null>{
 if(!evidencePropertyAllowed(profile)||!hasPermission(profile,"CLEANING_SUBMIT"))return null;
 // Closing uploads must use their canonical counted-cash submission route.
 if(workId.startsWith("frontdesk-closing-"))return null;
 const queue=await getCloudbedsOperationsQueue();if(queue.date!==date)return null;
 const item=queue.turnover.find(item=>item.id===workId&&item.kind==="TURNOVER"&&item.ownerFunction==="Cleaning"&&item.workReleased!==false);if(!item)return null;
 const requirements=await listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true});
 const candidates=requirements.filter(row=>row.source==="CLOUDBEDS"&&row.sourceRef===cloudbedsRequirementSourceRef(item)&&row.ownerFunction==="Cleaning");
 const matches=(await Promise.all(candidates.map(async row=>applyRequirementLifecycle(row,await getRequirementLifecycleControl(row.id))))).filter(row=>row.assignedPersonId);
 if(matches.length!==1)return null;const requirement=matches[0],person=await canonicalPersonForUser(user.id);
 if(person?.id!==requirement.assignedPersonId&&!hasPermission(profile,"HOUSEKEEPING_REASSIGN"))return null;
 return{propertyId:PROPERTY_ID,kind:"HOUSEKEEPING",date,workId,requirementId:requirement.id,assignedPersonId:requirement.assignedPersonId!,uploadedByUserId:user.id};
}

export async function retainEvidenceGrant(path:string,grant:EvidenceGrant){
 const current=await getSharedDocument(scope(path)),manifest=current?.state as {kind?:string;uploadedByUserId?:string;humanAttribution?:unknown}|undefined;
 if(current&&(manifest?.kind!=='ACTOR_ONLY'||manifest.uploadedByUserId!==grant.uploadedByUserId))throw new Error('Evidence authorization conflicts with its stored uploader.');
 const saved=await saveSharedDocument(scope(path),{...grant,...(manifest?.humanAttribution?{humanAttribution:manifest.humanAttribution}:{})},current?.revision||0,"SYSTEM · evidence authorization");
 if(!saved.ok)throw new Error("Evidence authorization could not be retained.");
}

export async function authorizeEvidenceRead(path:string,user:StoredUser,profile:AccessProfile):Promise<boolean>{
 if(!evidencePropertyAllowed(profile))return false;
 const [date,work,...filename]=path.split("/");if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!work||filename.length!==1||!filename[0])return false;
 if(work.startsWith("frontdesk-closing-")){
  if(work!==`frontdesk-closing-${date}`||!hasPermission(profile,"FRONT_DESK_VIEW"))return false;
  const doc=await getSharedDocument(`frontdesk-closing-${date}`),state=doc?.state as {date?:string;evidence?:{path?:string}[]}|undefined;
  return state?.date===date&&Array.isArray(state.evidence)&&state.evidence.some(evidence=>evidence.path===path);
 }
 if(!hasPermission(profile,"HOUSEKEEPING_VIEW")&&!hasPermission(profile,"BED_READY_VERIFY")&&!hasPermission(profile,"HOUSEKEEPING_REASSIGN"))return false;
 const manifest=await getSharedDocument(scope(path)),grant=manifest?.state as EvidenceGrant|undefined;
 const canVerify=hasPermission(profile,"BED_READY_VERIFY")||hasPermission(profile,"HOUSEKEEPING_REASSIGN");
 const person=await canonicalPersonForUser(user.id);
 if(grant){
  if(grant.kind!=="HOUSEKEEPING"||grant.propertyId!==PROPERTY_ID||grant.date!==date||safe(grant.workId)!==work)return false;
  return canVerify||grant.uploadedByUserId===user.id||Boolean(person&&person.id===grant.assignedPersonId);
 }
 // Legacy objects need both a retained attachment and a canonical work Requirement.
 // An arbitrary known storage path is never sufficient authorization.
 const document=await getSharedDocument(`housekeeping-${date}`),record=normalizeCloudbedsWorkRecord(document?.state);
 const matches=Object.entries(record).filter(([id,state])=>safe(id)===work&&state.evidence.some(evidence=>evidence.path===path));if(matches.length!==1)return false;
 const [id,state]=matches[0],evidenceIds=new Set(state.evidence.filter(evidence=>evidence.path===path).map(evidence=>evidence.id));
 const requirements=await listAllRequirements({propertyId:PROPERTY_ID});
 const requirement=requirements.find(row=>row.source==="CLOUDBEDS"&&row.sourceRef===id&&row.ownerFunction==="Cleaning"&&row.evidenceIds.some(id=>evidenceIds.has(id)));
 return Boolean(requirement&&(canVerify||(person&&requirement.assignedPersonId===person.id)));
}
