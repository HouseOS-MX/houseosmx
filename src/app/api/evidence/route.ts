import {authorizeApi,deployedPropertyId} from "@/server/api-authorization";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {readEvidence,storeEvidence,validEvidencePath,registrationForEvidencePath} from "@/server/evidence-store";
import {MAX_EVIDENCE_BYTES,EvidenceValidationError,detectedEvidenceType,evidenceResponseHeaders} from "@/domain/evidence-media";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {canonicalPersonForUser} from "@/server/person-model";
import {executeTask} from "@/server/task-execution-service";
import {TaskExecutionError} from "@/domain/task-execution";
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord} from "@/domain/cloudbeds-work";
import type {RuntimeState} from "@/domain/types";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const access=await authorizeApi(["CLEANING_UPDATE","CLEANING_SUBMIT","BED_READY_VERIFY","MAINTENANCE_EVIDENCE_ADD","SHIFT_EXECUTION"]);if(access.response)return access.response;
 try{
  const form=await request.formData(),file=form.get("file"),date=String(form.get("date")||""),workId=String(form.get("workId")||"");
  if(!(file instanceof File)||!date||!workId)return Response.json({ok:false,error:"file, date and workId are required."},{status:400});
  if(file.size>MAX_EVIDENCE_BYTES)return Response.json({ok:false,error:"Evidence exceeds 15 MB."},{status:413});
  const person=await canonicalPersonForUser(access.user.id),house=(await getSharedDocument("house"))?.state as RuntimeState|undefined;
  const task=house?.tasks?.find(row=>row.id===workId);
  let turnover=false;
  if(task){if(!hasPermission(access.profile,"SHIFT_EXECUTION")||(task.assignedPersonId&&task.assignedPersonId!==person?.id&&!hasPermission(access.profile,"RESPONSIBLE_PERSON_SET")))return Response.json({ok:false,error:"Task evidence is assigned to another person."},{status:403});if(task.status!=="IN_PROGRESS")return Response.json({ok:false,error:"Attach evidence while work is in progress."},{status:409});}
  else{
   if(!hasPermission(access.profile,"CLEANING_UPDATE")&&!hasPermission(access.profile,"BED_READY_VERIFY"))return Response.json({ok:false,error:"Cleaning evidence permission required."},{status:403});
   const queue=await getCloudbedsOperationsQueue();turnover=queue.date===date&&queue.turnover.some(item=>item.id===workId&&item.kind==="TURNOVER");
   if(!turnover)return Response.json({ok:false,error:"Active physical work not found."},{status:404});
  }
  const evidence=await storeEvidence({date,workId,name:file.name||"evidence",contentType:file.type||"application/octet-stream",bytes:await file.arrayBuffer(),uploadedBy:access.user.displayName,uploadedById:access.user.id,propertyId:deployedPropertyId()});
  if(task){await executeTask(workId,{action:"ADD_EVIDENCE",evidenceId:evidence.id},{id:access.user.id,name:access.user.displayName,profile:access.profile,personId:person?.id||null});}
  else if(turnover){
   let attached=false;
   for(let attempt=0;attempt<4;attempt++){
    const scope=cloudbedsWorkScope(date),doc=await getSharedDocument(scope),states=normalizeCloudbedsWorkRecord(doc?.state),current=states[workId]??{status:"OPEN",evidence:[]};
    if(!["OPEN","IN_PROGRESS"].includes(current.status))throw new TaskExecutionError("Submitted work must be rejected before new evidence can alter it.");
    // Evidence attachment cannot overwrite submitter, verification or work timestamps.
    const saved=await saveSharedDocument(scope,{...states,[workId]:{...current,evidence:[...current.evidence,evidence]}},doc?.revision||0,access.user.displayName);
    if(saved.ok){attached=true;break;}
   }
   if(!attached)throw new TaskExecutionError("Evidence uploaded but attachment conflicted. Refresh before retrying.");
  }
  return Response.json({ok:true,evidence},{status:201,headers:{"cache-control":"no-store"}});
 }catch(error){return Response.json({ok:false,error:error instanceof EvidenceValidationError||error instanceof TaskExecutionError?error.message:"Evidence upload unavailable."},{status:error instanceof EvidenceValidationError?400:error instanceof TaskExecutionError?error.status:503,headers:{"cache-control":"no-store"}});}
}
export async function GET(request:Request){
 const access=await authorizeApi(["HOUSEKEEPING_VIEW","GUEST_CASE_VIEW","FRONT_DESK_VIEW","MAINTENANCE_VIEW","SYSTEM_AUDIT_VIEW"]);if(access.response)return access.response;
 const objectPath=new URL(request.url).searchParams.get("path")||"";if(!validEvidencePath(objectPath))return Response.json({ok:false,error:"Invalid evidence path."},{status:400});
 const registration=await registrationForEvidencePath(objectPath);
 if(registration&&!hasPropertyAccess(access.profile,registration.propertyId))return Response.json({ok:false,error:"Property access required."},{status:403});
 // Unregistered historical files require audit authority until provenance is migrated.
 if(!registration&&!hasPermission(access.profile,"SYSTEM_AUDIT_VIEW"))return Response.json({ok:false,error:"Historical evidence provenance requires an authorized audit review."},{status:403});
 if(registration?.workId.startsWith("frontdesk-closing-")&&!hasPermission(access.profile,"FRONT_DESK_AUDIT_VIEW")&&!hasPermission(access.profile,"OWNER_FINANCIAL_PULSE"))return Response.json({ok:false,error:"Closing evidence requires financial audit permission."},{status:403});
 try{
  const evidence=await readEvidence(objectPath),filename=objectPath.split("/").pop()||"evidence",type=detectedEvidenceType(evidence.bytes)||"application/octet-stream";
  const body=evidence.bytes.buffer.slice(evidence.bytes.byteOffset,evidence.bytes.byteOffset+evidence.bytes.byteLength) as ArrayBuffer;
  return new Response(body,{headers:evidenceResponseHeaders(type,filename)});
 }catch{return Response.json({ok:false,error:"Evidence unavailable."},{status:404,headers:{"cache-control":"no-store"}});}
}
