import {hasPermission,hasPropertyAccess,type AccessProfile,type Permission} from '@/config/access/permissions';
import {CONDUCT_CATEGORY,conductResolutionPrerequisite,currentConduct} from './guest-case-lifecycle';
import {routineLateCheckout} from './late-checkout-workflow';
import {deskCaseCanClose,type GuestRecoveryAction} from './guest-recovery';
import type {GuestConductAction} from './guest-conduct';
import type {GuestCase} from './types';

export const guestCaseProperty='8335835769864192';
export const guestCaseLink=(id:string)=>'/operations/guest-care?case='+encodeURIComponent(id);
export const conductResolutionPermission=(row:GuestCase|undefined):Permission=>{
 const level=currentConduct(row)?.policyLevel;
 return level===1?'GUEST_CONDUCT_LEVEL1_ACTION':level===2?'GUEST_CONDUCT_FINAL_WARNING':'GUEST_CONDUCT_REMOVAL_OUTCOME';
};
export type ResolutionAction='COMPLETE_FOLLOW_UP'|'RESOLVE_CONDUCT';
type Decision={action:ResolutionAction;reason?:never}|{action:null;reason:string};
export function frontDeskResolution(row:GuestCase,profile:AccessProfile|null):Decision{
 const review=(reason:string)=>({action:null,reason}) as const;
 if(row.status==='RESOLVED')return review('This case is already resolved.');
 if(!profile||!hasPropertyAccess(profile,guestCaseProperty)||!['GUEST_VIEW','GUEST_CASE_VIEW'].some(p=>hasPermission(profile,p as Permission)))return review('Guest Care access is required.');
 if(currentConduct(row)){
  const reason=conductResolutionPrerequisite(row);if(reason)return review(reason);
  return hasPermission(profile,conductResolutionPermission(row))?{action:'RESOLVE_CONDUCT'}:review('An authorized staff member must confirm this conduct resolution.');
 }
 if(row.category===CONDUCT_CATEGORY||row.category==='Guest behavior'||row.conduct&&!row.lifecycleHistory?.some(entry=>entry.action==='RECLASSIFY_CASE'&&entry.to.category==='Safety'))return review('This case needs a classification review.');
 if(row.noShow||row.cleaningObstruction||row.containment||row.blockedUnitIds?.length||row.category==='Room move turnover')return review('Review the outstanding obligation for this case.');
 if(row.status!=='FOLLOW_UP_PENDING'&&!routineLateCheckout(row))return review('Continue the current case step in Guest Care.');
 return ['GUEST_FOLLOWUP_RESOLVE','SERVICE_RECOVERY_RECORD','GUEST_CASE_CLOSE'].some(p=>hasPermission(profile,p as Permission))?{action:'COMPLETE_FOLLOW_UP'}:review('An authorized staff member must confirm guest recovery.');
}
export type DeskAction=GuestRecoveryAction|Extract<GuestConductAction,{type:'CLASSIFY'|'RECORD_VERBAL_WARNING'|'RECORD_FINAL_WARNING'|'RECORD_REMOVAL_OUTCOME'|'RECORD_EMERGENCY_RESPONSE'|'RECORD_BLACKLIST_REVIEW'}>|{type:'RESOLVE_CONDUCT';note:string};
export type DeskActionType=DeskAction['type'];
export const deskCaseNoteMinimum=(type:DeskActionType)=>type==='RECORD_VERBAL_WARNING'?1:5;
export const deskActionLabels:Record<DeskActionType,string>={
 CLOSE_GUEST_CASE:'Close case',START_CARE:'Start care',ROUTE_OPERATIONAL_CAUSE:'Route cause',
 MARK_OPERATIONAL_RESTORED:'Record restoration',COMPLETE_FOLLOW_UP:'Record guest outcome',RESOLVE_CONDUCT:'Confirm resolved',
 CLASSIFY:'Classify incident',RECORD_VERBAL_WARNING:'Record verbal warning',RECORD_FINAL_WARNING:'Record final warning',
 RECORD_REMOVAL_OUTCOME:'Record removal outcome',RECORD_EMERGENCY_RESPONSE:'Record emergency response',RECORD_BLACKLIST_REVIEW:'Record blacklist review'
};
const levelResponse={1:'RECORD_VERBAL_WARNING',2:'RECORD_FINAL_WARNING',3:'RECORD_REMOVAL_OUTCOME',4:'RECORD_EMERGENCY_RESPONSE'} as const;
const levelOutcome={1:'VERBAL_WARNING_RECORDED',2:'FINAL_WARNING_RECORDED',3:'REMOVAL_OUTCOME_RECORDED',4:'EMERGENCY_RESPONSE_RECORDED'} as const;
export function deskCaseActions(row:GuestCase,profile:AccessProfile|null):DeskActionType[]{
 const permitted=(...permissions:Permission[])=>Boolean(profile&&permissions.some(p=>hasPermission(profile,p)));
 if(row.status==='RESOLVED'||!profile||!hasPropertyAccess(profile,guestCaseProperty)||!permitted('GUEST_VIEW','GUEST_CASE_VIEW'))return [];
 const resolve=frontDeskResolution(row,profile);
 if(currentConduct(row)){
  const conduct=currentConduct(row)!;
  const steps:DeskActionType[]=[];
  if(conduct.policyLevel===null&&permitted('GUEST_CONDUCT_CLASSIFY'))steps.push('CLASSIFY');
  if(conduct.policyLevel&&conduct.outcome!==levelOutcome[conduct.policyLevel]&&permitted(conductResolutionPermission(row)))steps.push(levelResponse[conduct.policyLevel]);
  if(conduct.blacklistReview==='MANAGEMENT_REVIEW_REQUIRED'&&permitted('GUEST_CONDUCT_BLACKLIST_REVIEW'))steps.push('RECORD_BLACKLIST_REVIEW');
  if(resolve.action)steps.push(resolve.action);
  return steps;
 }
 if(row.noShow||row.cleaningObstruction||row.containment||row.blockedUnitIds?.length||['No-show','Cleaning obstruction','Wrong bed','Room move turnover','Bed Bugs',CONDUCT_CATEGORY,'Guest behavior'].includes(row.category)||(row.conduct&&!row.lifecycleHistory?.some(h=>h.action==='RECLASSIFY_CASE'&&h.to.category==='Safety')))return [];
 if(resolve.action)return [resolve.action];
 const steps:DeskActionType[]=[];
 if(deskCaseCanClose(row)&&permitted('GUEST_CASE_CLOSE','GUEST_FOLLOWUP_RESOLVE','SERVICE_RECOVERY_RECORD'))steps.push('CLOSE_GUEST_CASE');
 if(permitted('GUEST_CASE_EDIT','SHIFT_EXECUTION')){
  if(row.status==='OPEN')steps.push('START_CARE');
  if(row.status==='RECOVERY_IN_PROGRESS'&&permitted('FRONT_DESK_VIEW'))steps.push('ROUTE_OPERATIONAL_CAUSE');
  if(row.status==='WAITING_OPS'){
   if(!row.operationalHandoff&&row.operationalOutcome!=='RESTORED'&&permitted('FRONT_DESK_VIEW'))steps.push('ROUTE_OPERATIONAL_CAUSE');
   steps.push('MARK_OPERATIONAL_RESTORED');
  }
 }
 return steps;
}
export type ResolutionIntent={id:string;action:DeskActionType;request?:DeskAction;operationId:string;expectedVersion:number;actorId:string};
export function closesGuestCase(intent:ResolutionIntent){
 return intent.action==='RESOLVE_CONDUCT'||intent.action==='CLOSE_GUEST_CASE'||
  (intent.action==='COMPLETE_FOLLOW_UP'&&(!intent.request||('outcome' in intent.request&&intent.request.outcome==='RECOVERED')));
}
export function confirmsResolution(row:GuestCase|undefined,intent:ResolutionIntent){
 if(!row||row.id!==intent.id||!Number.isSafeInteger(row.lifecycleVersion)||(row.lifecycleVersion??0)<=intent.expectedVersion)return false;
 const receipt=row.lifecycleHistory?.find(e=>e.operationId===intent.operationId);
 if(!receipt||receipt.action!==intent.action||receipt.actorId!==intent.actorId)return false;
 if(intent.request){
  try{
   const saved:Record<string,unknown>=JSON.parse(receipt.request);
   if(Object.entries(intent.request).some(([field,value])=>saved[field]!==value))return false;
  }catch{return false;}
 }
 if(!closesGuestCase(intent))return true;
 if(row.status!=='RESOLVED')return false;
 const closing=row.lifecycleHistory?.findLast(entry=>entry.from.status!=='RESOLVED'&&entry.to.status==='RESOLVED');
 if(!closing||closing.operationId!==intent.operationId||closing.actorId!==intent.actorId||closing.action!==intent.action)return false;
 if(intent.action==='CLOSE_GUEST_CASE')return row.caseClosure?.actorId===intent.actorId&&intent.request?.type==='CLOSE_GUEST_CASE'&&row.caseClosure.outcome===intent.request.outcome;
 return intent.action==='RESOLVE_CONDUCT'?row.conductResolution?.actorId===intent.actorId:row.followUpStatus==='COMPLETED'&&row.guestOutcome==='RECOVERED';
}
