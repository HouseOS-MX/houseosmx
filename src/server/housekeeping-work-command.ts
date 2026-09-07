import {applyHousekeepingWorkAction,type HousekeepingWorkAction} from "@/domain/housekeeping-workflow";
import {effectiveCloudbedsWorkState} from "@/domain/cloudbeds-readiness";
import {cloudbedsRequirementSourceRef,cloudbedsWorkScope,normalizeCloudbedsWorkRecord,type CloudbedsWorkItem} from "@/domain/cloudbeds-work";
import type {TurnoverAcceptanceCriterionId} from "@/domain/turnover-acceptance";
import type {Requirement} from "@/domain/requirement";
import {getSharedDocument,saveSharedDocuments} from "@/server/house-store";
import {workStartClockWrite,WORK_LIFECYCLE_SCOPE} from "@/server/work-start-commit";
import type {SharedWrite} from "@/server/shared-commit";

/** Permission/source checks are made by the route; snapshot assertions close its
 * House/Tools check-to-write window without reusing a newer unchecked revision. */
export async function commitHousekeepingWork(input:{date:string;item:CloudbedsWorkItem;action:HousekeepingWorkAction;actorName:string;actorId:string;reason?:string;acceptanceCriteria?:readonly TurnoverAcceptanceCriterionId[];requirement:Requirement;assertions?:SharedWrite[]}){
 const {date,item,action,actorName,actorId,reason,acceptanceCriteria,requirement}=input;
 if(item.workReleased===false||item.roomOccupied||item.roomBlocked)throw new Error("The physical bed is not released for work.");
 const scope=cloudbedsWorkScope(date),workId=item.id;
 for(let attempt=0;attempt<4;attempt++){
  const currentDoc=await getSharedDocument(scope),record=normalizeCloudbedsWorkRecord(currentDoc?.state);
  const previous=effectiveCloudbedsWorkState(item,record[workId]??{status:"OPEN",evidence:[]}),at=new Date().toISOString();
  const next=applyHousekeepingWorkAction(previous,action,actorName,reason,at,acceptanceCriteria,actorId);
  const writes:SharedWrite[]=[{scope,state:{...record,[workId]:next},expectedRevision:currentDoc?.revision||0},...(input.assertions||[])];
  if(action==="START"){
   const clocks=workStartClockWrite(await getSharedDocument(WORK_LIFECYCLE_SCOPE),requirement.id,actorName,at);
   if(clocks)writes.push(clocks);
  }
  const saved=await saveSharedDocuments(writes,actorName,[{occurredAt:at,propertyId:requirement.propertyId,eventType:action==="VERIFY"?"TURNOVER_VERIFIED_READY":action==="REJECT"?"TURNOVER_VERIFICATION_REJECTED":`TURNOVER_${action}`,source:"HOUSE_OS",sourceRef:cloudbedsRequirementSourceRef(item),entityType:requirement.subjectType,entityId:requirement.subjectId,requirementId:requirement.id,personId:requirement.assignedPersonId,actor:actorName,correlationId:requirement.key,payload:{action,actorUserId:actorId,workId,reservationID:item.reservationID,roomID:item.roomID,roomMoveId:item.roomMoveId||null,previousWorkStatus:previous.status,status:next.status,reason:next.rejectionReason||null,verifier:next.verifier||null,acceptanceStandard:next.acceptance?.standard||null,acceptanceCriteria:next.acceptance?.criteria||[],verifiedAt:next.acceptance?.verifiedAt||null,originalCreatedAt:requirement.createdAt,deadline:requirement.deadline||null}}]);
  if(saved.ok)return{previous,next};
  if((input.assertions||[]).some(assertion=>assertion.scope===saved.conflictScope))throw new Error("House or Maintenance truth changed while acting. Refresh before retrying.");
 }
 throw new Error("Housekeeping work changed on another device. Refresh and retry.");
}
