import {applyGuestRecoveryAction,type GuestRecoveryAction} from './guest-recovery';
import type {GuestCase} from './types';
import {applyGuestConductAction,guestConductDefinition,guestConductNotification,guestConductOutcome,guestConductOwner,guestConductRequiredActions,guestConductSeverity,isGuestConductOffense,notificationEvent,type GuestConductAction,type GuestConductOffense} from './guest-conduct';

export const CONDUCT_CATEGORY='Guest Conduct & Safety';
export const currentConduct=(row:GuestCase|undefined)=>row?.category===CONDUCT_CATEGORY?row.conduct:undefined;
export function conductResolutionPrerequisite(row:GuestCase){
 const conduct=currentConduct(row);
 if(!conduct||row.status==='RESOLVED')return 'Only an active governed conduct incident can be resolved.';
 if(!conduct.policyLevel||![1,2,3,4].includes(conduct.policyLevel))return 'Management classification is required before resolution.';
 const response={1:['VERBAL_WARNING_RECORDED','verbal warning'],2:['FINAL_WARNING_RECORDED','final warning'],3:['REMOVAL_OUTCOME_RECORDED','removal outcome'],4:['EMERGENCY_RESPONSE_RECORDED','emergency response']} as const;
 const [outcome,label]=response[conduct.policyLevel];
 if(conduct.outcome!==outcome)return `Record the required policy response (${label}) before resolving this incident.`;
 if(row.containment||row.blockedUnitIds?.length||row.followUpStatus==='DUE'||conduct.blacklistReview==='MANAGEMENT_REVIEW_REQUIRED')return 'Independent containment, follow-up or management review remains outstanding.';
 return null;
}
export type CaseTransition=GuestConductAction|GuestRecoveryAction
 |{type:'RESOLVE_CONDUCT';note:string}
 |{type:'REOPEN_CASE';note:string}
 |{type:'RECLASSIFY_CASE';category:typeof CONDUCT_CATEGORY|'Safety';reason:string;evidenceReference:string;offense?:GuestConductOffense;occurredAt?:string};
export type CaseMutation={operationId:string;expectedVersion:number};
export type CaseHistory={operationId:string;request:string;actorId:string;actorName:string;at:string;action:string;reason:string;evidenceReference?:string;warningAudit?:{reservationID?:string;occurredAt:string;blacklistReview:string};from:{category:string;status:GuestCase['status'];level:number|null;offense:string|null;outcome:string|null};to:{category:string;status:GuestCase['status'];level:number|null;offense:string|null;outcome:string|null}};
const snapshot=(row:GuestCase)=>({category:row.category,status:row.status,level:currentConduct(row)?.policyLevel??null,offense:currentConduct(row)?.offense??null,outcome:currentConduct(row)?.outcome??null});
const concrete=(value:string|undefined,label:string)=>{const text=value?.trim()||'';if(text.length<5)throw new Error(`${label} requires concrete evidence (at least five characters).`);return text};
export function assertCaseMutation(row:GuestCase,mutation:CaseMutation,action:CaseTransition,actorId:string){
 if(!mutation.operationId||mutation.operationId.length>100||!Number.isSafeInteger(mutation.expectedVersion)||mutation.expectedVersion<0)throw new Error('A valid operation ID and expected case version are required.');
 const prior=row.lifecycleHistory?.find(entry=>entry.operationId===mutation.operationId);
 if(prior){if(prior.request!==JSON.stringify(action)||prior.actorId!==actorId)throw new Error('Operation ID already belongs to a different action.');return 'REPLAY' as const;}
 if((row.lifecycleVersion??0)!==mutation.expectedVersion)throw new Error('Case changed on another device. Refresh before deciding the next action.');
 return 'NEW' as const;
}
/** Conservative inventory: wording is never evidence of a conduct offense. */
export function safetyReview(row:GuestCase){
 if(row.category!=='Safety'&&row.category!=='Guest behavior')return null;
 if(row.lifecycleHistory?.some(x=>x.action==='RECLASSIFY_CASE'&&x.to.category==='Safety'))return{classification:'REVIEWED_SAFETY',automatic:false,reason:'Management retained Safety with an explicit evidence-backed review. Independent obligations remain governed.'};
 if(row.containment||row.blockedUnitIds?.length)return{classification:'PROTECTED_SAFETY',automatic:false,reason:'Independent containment or blocked units must remain governed.'};
 if(row.conduct&&row.category==='Safety'&&!row.lifecycleHistory?.some(x=>x.to.category==='Safety'))return{classification:'STRUCTURED_CONDUCT_REVIEW',automatic:false,reason:'Structured conduct evidence exists; management must confirm the current classification and reason.'};
 return{classification:'MANAGEMENT_REVIEW_REQUIRED',automatic:false,reason:'Category or free text alone does not establish a conduct offense or clear a Safety obligation.'};
}
export function applyCaseTransition(row:GuestCase,action:CaseTransition,mutation:CaseMutation,actor:{id:string;displayName:string},at:string):GuestCase{
 if(assertCaseMutation(row,mutation,action,actor.id)==='REPLAY')return row;
 let next:GuestCase;const conduct=currentConduct(row);
 const reason='reason' in action?action.reason:'note' in action?action.note:'';
 if(action.type==='CLOSE_GUEST_CASE'||action.type==='START_CARE'||action.type==='ROUTE_OPERATIONAL_CAUSE'||action.type==='MARK_OPERATIONAL_RESTORED'||action.type==='COMPLETE_FOLLOW_UP'){
  if(conduct||row.category===CONDUCT_CATEGORY||row.category==='Guest behavior'||(row.conduct&&!row.lifecycleHistory?.some(h=>h.action==='RECLASSIFY_CASE'&&h.to.category==='Safety')))throw new Error('Conduct evidence requires governed classification and lifecycle controls.');
  if(row.category==='No-show')throw new Error('No-show is source-owned.');
  next=applyGuestRecoveryAction(row,action,actor.displayName,at,actor.id);
 }else if(action.type==='REOPEN_CASE'){
  concrete(action.note,'Reopening reason');if(row.status!=='RESOLVED')throw new Error('Only a resolved case can be reopened.');
  if(!conduct&&row.category!=='Safety'&&row.category!=='Guest behavior')throw new Error('This category does not support this transition.');
  next={...row,status:'OPEN',guestOutcome:'UNKNOWN',operationalOutcome:'UNCONFIRMED',followUpStatus:row.followUpStatus==='DUE'?'DUE':'NOT_REQUIRED',followUpDue:row.followUpStatus==='DUE'?row.followUpDue:undefined,conduct:conduct?{...conduct,outcome:guestConductOutcome(conduct.policyLevel)}:row.conduct};
 }else if(action.type==='RESOLVE_CONDUCT'){
  concrete(action.note,'Resolution evidence');
  const prerequisite=conductResolutionPrerequisite(row);if(prerequisite)throw new Error(prerequisite);
  next={...row,status:'RESOLVED',conductResolution:{at,actorId:actor.id,actorName:actor.displayName,note:action.note.trim()}};
 }else if(action.type==='RECLASSIFY_CASE'){
  concrete(action.reason,'Classification reason');concrete(action.evidenceReference,'Classification evidence');
  if(!['Safety','Guest behavior',CONDUCT_CATEGORY].includes(row.category)||!['Safety',CONDUCT_CATEGORY].includes(action.category))throw new Error('Unsupported category transition.');
  if(row.noShow||row.containment||row.blockedUnitIds?.length)throw new Error('Protected Safety or inventory state cannot be reclassified here.');
  if(action.category==='Safety'){
   if(row.category!=='Safety'&&(!conduct||row.status!=='RESOLVED'))throw new Error('Unresolved conduct cannot leave the governed conduct workflow. Resolve its obligations first.');
   next={...row,category:'Safety'}; // conduct evidence remains historical; no obligation is created or cleared.
  }else{
   if(row.status==='RESOLVED')throw new Error('Reopen the case before reassessing current conduct.');
   if(!action.offense||!isGuestConductOffense(action.offense))throw new Error('An explicit governed offense is required; do not infer it from wording.');
   const definition=guestConductDefinition(action.offense),level=definition.level;
   if(conduct&&conduct.policyLevel!==null&&(level===null||level<conduct.policyLevel))throw new Error('A weaker classification cannot replace an unresolved stronger policy obligation.');
   const occurredAt=conduct?.occurredAt||action.occurredAt||'';
   // An explicitly unknown original time must never block escalation of a recorded incident.
   const unknownTime=conduct&&row.intake?.happened.precision==='unknown'&&!occurredAt;
   if(!unknownTime&&(!occurredAt||!/^\d{4}-\d{2}-\d{2}T/.test(occurredAt)||!Number.isFinite(Date.parse(occurredAt))))throw new Error('Evidence must establish the occurrence timestamp.');
   const base=conduct||row.conduct;
   next={...row,category:CONDUCT_CATEGORY,severity:guestConductSeverity(level),guestOwner:guestConductOwner(level),opsOwner:guestConductOwner(level),conduct:{...base,propertyId:base?.propertyId||'8335835769864192',reservationID:row.reservationID||'',offense:action.offense,offenseLabel:definition.label,policyLevel:level,classificationState:level===null?'MANAGEMENT_REVIEW_REQUIRED':'POLICY_ASSIGNED',description:base?.description||row.detail,qualifiers:base?.qualifiers||{},reportingActor:base?.reportingActor||{id:actor.id,displayName:actor.displayName},occurredAt,createdAt:base?.createdAt||at,managementNotification:guestConductNotification(level),requiredActions:[...guestConductRequiredActions(level)],evidenceReferences:[...(base?.evidenceReferences||[]),action.evidenceReference.trim()],witnessReferences:base?.witnessReferences||[],actionsTaken:base?.actionsTaken||[],outcome:guestConductOutcome(level),previousIncidentIds:base?.previousIncidentIds||[],blacklistReview:base?.blacklistReview||'NOT_REQUIRED',futureManagementNotification:level!==null&&level>=3?notificationEvent():undefined}};
   if(!next.reservationID)throw new Error('Retained reservation identity is required for reclassification.');
  }
 }else{
  if(!conduct)throw new Error('This is not a current governed conduct incident.');
  if(row.status==='RESOLVED'&&!['ADD_EVIDENCE_REFERENCE','ADD_WITNESS_REFERENCE','RECORD_BLACKLIST_REVIEW'].includes(action.type))throw new Error('Reopen the incident before recording a new policy action.');
  const updated=applyGuestConductAction(conduct,action,actor,at);
  next={...row,conduct:updated,severity:guestConductSeverity(updated.policyLevel),guestOwner:guestConductOwner(updated.policyLevel),opsOwner:guestConductOwner(updated.policyLevel)};
 }
 if(currentConduct(next))next={...next,immediateAction:next.conduct!.policyLevel===null?'MANAGEMENT REVIEW REQUIRED':`POLICY LEVEL ${next.conduct!.policyLevel} · ${next.conduct!.requiredActions[0]}`};
 const history:CaseHistory={...mutation,request:JSON.stringify(action),actorId:actor.id,actorName:actor.displayName,at,action:action.type,reason,evidenceReference:'evidenceReference' in action?action.evidenceReference.trim():undefined,from:snapshot(row),to:snapshot(next)};
 if(action.type==='RECORD_VERBAL_WARNING'&&next.conduct){
  history.warningAudit={reservationID:next.reservationID,occurredAt:next.conduct.occurredAt,blacklistReview:next.conduct.blacklistReview};
 }
 return{...next,lifecycleVersion:(row.lifecycleVersion??0)+1,lifecycleHistory:[...(row.lifecycleHistory||[]),history]};
}
