import {hasPermission,hasPropertyAccess,type AccessProfile,type Permission} from '@/config/access/permissions';
import {CONDUCT_CATEGORY,conductResolutionPrerequisite,currentConduct} from './guest-case-lifecycle';
import {routineLateCheckout} from './late-checkout-workflow';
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
export type ResolutionIntent={id:string;action:ResolutionAction;operationId:string;expectedVersion:number;actorId:string};
export function confirmsResolution(row:GuestCase|undefined,intent:ResolutionIntent){
 if(!row||row.id!==intent.id||row.status!=='RESOLVED'||!Number.isSafeInteger(row.lifecycleVersion)||(row.lifecycleVersion??0)<=intent.expectedVersion)return false;
 const closing=row.lifecycleHistory?.findLast(entry=>entry.from.status!=='RESOLVED'&&entry.to.status==='RESOLVED');
 if(!closing||closing.operationId!==intent.operationId||closing.actorId!==intent.actorId||closing.action!==intent.action)return false;
 return intent.action==='RESOLVE_CONDUCT'?row.conductResolution?.actorId===intent.actorId:row.followUpStatus==='COMPLETED'&&row.guestOutcome==='RECOVERED';
}
