import {hasPermission,type AccessProfile} from "@/config/access/permissions";
import type {EvidencePolicy,TaskInstance} from "@/domain/types";

export type TaskActor={id:string;name:string;personId:string|null;profile:AccessProfile};
export type TaskEvidenceRecord={id:string;kind:Exclude<EvidencePolicy,"NONE">;recordedById:string;recordedAt:string;note?:string;path?:string};
export type TaskExecutionAction="START"|"ADD_EVIDENCE"|"SUBMIT"|"VERIFY"|"REJECT";
export type TaskExecutionInput={action:TaskExecutionAction;note?:string;acceptanceCriteria?:string[];evidenceId?:string;evidence?:TaskEvidenceRecord};

export class TaskExecutionError extends Error{constructor(message:string,readonly status=409){super(message);}}
const required=(ok:boolean,message:string,status=409)=>{if(!ok)throw new TaskExecutionError(message,status);};
const manages=(actor:TaskActor)=>hasPermission(actor.profile,"RESPONSIBLE_PERSON_SET");
const canExecute=(task:TaskInstance,actor:TaskActor)=>hasPermission(actor.profile,"SHIFT_EXECUTION")&&(!task.assignedPersonId||task.assignedPersonId===actor.personId||manages(actor));
const hasFreshEvidence=(task:TaskInstance)=>(task.evidenceRecords||[]).some(row=>row.kind===task.evidencePolicy&&Boolean(row.recordedById)&&Number.isFinite(Date.parse(row.recordedAt))&&Boolean(task.startedAt)&&Date.parse(row.recordedAt)>=Date.parse(task.startedAt!));
const canVerify=(task:TaskInstance,actor:TaskActor)=>{
 if(task.verificationPolicy==="SYSTEM")return false;
 if(task.verificationPolicy==="OWNER")return actor.profile.permissions==="ALL"||hasPermission(actor.profile,"USER_FULL_ACCESS_GRANT");
 if(task.verificationPolicy==="SELF")return canExecute(task,actor);
 if(task.verificationPolicy==="PEER")return hasPermission(actor.profile,"SHIFT_EXECUTION");
 return manages(actor)||(task.function==="Cleaning"&&hasPermission(actor.profile,"BED_READY_VERIFY"))||(task.function==="Maintenance"&&hasPermission(actor.profile,"MAINTENANCE_VERIFY"));
};

/** Pure command contract. Caller supplies authenticated identity; browser-supplied
 * actor names/status snapshots are never inputs. Uploaded evidence is resolved by
 * the service, not trusted from a JSON body.
 */
export function applyTaskExecution(task:TaskInstance,input:TaskExecutionInput,actor:TaskActor,at=new Date().toISOString()):TaskInstance{
 required(Boolean(actor.id&&actor.name),"Authenticated individual identity required.",403);
 required(Number.isFinite(Date.parse(at)),"Valid action timestamp required.");
 const verificationAction=input.action==="VERIFY"||input.action==="REJECT";
 required(verificationAction?canVerify(task,actor):canExecute(task,actor),"Task action is not authorized for this person.",403);
 if(input.action==="START"){
  required(task.status==="OPEN"||task.status==="REJECTED","Work must be open or rejected before starting.");
  return{...task,status:"IN_PROGRESS",startedById:actor.id,startedAt:at,submittedById:undefined,submittedAt:undefined,verifiedById:undefined,verifiedAt:undefined,verifier:undefined,rejectionReason:undefined,acceptedCriteria:undefined};
 }
 if(input.action==="ADD_EVIDENCE"){
  required(task.status==="IN_PROGRESS","Attach evidence while work is in progress.");
  const proof=input.evidence;
  required(Boolean(proof&&proof.id&&proof.recordedById===actor.id&&proof.recordedAt===at),"Evidence must be recorded by the authenticated actor.");
  if(!proof)throw new TaskExecutionError("Evidence required.");
  required(proof.kind===task.evidencePolicy,"Evidence must match the published task policy.");
  return{...task,evidence:[...new Set([...(task.evidence||[]),proof.id])],evidenceRecords:[...(task.evidenceRecords||[]).filter(row=>row.id!==proof.id),proof]};
 }
 if(input.action==="SUBMIT"){
  required(task.status==="IN_PROGRESS","Start work before submitting it.");
  required(Boolean(task.startedById),"Legacy work must be started through the canonical action path.");
  if(task.evidencePolicy!=="NONE")required(hasFreshEvidence(task),"The published evidence policy must be satisfied before submission.");
  return{...task,status:"SUBMITTED",submittedById:actor.id,submittedAt:at,verifier:undefined,verifiedById:undefined,verifiedAt:undefined,rejectionReason:undefined};
 }
 required(task.status==="SUBMITTED","Only submitted work can be inspected.");
 if(input.action==="REJECT"){
  required(Boolean(input.note?.trim()),"Rejection requires a concrete failed condition.");
  return{...task,status:"REJECTED",rejectionReason:input.note!.trim(),verifier:actor.name,verifiedById:actor.id,verifiedAt:at,acceptedCriteria:undefined};
 }
 required(Boolean(task.submittedById),"Submitter identity is unverified. Reject for rework and resubmit through the canonical path.");
 if(task.verificationPolicy!=="SELF")required(task.submittedById!==actor.id&&task.startedById!==actor.id,"Independent verification requires a different authenticated person.",403);
 else required(task.submittedById===actor.id||manages(actor),"Self-verification belongs to the submitter.",403);
 const checks=new Set(input.acceptanceCriteria||[]);
 required(task.acceptanceCriteria.every(criterion=>checks.has(criterion))&&[...checks].every(criterion=>task.acceptanceCriteria.includes(criterion)),"Every published acceptance criterion must be explicitly confirmed.");
 if(task.evidencePolicy!=="NONE")required(hasFreshEvidence(task),"Required evidence is missing.");
 return{...task,status:"VERIFIED",verifier:actor.name,verifiedById:actor.id,verifiedAt:at,rejectionReason:undefined,acceptedCriteria:[...task.acceptanceCriteria]};
}
