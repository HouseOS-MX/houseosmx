import type {StaffOverview,StaffContext} from './staff-overview';
import type {HouseControlInput} from './house-control';
import {BIRTHDAY_CONFIRMATION_MS} from './birthday-source';

// Existing canonical PMS stale-if-error/Staff read limit; never extends a source timestamp.
export const CONTROL_CONFIRMATION_MAX_MS=15*60_000;
type ConditionSnapshot=Pick<StaffOverview,'condition'|'priorities'>&{verificationDetail?:string};
const age=(stamp:string|null|undefined,now:number)=>now-Date.parse(stamp||'');
const valid=(stamp:string|null|undefined,max:number,now:number)=>Number.isFinite(age(stamp,now))&&age(stamp,now)>=0&&age(stamp,now)<=max;
const risks=(c:HouseControlInput)=>[c.exceptions.active,c.exceptions.critical,c.maintenance.active,c.maintenance.critical,c.blockedBeds,c.event.atRisk,c.event.blockers,c.turnover.atRisk,c.turnover.inspectionDue];
const increasedRisk=(prior:HouseControlInput,next:HouseControlInput)=>risks(next).some((n,i)=>n>risks(prior)[i]);

/** Display-only fallback. A new current condition, restriction or known new risk always wins. */
export function retainHouseCondition<T extends ConditionSnapshot>(previous:T|null,incoming:T|null,now:number):T|null{
 if(incoming?.condition.state==='RESTRICTED')return incoming;
 // The dated cohort has its own reporting window. A partial control update
 // cannot remove it, and retaining old controls must not discard a newer report.
 const result=retainControlSnapshot(previous,incoming,now);
 if(!result||!incoming||result.condition.state==='RESTRICTED')return result;
 const current=incoming.condition;
 const journeys=current.guestJourneys??(current.guestJourneysPending&&previous?.condition.state!=='RESTRICTED'
  ?previous?.condition.guestJourneys:undefined);
 if(result.condition.guestJourneys===journeys&&result.condition.guestJourneysPending===current.guestJourneysPending)return result;
 return {...result,condition:{...result.condition,guestJourneys:journeys,guestJourneysPending:current.guestJourneysPending}};
}
function retainControlSnapshot<T extends ConditionSnapshot>(previous:T|null,incoming:T|null,now:number):T|null{
 const before=previous?.condition,after=incoming?.condition,old=before?.data;
 // An expired reply cannot displace newer proof before its original expiry.
 if(after?.asOf&&Number.isFinite(age(after.asOf,now))&&age(after.asOf,now)>CONTROL_CONFIRMATION_MAX_MS)incoming={...incoming!,condition:{...after,state:'UNAVAILABLE',data:null}};
 const next=incoming?.condition.data;
 if(!old?.controls||before?.state==='RESTRICTED'||!valid(before?.asOf,CONTROL_CONFIRMATION_MAX_MS,now))return incoming;
 const oldRequirements=previous?.priorities.data,newRequirements=incoming?.priorities.data;
 const newRequirementRisk=!!newRequirements&&(['atRisk','criticalAtRisk','verificationRequired','overdue','escalated','governanceGaps','ambiguous'] as const).some(key=>newRequirements[key]>(oldRequirements?.[key]??0));
 if(newRequirementRisk||newRequirements?.population==='INCOMPLETE'&&oldRequirements?.population==='COMPLETE')return incoming;
 const sameRequirements=!newRequirements||JSON.stringify(newRequirements)===JSON.stringify(oldRequirements);
 const sameRetainedFacts=sameRequirements&&after?.state==='LAST_CONFIRMED'&&after.asOf===before?.asOf&&next?.condition==='INCOMPLETE'&&JSON.stringify(next.controls)===JSON.stringify(old.controls);
 const older=!!after?.asOf&&Date.parse(after.asOf)<Date.parse(before?.asOf||'');
 const unavailable=!after?.data||!after.asOf||next?.controls?.pmsStatus==='FAILED'||older;
 if(!sameRetainedFacts&&!unavailable||next?.controls&&increasedRisk(old.controls,next.controls))return incoming;
 const reason=next?.reason??old.reason,prefix='Last confirmed operating condition; the latest source refresh is unavailable or retained. ';
 return {...(incoming??previous!),condition:{...before!,state:'LAST_CONFIRMED',data:{...old,dataHealth:'INCOMPLETE',reason:reason.startsWith(prefix)?reason:prefix+reason}},priorities:incoming?.priorities?.data?incoming.priorities:{...previous!.priorities,state:'LAST_CONFIRMED'}};
}

/** Retains only already-authorized facts in the same property/day and original validity window. */
export function retainOverviewDisplay(previous:StaffOverview|null,incoming:StaffOverview,calendarDate:string,now:number,failed=false):StaffOverview{
 if(previous&&(previous.propertyId!==incoming.propertyId||previous.operatingDate!==incoming.operatingDate||previous.calendarDate!==incoming.calendarDate))previous=null;
 const qualified=failed?{...incoming,condition:{...incoming.condition,state:incoming.condition.state==='RESTRICTED'?'RESTRICTED' as const:'LAST_CONFIRMED' as const}}:incoming;
 const condition=retainHouseCondition(previous,qualified,now);
 let result=condition?{...qualified,condition:condition.condition,priorities:condition.priorities}:qualified;
 // A partial Overview frame can precede the map. Carry the original timestamp
 // through that frame so the floor plan remains readable as history.
 if(previous?.map?.inventory&&incoming.map&&incoming.map.state!=='RESTRICTED'&&!incoming.map.inventory&&
    (failed||incoming.pendingSections?.includes('map')||incoming.map.state==='UNAVAILABLE')){
  result={...result,map:{...incoming.map,inventory:{...previous.map.inventory,current:false}}};
 }
 const prior=previous?.context.data,current=incoming.context.data,evidence=current?.birthdayEvidence;
 if(incoming.context.state==='RESTRICTED'||evidence?.state==='RESTRICTED'||prior?.birthdayEvidence?.state==='RESTRICTED')return result;
 // A completed canonical attempt already reconciles withdrawals/departures.
 // Do not replace that result with a client-side pre-attempt birthday.
 if(!failed&&current?.birthdayCheckAttemptAt&&current.birthdayDate===calendarDate&&valid(current.birthdayCheckAttemptAt,BIRTHDAY_CONFIRMATION_MS,now))return result;
 const priorDate=prior?.birthdayDate??previous?.calendarDate;
 const priorPositive=(prior?.birthdays??prior?.birthdayLastConfirmed?.today??0)>0;
 const priorValid=priorDate===calendarDate&&priorPositive&&valid(prior?.birthdayEvidence?.asOf,BIRTHDAY_CONFIRMATION_MS,now);
 const currentKnown=typeof current?.birthdays==='number'&&current.birthdays>=0&&valid(evidence?.asOf,BIRTHDAY_CONFIRMATION_MS,now)&&evidence?.state!=='UNAVAILABLE';
 const checkedOut=current?.birthdayHistory?.some(h=>h.reason==='CHECKED_OUT'||h.reason==='CANCELLED'||h.reason==='OUTSIDE_STAY');
 if(!priorValid||currentKnown&&(!failed||current?.birthdayActive!==true)||checkedOut&&!currentKnown)return result;
 const last=prior!.birthdayLastConfirmed??{date:priorDate!,asOf:prior!.birthdayEvidence!.asOf!,today:prior!.birthdays,tomorrow:prior!.birthdaysTomorrow??null,later:prior!.laterBirthdays??null,upcoming:null};
 const preserved:Partial<StaffContext>={birthdayDate:prior!.birthdayDate,birthdays:null,birthdaysTomorrow:null,laterBirthdays:null,birthdayNames:undefined,birthdayLastConfirmed:last,birthdayLastConfirmedNames:prior!.birthdayNames??prior!.birthdayLastConfirmedNames,birthdayActive:prior!.birthdayActive===true,birthdayHistory:prior!.birthdayHistory,birthdayEvidence:{...prior!.birthdayEvidence!,state:'LAST_CONFIRMED',detail:'Last confirmed birthday evidence; latest refresh unavailable. Current counts are unknown. Original ten-minute expiry remains in force.'+(/partial.*coverage/i.test(prior!.birthdayEvidence!.detail)?' Partial DOB coverage; additional birthdays may be unknown.':'')}};
 const data={turnovers:null,awaitingVerification:null,birthdays:null,...current,...preserved};
 result={...result,context:{...incoming.context,data},tomorrow:incoming.tomorrow?{...incoming.tomorrow,data:incoming.tomorrow.data?{...incoming.tomorrow.data,birthdays:null,lastConfirmedBirthdays:last.tomorrow,birthdayNames:previous?.tomorrow?.data?.birthdayNames,birthdayEvidence:preserved.birthdayEvidence}:null}:incoming.tomorrow};
 return result;
}
