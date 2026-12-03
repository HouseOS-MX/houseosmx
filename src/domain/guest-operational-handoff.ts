import type {GuestCase} from './types';
import type {Requirement} from './requirement';
export function operationalHandoffRequirement(row:GuestCase,propertyId:string):Requirement|null{
 const handoff=row.operationalHandoff;if(!handoff)return null;
 const restored=row.operationalOutcome==='RESTORED'&&Boolean(row.operationalOutcomeAt&&row.operationalOutcomeBy&&row.operationalOutcomeNote);
 return {id:handoff.requirementId,key:`${propertyId}:guest-ops:${row.id}:${handoff.operationId}`,propertyId,source:'GUEST',sourceRef:row.id,subjectType:'GUEST_CASE',subjectId:row.id,guestCaseId:row.id,
  observation:'Guest case operational handoff',requiredOutcome:handoff.instruction,priority:row.severity==='critical'?'CRITICAL':row.severity==='high'?'HIGH':'NORMAL',
  status:restored?'VERIFIED':'ASSIGNED',ownerFunction:'Front Desk',assignedPersonId:handoff.senderPersonId,
  policy:{source:'SOURCE_TRUTH',guestOperationalHandoff:{operationId:handoff.operationId,caseId:row.id},guestCaseVersion:row.lifecycleVersion??0,evidencePolicy:[],verificationPolicy:'SOURCE',independentVerification:false,deadlinePolicy:'NONE',escalationPolicy:[]},
  evidenceIds:[],createdAt:handoff.requestedAt,updatedAt:handoff.requestedAt,
  ...(restored?{verification:{result:'VERIFIED',verifiedAt:row.operationalOutcomeAt!,verifiedBy:row.operationalOutcomeBy,reason:row.operationalOutcomeNote}}:{})};
}
