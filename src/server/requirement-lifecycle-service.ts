import type {Requirement} from "@/domain/requirement";
import type {FailureAttribution,RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import {applyRequirementLifecycle,effectiveRequirementOwnerPersonId,emptyRequirementLifecycle} from "@/domain/requirement-lifecycle";
import {createHash} from "node:crypto";
import {appendOperationalEvent,appendOperationalEventOnce} from "@/server/binding-store";
import {getRequirementDetail} from "@/server/requirement-engine";
import {finishLifecycleAudit,getRequirementLifecycleControl,updateRequirementLifecycleControl} from "@/server/requirement-lifecycle-store";
import {controlsFromLifecycleDocument} from "@/server/requirement-lifecycle-store";
import type {SharedDocument} from "@/server/house-store";
import {measureActionPhase} from "@/server/action-timing";

export type RequirementActor={id:string;name:string};
export type RequirementLifecycleAction=
 |{type:"ACKNOWLEDGE";note?:string}
 |{type:"START_ACTION";action:string}
 |{type:"BLOCK";blocker:string;impact:string;attemptedActions:string[];recommendedNext:string;neededUnblocker:string}
 |{type:"UNBLOCK";note:string}
 |{type:"REASSIGN";nextPersonId:string;reason:string}
 |{type:"ACCEPT_TRANSFER";note?:string}
 |{type:"EXTEND_DEADLINE";deadline:string;reason:string}
 |{type:"CANCEL";reason:string;evidence:string}
 |{type:"DEFER";reason:string;scheduledAt:string;operationalImpact:string;guestEffect:string;temporaryControl?:string}
 |{type:"ADD_DEPENDENCY";dependencyId:string;reason:string}
 |{type:"RESOLVE_DEPENDENCY";dependencyId:string;note:string}
 |{type:"DISPUTE";reason:string;evidence:string;recommendedCorrection:string}
 |{type:"RESOLVE_DISPUTE";note:string}
 |{type:"REOPEN";reason:string}
 |{type:"ATTRIBUTION";cause:FailureAttribution;reason:string;evidence:string};

const blank=(value:string|undefined)=>!value?.trim();
const meaningfulAction=(value:string)=>{const clean=value.trim().toLowerCase();if(clean.length<8)return false;return !["on it","seen","working on it","looking into it","assigned","messaged them","sent message","opened task"].includes(clean);};
const validDate=(value:string)=>Number.isFinite(Date.parse(value));

function validate(requirement:Requirement,action:RequirementLifecycleAction){
  if(action.type==="START_ACTION"&&!meaningfulAction(action.action))throw new Error("Action started requires a concrete step that materially advances the outcome.");
  if(action.type==="BLOCK"){
    if(blank(action.blocker)||blank(action.impact)||!action.attemptedActions.filter(x=>x.trim()).length||blank(action.recommendedNext)||blank(action.neededUnblocker))throw new Error("BLOCKED requires blocker, impact, attempted actions, recommended next action and needed unblocker.");
  }
  if(action.type==="UNBLOCK"&&blank(action.note))throw new Error("Unblocking requires the changed condition to be recorded.");
  if(action.type==="REASSIGN"&&(blank(action.nextPersonId)||blank(action.reason)))throw new Error("Reassignment requires the new owner and reason.");
  if(action.type==="EXTEND_DEADLINE"){
    if(requirement.policy.creationIssue)throw new Error(`Requirement ${requirement.sourceRef}: creation timestamp unresolved; ordinary extensions cannot resolve historical provenance.`);
    if(requirement.policy.deadlineIssue)throw new Error(`Requirement ${requirement.sourceRef}: historical deadline unresolved. An ordinary extension cannot resolve it; an audited historical deadline resolution is required.`);
    if(!validDate(action.deadline)||blank(action.reason))throw new Error("A valid new deadline and reason are required.");
    if(/\b(forgot|busy)\b/i.test(action.reason))throw new Error("A deadline cannot be extended merely because the work was forgotten or someone was busy.");
    if(requirement.policy.source==="PUBLISHED_STANDARD"&&requirement.policy.deadlinePolicy==="FIXED_OFFSET")throw new Error("This deadline comes from a published Standard. Change the Standard or use an authorized temporary override instead.");
  }
  if(action.type==="CANCEL"&&(blank(action.reason)||blank(action.evidence)))throw new Error("Cancellation requires reason and source/evidence.");
  if(action.type==="DEFER"){
    if(!["NORMAL","LOW"].includes(requirement.priority))throw new Error("Only NORMAL or LOW Requirements may be deferred through the normal deferral path.");
    if(blank(action.reason)||!validDate(action.scheduledAt)||blank(action.operationalImpact)||blank(action.guestEffect))throw new Error("Deferral requires reason, scheduled time, operational impact and guest effect.");
  }
  if(action.type==="ADD_DEPENDENCY"&&(blank(action.dependencyId)||action.dependencyId===requirement.id||blank(action.reason)))throw new Error("Dependency requires another Requirement and a reason.");
  if(action.type==="RESOLVE_DEPENDENCY"&&(blank(action.dependencyId)||blank(action.note)))throw new Error("Dependency resolution requires the dependency and evidence/note.");
  if(action.type==="DISPUTE"&&(blank(action.reason)||blank(action.evidence)||blank(action.recommendedCorrection)))throw new Error("A dispute requires what is wrong, evidence and recommended correction.");
  if(action.type==="RESOLVE_DISPUTE"&&blank(action.note))throw new Error("Resolving a dispute requires the review outcome.");
  if(action.type==="REOPEN"&&blank(action.reason))throw new Error("Reopening requires a reason.");
  if(action.type==="ATTRIBUTION"&&(blank(action.reason)||blank(action.evidence)))throw new Error("Attribution requires reason and evidence.");
}

function mutate(requirement:Requirement,current:RequirementLifecycleControl,action:RequirementLifecycleAction,actor:RequirementActor,at:string):RequirementLifecycleControl{
  const next={...current,dependencyIds:[...current.dependencyIds],updatedAt:at};
  switch(action.type){
    case"ACKNOWLEDGE":if(!next.firstAcknowledgedAt){next.firstAcknowledgedAt=at;next.firstAcknowledgedBy=actor.name;}break;
    case"START_ACTION":if(!next.firstActionAt){next.firstActionAt=at;next.firstActionBy=actor.name;}if(["OPEN","DEFERRED","DISPUTED"].includes(next.statusOverride||"OPEN"))next.statusOverride=undefined;break;
    case"BLOCK":next.statusOverride="BLOCKED";next.block={blocker:action.blocker.trim(),impact:action.impact.trim(),attemptedActions:action.attemptedActions.map(x=>x.trim()).filter(Boolean),recommendedNext:action.recommendedNext.trim(),neededUnblocker:action.neededUnblocker.trim(),recordedAt:at,recordedBy:actor.name};break;
    case"UNBLOCK":next.block=undefined;next.statusOverride=next.dependencyIds.length?"WAITING_DEPENDENCY":"OPEN";break;
    case"REASSIGN":{
      const currentOwner=effectiveRequirementOwnerPersonId(requirement,current),nextPersonId=action.nextPersonId.trim();
      if(current.transfer&&!current.transfer.acceptedAt&&current.transfer.nextPersonId===nextPersonId&&current.transfer.reason===action.reason.trim()&&current.transfer.transferredById===actor.id)return current;
      if(nextPersonId===currentOwner)throw new Error("The current owner cannot hand the Requirement over to themselves.");
      if(current.transfer&&!current.transfer.acceptedAt&&current.transfer.nextPersonId===nextPersonId)throw new Error("This Requirement is already awaiting acceptance from that person.");
      const previousOwnerAcceptedAt=current.transfer?.acceptedAt||current.transfer?.previousOwnerAcceptedAt;
      next.transfer={previousPersonId:currentOwner,previousOwnerAcceptedAt,nextPersonId,reason:action.reason.trim(),transferredAt:at,transferredBy:actor.name,transferredById:actor.id};
      break;
    }
    case"ACCEPT_TRANSFER":if(!next.transfer)throw new Error("No ownership transfer is waiting for acceptance.");if(next.transfer.acceptedAt)throw new Error("This ownership transfer has already been accepted.");next.transfer={...next.transfer,acceptedAt:at,acceptedBy:actor.name};break;
    case"EXTEND_DEADLINE":next.deadlineOverride={originalDeadline:current.deadlineOverride?.originalDeadline??requirement.deadline??null,deadline:action.deadline,reason:action.reason.trim(),approvedAt:at,approvedBy:actor.name,wasAlreadyLate:Boolean((current.deadlineOverride?.deadline||requirement.deadline)&&Date.parse(current.deadlineOverride?.deadline||requirement.deadline!)<Date.parse(at))};break;
    case"CANCEL":next.statusOverride="CANCELLED";next.cancellation={reason:action.reason.trim(),evidence:action.evidence.trim(),cancelledAt:at,cancelledBy:actor.name};break;
    case"DEFER":next.statusOverride="DEFERRED";next.deferral={reason:action.reason.trim(),scheduledAt:action.scheduledAt,operationalImpact:action.operationalImpact.trim(),guestEffect:action.guestEffect.trim(),temporaryControl:action.temporaryControl?.trim()||undefined,recordedAt:at,recordedBy:actor.name};break;
    case"ADD_DEPENDENCY":if(!next.dependencyIds.includes(action.dependencyId))next.dependencyIds.push(action.dependencyId);next.statusOverride="WAITING_DEPENDENCY";break;
    case"RESOLVE_DEPENDENCY":next.dependencyIds=next.dependencyIds.filter(id=>id!==action.dependencyId);if(!next.dependencyIds.length&&next.statusOverride==="WAITING_DEPENDENCY")next.statusOverride="OPEN";break;
    case"DISPUTE":next.statusOverride="DISPUTED";next.dispute={reason:action.reason.trim(),evidence:action.evidence.trim(),recommendedCorrection:action.recommendedCorrection.trim(),recordedAt:at,recordedBy:actor.name};break;
    case"RESOLVE_DISPUTE":next.dispute=undefined;if(next.statusOverride==="DISPUTED")next.statusOverride="OPEN";break;
    case"REOPEN":next.statusOverride="OPEN";next.cancellation=undefined;next.block=undefined;next.deferral=undefined;next.dispute=undefined;next.reopenedAt=at;next.reopenedBy=actor.name;break;
    case"ATTRIBUTION":next.attribution={cause:action.cause,reason:action.reason.trim(),evidence:action.evidence.trim(),recordedAt:at,recordedBy:actor.name};break;
  }
  return next;
}

const eventType=(action:RequirementLifecycleAction)=>`REQUIREMENT_${action.type}`;

export async function applyRequirementLifecycleAction(requirementId:string,action:RequirementLifecycleAction & {requestId?:string},actor:RequirementActor,context?:{retainedRequirement:Requirement;document:SharedDocument|null}){
  if(context&&context.retainedRequirement.id!==requirementId)throw new Error("Requirement context does not match.");
  const requirement=context?applyRequirementLifecycle(context.retainedRequirement,controlsFromLifecycleDocument(context.document)[requirementId]):await getRequirementDetail(requirementId,{currentDemand:false});if(!requirement)throw new Error("Requirement not found.");
  const id=action.requestId;
  if(id!==undefined&&(typeof id!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)))throw Error("Invalid lifecycle submission reference.");
  if(id===undefined)validate(requirement,action);
  const at=new Date().toISOString();
  const beforeControl=(context?controlsFromLifecycleDocument(context.document)[requirementId]:await getRequirementLifecycleControl(requirementId))||emptyRequirementLifecycle(requirementId,requirement.createdAt);
  const makeAudit=(previous:RequirementLifecycleControl,current:RequirementLifecycleControl)=>{
    const from=applyRequirementLifecycle(requirement,previous),to=applyRequirementLifecycle(requirement,current);
    const personId=action.type==="REASSIGN"||action.type==="ACCEPT_TRANSFER"?current.transfer?.nextPersonId:to.assignedPersonId;
    return {occurredAt:at,propertyId:requirement.propertyId,eventType:eventType(action),source:"HOUSE_OS",sourceRef:requirement.sourceRef,entityType:requirement.subjectType,entityId:requirement.subjectId,requirementId:requirement.id,personId,actor:actor.name,correlationId:requirement.key,payload:{actionType:action.type,action,previousEffectiveStatus:from.status,effectiveStatus:to.status,previousOwnerPersonId:from.assignedPersonId||null,effectiveOwnerPersonId:to.assignedPersonId||null,originalCreatedAt:requirement.createdAt,originalDeadline:previous.deadlineOverride?.originalDeadline??requirement.deadline??null,currentDeadline:to.deadline??null,currentControl:current}};
  };
  const key=id&&createHash("sha256").update(JSON.stringify([requirement.propertyId,requirement.id,actor.id,id])).digest("hex");
  const eventId=key&&[key.slice(0,8),key.slice(8,12),"5"+key.slice(13,16),"8"+key.slice(17,20),key.slice(20,32)].join("-");
  const operation=key&&eventId?{key,fingerprint:createHash("sha256").update(JSON.stringify(action,Object.keys(action).sort())).digest("hex"),
    audit:(before:RequirementLifecycleControl,after:RequirementLifecycleControl)=>{const event=makeAudit(before,after);return{...event,id:eventId,payload:{...event.payload,operationId:id}};}}:undefined;
  const result=await updateRequirementLifecycleControl(requirementId,actor.name,current=>{if(id!==undefined)validate(requirement,action);return mutate(requirement,current,action,actor,at);},context?.document,operation);
  const effective=applyRequirementLifecycle(requirement,result.control);
  if(operation&&result.audit){
    await measureActionPhase("lifecycle_audit",()=>appendOperationalEventOnce(result.audit!,"replayed-operation"));
    await finishLifecycleAudit(result.document,operation.key,actor.name).catch(()=>undefined);
  }
  else if(!operation&&result.changed)await measureActionPhase("lifecycle_audit",()=>appendOperationalEvent(makeAudit(result.previousControl||beforeControl,result.control)));
  // Internal CAS seed only: ordinary lifecycle API responses keep their existing shape.
  return{requirement:effective,control:result.control,...(context?{document:result.document}:{})};
}
