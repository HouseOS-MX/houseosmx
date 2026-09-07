import {normalizeClosingReconciliationRecord,closingVariance} from "@/domain/front-desk-live-controls";
import {getEvidenceRegistration} from "@/server/evidence-store";
import {randomUUID} from "node:crypto";
import type {RuntimeState,TaskInstance} from "@/domain/types";
import {applyTaskExecution,TaskExecutionError,type TaskExecutionInput,type TaskActor} from "@/domain/task-execution";
import {hasPropertyAccess} from "@/config/access/permissions";
import {getSharedDocument,saveSharedDocuments} from "@/server/house-store";
import {getRequirementDetail,getRequirementQueue} from "@/server/requirement-engine";
import {workStartClockWrite,WORK_LIFECYCLE_SCOPE} from "@/server/work-start-commit";
import type {SharedWrite} from "@/server/shared-commit";
import {deployedPropertyId} from "@/server/api-authorization";

export async function executeTask(taskId:string,input:TaskExecutionInput,actor:TaskActor){
 if(!taskId.trim())throw new TaskExecutionError("taskId is required.",400);
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument("house");const state=doc?.state as RuntimeState|undefined;
  const task=state?.tasks?.find(row=>row.id===taskId);
  if(!doc||!state||!task)throw new TaskExecutionError("Task not found.",404);
  const requirement=task.requirementId?await getRequirementDetail(task.requirementId):null;
  if(task.requirementId&&!requirement)throw new TaskExecutionError("Canonical Requirement is unavailable.");
  const propertyId=requirement?.propertyId||deployedPropertyId();
  if(!hasPropertyAccess(actor.profile,propertyId))throw new TaskExecutionError("Property access required.",403);
  if(requirement&&["CANCELLED","SUPERSEDED","VERIFIED"].includes(requirement.status))throw new TaskExecutionError("The Requirement is no longer active.");
  if(task.id.startsWith("frontdesk-closing-")&&["SUBMIT","VERIFY"].includes(input.action)){
   const closing=normalizeClosingReconciliationRecord((await getSharedDocument(task.id))?.state);
   if(!closing||!closingVariance(closing).reconciled)throw new TaskExecutionError("Closing variance remains unresolved. Normal task completion cannot authorize a financial adjustment or bypass reconciliation.");
  }
  const at=new Date().toISOString(),command={...input};
  if(input.action==="ADD_EVIDENCE"){
   // Physical inspection/functional proof is identified human testimony. Photo/video
   // attachment requires the separate authenticated upload registry, not a pasted id.
   if(task.evidencePolicy==="INSPECTION"||task.evidencePolicy==="FUNCTIONAL_TEST"){
    if(!input.note||input.note.trim().length<8)throw new TaskExecutionError("Record a concrete inspection or functional-test finding.",400);
    command.evidence={id:randomUUID(),kind:task.evidencePolicy,recordedAt:at,recordedById:actor.id,note:input.note.trim()};
   }else if(task.evidencePolicy==="PHOTO"||task.evidencePolicy==="VIDEO"){
    const registration=input.evidenceId?await getEvidenceRegistration(input.evidenceId):null;
    if(!registration||registration.workId!==taskId||registration.propertyId!==propertyId||registration.uploadedById!==actor.id)throw new TaskExecutionError("Registered evidence must belong to this task, property and authenticated uploader.",403);
    if(task.startedAt&&(!registration.evidence.uploadedAt||Date.parse(registration.evidence.uploadedAt)<Date.parse(task.startedAt)))throw new TaskExecutionError("Upload fresh evidence for the current work cycle.");
    const type=registration.evidence.contentType||"";if(task.evidencePolicy==="PHOTO"?!type.startsWith("image/"):!type.startsWith("video/"))throw new TaskExecutionError("Evidence does not match the published policy.",400);
    command.evidence={id:registration.evidence.id,kind:task.evidencePolicy,recordedAt:at,recordedById:actor.id,path:registration.evidence.path||undefined};
   }else throw new TaskExecutionError("No evidence is required by this task policy.",400);
  }
  const effective:TaskInstance=requirement?{...task,assignedPersonId:requirement.assignedPersonId}:task;
  const next=applyTaskExecution(effective,command,actor,at);
  // Work, response clocks and permanent semantic history share one commit.
  const audit={id:randomUUID(),time:at,occurredAt:at,type:`TASK_${input.action}`,actor:actor.name,source:"HOUSE_OS",entityType:"TASK",entityId:taskId,record:`${task.title}: ${task.status} → ${next.status}`,before:{status:task.status},after:{status:next.status,actorId:actor.id}};
  const writes:SharedWrite[]=[{scope:"house",state:{...state,tasks:state.tasks.map(row=>row.id===taskId?next:row),auditTrail:[audit,...(state.auditTrail||[])]},expectedRevision:doc.revision}];
  if(input.action==="START"&&requirement){
   const clockWrite=workStartClockWrite(await getSharedDocument(WORK_LIFECYCLE_SCOPE),requirement.id,actor.name,at);
   if(clockWrite)writes.push(clockWrite);
  }
  const saved=await saveSharedDocuments(writes,actor.name,[{id:audit.id,occurredAt:at,propertyId,eventType:`TASK_${input.action}`,source:"HOUSE_OS",entityType:"TASK",entityId:taskId,requirementId:task.requirementId,actor:actor.name,personId:actor.personId||actor.id,payload:{previousStatus:task.status,status:next.status,actorUserId:actor.id,evidenceIds:next.evidence||[],acceptedCriteria:next.acceptedCriteria||[]}}]);
  if(!saved.ok)continue;
  let projectionWarning:string|undefined;try{await getRequirementQueue();}catch{projectionWarning="Task saved; Requirement projection is temporarily unavailable.";}
  return{task:next,revision:saved.documents.find(document=>document.scope==="house")!.revision,projectionWarning};
 }
 throw new TaskExecutionError("Work changed on another device. Refresh and retry.");
}
