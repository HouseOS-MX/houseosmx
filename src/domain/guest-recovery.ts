import type {GuestCase,GuestCaseStatus,GuestOperationalOutcome,GuestOutcome} from "@/domain/types";
import type {RequirementStatus,RequirementVerification} from "@/domain/requirement";
import {closeRoutineLateCheckout,routineLateCheckout} from "./late-checkout-workflow";

export type GuestRecoveryAction=
 |{type:"CLOSE_GUEST_CASE";outcome:DeskClosureOutcome;note:string}
 |{type:"START_CARE"}
 |{type:"ROUTE_OPERATIONAL_CAUSE";recipientPersonId?:string;instruction?:string}
 |{type:"MARK_OPERATIONAL_RESTORED";note:string;followUpDue:string}
 |{type:"COMPLETE_FOLLOW_UP";outcome:Exclude<GuestOutcome,"UNKNOWN">;note:string;nextFollowUpDue?:string};

const text=(value:string|undefined)=>value?.trim()||"";
export type DeskClosureOutcome="HANDLED_AT_DESK"|"GUEST_CONFIRMED_RECOVERY";
const deskCaseCategories=new Set(["Request","Special Request","Complaint","Guest request","Guest complaint","Lost & Found","Noise","Cleanliness","Bathroom","Room / bed","Payment","Wi-Fi","Activity / event","Staff interaction","Service recovery","Other"]);
export const routineCareCategory=(category:string)=>deskCaseCategories.has(category);
export function deskCaseCanClose(row:GuestCase){
 const atDesk=["OPEN","RECOVERY_IN_PROGRESS"].includes(row.status)||(row.status==="WAITING_OPS"&&!row.operationalHandoff);
 return atDesk&&canUseDeskClosure(row);
}
function canUseDeskClosure(row:GuestCase){
 return deskCaseCategories.has(row.category)
  &&!row.noShow&&!row.conduct&&!row.cleaningObstruction&&!row.containment&&!row.blockedUnitIds?.length
  &&!row.commissioningDisposition&&!row.followUpDue&&row.followUpStatus!=="DUE"&&row.guestOutcome!=="NOT_RECOVERED";
}
/** A recorded desk disposition can end follow-up without proving guest recovery. */
export function deskClosureWithoutFollowUp(row:GuestCase){
 const closure=row.caseClosure;
 return row.status==="RESOLVED"&&closure?.outcome==="HANDLED_AT_DESK"&&row.followUpStatus==="NOT_REQUIRED"
  &&canUseDeskClosure(row)&&!row.operationalHandoff&&!!closure.actorId?.trim()&&!!closure.note?.trim()
  &&preciseIso(closure.at)&&Date.parse(closure.at)>=Date.parse(row.time);
}
const preciseIso=(value:string|undefined)=>Boolean(value&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value)));

export function guestOperationalOutcome(caseRecord:GuestCase):GuestOperationalOutcome{
 return caseRecord.operationalOutcome||"UNCONFIRMED";
}

export function guestRecoverySatisfied(caseRecord:GuestCase){
 return caseRecord.status==="RESOLVED"&&caseRecord.guestOutcome==="RECOVERED";
}

/** Guest success is a separately verified outcome. Technical restoration never
 * makes a Guest Requirement VERIFIED by itself. A failed follow-up remains a
 * visible failed Requirement while another recovery attempt stays open. */
export function guestCaseRequirementStatus(caseRecord:GuestCase):RequirementStatus{
 if(caseRecord.guestOutcome==="NOT_RECOVERED")return"REJECTED";
 if(guestRecoverySatisfied(caseRecord))return"VERIFIED";
 if(caseRecord.status==="RESOLVED"||caseRecord.status==="FOLLOW_UP_PENDING")return"WAITING_VERIFICATION";
 if(caseRecord.status==="RECOVERY_IN_PROGRESS"||caseRecord.status==="WAITING_OPS")return"IN_PROGRESS";
 return"OPEN";
}

/**
 * Source outcome and governed work are two independent gates. When the guest has
 * explicitly confirmed recovery but a published Standard also requires checklist
 * verification, retain the guest confirmation as verification evidence while the
 * Requirement itself stays WAITING_VERIFICATION. This prevents a source-terminal
 * state from disappearing from the active queue before governed work is checked.
 */
export function guestCaseRequirementProjection(caseRecord:GuestCase,requiresGovernedWork=false):{status:RequirementStatus;verification?:RequirementVerification}{
 if(caseRecord.conduct&&caseRecord.conductResolution&&caseRecord.status==="RESOLVED"){const r=caseRecord.conductResolution;return{status:requiresGovernedWork?"WAITING_VERIFICATION":"VERIFIED",verification:{result:"VERIFIED",verifiedAt:r.at,verifiedBy:r.actorName,reason:r.note}};}
 if(requiresGovernedWork&&caseRecord.status==="RESOLVED"&&(caseRecord.category==="No-show"||caseRecord.category==="Late checkout"))return{status:"WAITING_VERIFICATION",verification:{result:"VERIFIED",verifiedAt:caseRecord.noShow?.resolutionSubmittedAt||caseRecord.operationalOutcomeAt||caseRecord.time,verifiedBy:caseRecord.noShow?.resolutionSubmittedBy||caseRecord.operationalOutcomeBy,reason:"Source condition cleared; governed consequence verification remains required"}};
 const sourceStatus=guestCaseRequirementStatus(caseRecord);
 if(sourceStatus==="VERIFIED"){
  const verification:RequirementVerification={result:"VERIFIED",verifiedAt:caseRecord.guestOutcomeAt||caseRecord.time,verifiedBy:caseRecord.guestOutcomeBy,reason:"Guest explicitly confirmed recovery"};
  return{status:requiresGovernedWork?"WAITING_VERIFICATION":"VERIFIED",verification};
 }
 if(sourceStatus==="REJECTED")return{status:"REJECTED",verification:{result:"REJECTED",verifiedAt:caseRecord.guestOutcomeAt||caseRecord.time,verifiedBy:caseRecord.guestOutcomeBy,reason:caseRecord.followUpNote||"Guest explicitly reported that recovery was not achieved"}};
 return{status:sourceStatus};
}

export function assertGuestRecoveryAction(caseRecord:GuestCase,action:GuestRecoveryAction){
 if(action.type==="CLOSE_GUEST_CASE"){
  if(!deskCaseCanClose(caseRecord))throw new Error("Complete the outstanding case workflow before closure.");
  if(!["HANDLED_AT_DESK","GUEST_CONFIRMED_RECOVERY"].includes(action.outcome)||text(action.note).length<5)throw new Error("Select the actual outcome and record a closure note.");
 }
 if(action.type==="START_CARE"&&caseRecord.status!=="OPEN")throw new Error("Guest care can start only from an OPEN case.");
 if(action.type==="ROUTE_OPERATIONAL_CAUSE"&&caseRecord.status!=="RECOVERY_IN_PROGRESS"){
  const legacyUnassigned=caseRecord.status==='WAITING_OPS'&&!caseRecord.operationalHandoff&&caseRecord.operationalOutcome!=='RESTORED'&&Boolean(action.recipientPersonId?.trim())&&(action.instruction?.trim().length??0)>=5;
  if(!legacyUnassigned)throw new Error("Operational cause can be routed only after guest care has started, or explicitly assigned from a legacy unassigned Waiting Ops case.");
 }
 if(action.type==="MARK_OPERATIONAL_RESTORED"){
  if(caseRecord.status!=="WAITING_OPS")throw new Error("Operational restoration can be recorded only while the case is waiting on the operational cause.");
  if(text(action.note).length<5)throw new Error("Operational restoration requires a concrete verification note.");
  if(!preciseIso(action.followUpDue))throw new Error("Guest follow-up requires a precise ISO deadline. Do not invent or use an ambiguous time.");
 }
 if(action.type==="COMPLETE_FOLLOW_UP"){
  if(caseRecord.status!=="FOLLOW_UP_PENDING"&&!(routineLateCheckout(caseRecord)&&action.outcome==="RECOVERED"&&caseRecord.status!=="RESOLVED"))throw new Error("Guest outcome can be recorded only from FOLLOW_UP_PENDING.");
  if(action.outcome!=="RECOVERED"&&action.outcome!=="NOT_RECOVERED")throw new Error("Follow-up must explicitly record RECOVERED or NOT_RECOVERED.");
  if(text(action.note).length<5)throw new Error("Guest follow-up requires a concrete note describing what the guest confirmed.");
  if(action.outcome==="NOT_RECOVERED"&&!preciseIso(action.nextFollowUpDue))throw new Error("A NOT_RECOVERED outcome must carry a precise next follow-up deadline. Failure cannot silently close the guest outcome.");
 }
}

export function applyGuestRecoveryAction(caseRecord:GuestCase,action:GuestRecoveryAction,actor:string,at:string,actorId?:string):GuestCase{
 assertGuestRecoveryAction(caseRecord,action);
 if(action.type==="CLOSE_GUEST_CASE"){
  if(!actorId)throw new Error("Case closure requires a verified operator.");
  const note=text(action.note);
  const next={...caseRecord,status:"RESOLVED" as const,caseClosure:{at,actorId,actorName:actor,outcome:action.outcome,note}};
  if(action.outcome==="HANDLED_AT_DESK")return next;
  return {...next,guestOutcome:"RECOVERED",guestOutcomeBy:actor,guestOutcomeAt:at,followUpNote:note,
   followUpStatus:"COMPLETED",followUpHistory:[...(caseRecord.followUpHistory??[]),{outcome:"RECOVERED",note,recordedBy:actor,recordedAt:at}]};
 }
 if(action.type==="COMPLETE_FOLLOW_UP"&&action.outcome==="RECOVERED"&&routineLateCheckout(caseRecord))return closeRoutineLateCheckout(caseRecord,action.note,actor,at);
 if(action.type==="START_CARE")return{...caseRecord,status:"RECOVERY_IN_PROGRESS",guestOutcome:caseRecord.guestOutcome||"UNKNOWN"};
 if(action.type==="ROUTE_OPERATIONAL_CAUSE")return{...caseRecord,status:"WAITING_OPS",operationalOutcome:"UNCONFIRMED"};
 if(action.type==="MARK_OPERATIONAL_RESTORED")return{...caseRecord,status:"FOLLOW_UP_PENDING",operationalOutcome:"RESTORED",operationalOutcomeNote:text(action.note),operationalOutcomeAt:at,operationalOutcomeBy:actor,followUpStatus:"DUE",followUpDue:action.followUpDue,guestOutcome:"UNKNOWN"};
 const attempt={outcome:action.outcome,note:text(action.note),recordedAt:at,recordedBy:actor} as const;
 const history=[...(caseRecord.followUpHistory||[]),attempt];
 if(action.outcome==="RECOVERED")return{...caseRecord,status:"RESOLVED",followUpStatus:"COMPLETED",guestOutcome:"RECOVERED",guestOutcomeAt:at,guestOutcomeBy:actor,followUpNote:attempt.note,followUpHistory:history};
 return{...caseRecord,status:"FOLLOW_UP_PENDING",followUpStatus:"DUE",followUpDue:action.nextFollowUpDue,guestOutcome:"NOT_RECOVERED",guestOutcomeAt:at,guestOutcomeBy:actor,followUpNote:attempt.note,followUpHistory:history};
}

export function guestRecoveryStateLabel(caseRecord:GuestCase){
 const operational=guestOperationalOutcome(caseRecord);
 const guest=caseRecord.guestOutcome||"UNKNOWN";
 return{operational,guest,successful:guestRecoverySatisfied(caseRecord),status:caseRecord.status as GuestCaseStatus};
}
