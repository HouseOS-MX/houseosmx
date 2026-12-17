import {eventResultBasis,measureActual,measureActualFact} from '@/domain/event-execution-plan';
import {requirementTimestamp} from '@/domain/requirement-timestamp';
import type {CalendarEvent,EventActualFact,EventDebrief,EventPerformanceFactKey,EventPlan,EventSuccessMeasure} from '@/domain/tools';

export type EventCloseoutStatus='NOT_DUE'|'DUE'|'COMPLETE'|'OVERDUE'|'INCOMPLETE';
export interface EventCloseout{
 owner:string|null;
 ownerMissing:boolean;
 eventEndAt:string|null;
 dueAt:string|null;
 resultsComplete:boolean;
 debriefComplete:boolean;
 status:EventCloseoutStatus;
 overdueMinutes:number|null;
 completedAt:string|null;
 reason?:string;
}

const validDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value);
const validTime=(value:string)=>/^\d{2}:\d{2}$/.test(value)&&Number(value.slice(0,2))<24&&Number(value.slice(3))<60;
const nextDate=(value:string)=>{const date=new Date(`${value}T12:00:00Z`);date.setUTCDate(date.getUTCDate()+1);return date.toISOString().slice(0,10)};

export function eventEndAt(event:Pick<CalendarEvent,'date'|'endDate'|'start'|'end'>){
 if(!validDate(event.date)||!validTime(event.start)||!validTime(event.end))return null;
 if(event.endDate&&(!validDate(event.endDate)||event.endDate<event.date))return null;
 const endDate=event.endDate&&validDate(event.endDate)?event.endDate:event.end<=event.start?nextDate(event.date):event.date;
 try{return requirementTimestamp(`${endDate}T${event.end}:00`)}catch{return null}
}

const relevantFacts=(measure:EventSuccessMeasure,performance:EventPlan['performance']):Array<EventActualFact|undefined>=>{
 const facts=performance?.facts||{};
 const fact=(key:EventPerformanceFactKey)=>facts[key];
 switch(measure.metric){
  case 'participants':return[fact(measure.denominator||'UNIQUE_EVENT_PARTICIPANTS')];
  case 'eventRevenue':return[fact(measure.numerator||(measure.measurementScope==='FULL_NIGHT_BAR'?'FULL_NIGHT_BAR_REVENUE':'EVENT_ATTRIBUTED_BAR_REVENUE'))];
  case 'participationRate':return[fact('UNIQUE_EVENT_PARTICIPANTS'),fact(measure.denominator||'GUESTS_IN_HOUSE')];
  case 'averageGuestSpend':return measure.numerator&&measure.denominator?[fact(measure.numerator),fact(measure.denominator)]:[];
  default:return[];
 }
};

export function eventResultComplete(saved:EventSuccessMeasure,performance:EventPlan['performance']={}){
 const measure=eventResultBasis(saved);
 const actual=measureActual(measure,performance),actualFact=measureActualFact(measure,performance);
 if(actual!==undefined&&actualFact&&actualFact.verification!=='UNKNOWN')return true;
 if(!measure.explanation?.trim())return false;
 if((!measure.metric||measure.metric==='manual')&&measure.actualVerification==='UNKNOWN')return true;
 const facts=relevantFacts(measure,performance);
 return facts.length>0&&facts.every(Boolean)&&facts.some(fact=>fact?.verification==='UNKNOWN')&&facts.every(fact=>fact?.verification!=='UNKNOWN'||Boolean(fact.source?.trim()));
}

export function eventResultsComplete(plan:Pick<EventPlan,'successMeasures'|'performance'>){
 return (plan.successMeasures||[]).every(measure=>eventResultComplete(measure,plan.performance));
}

export const debriefQuestions={worked:'What worked?',improve:'What needs improvement?',surprised:'What surprised us?',nextChange:'What should change next time?'};
export function debriefProgress(debrief?:EventDebrief){
 const fields={...debriefQuestions,improvementOwner:'Improvement owner',...(debrief?.standardRevisionNeeded?{standardRevision:'Standard revision review note'}:{})};
 const missing=Object.entries(fields).filter(([key])=>!debrief?.[key as keyof typeof fields]?.trim());
 const total=Object.keys(fields).length;
 return {missing,total,filled:total-missing.length};
}

export function eventDebriefComplete(debrief:EventDebrief|undefined){
 return debriefProgress(debrief).missing.length===0;
}

export function eventCloseout(event:CalendarEvent,plan:EventPlan,now=new Date()):EventCloseout{
 const owner=event.owner?.trim()||null,ownerMissing=!owner,resultsComplete=eventResultsComplete(plan),debriefComplete=eventDebriefComplete(plan.debrief),endAt=eventEndAt(event);
 const base={owner,ownerMissing,eventEndAt:endAt,dueAt:endAt?new Date(Date.parse(endAt)+24*60*60*1000).toISOString():null,resultsComplete,debriefComplete,overdueMinutes:null,completedAt:plan.closeoutCompletedAt||null};
 if(event.status==='ARCHIVED')return{...base,status:'NOT_DUE',reason:'Cancelled or archived occurrences do not create closeout alerts.'};
 if(event.status!=='PUBLISHED')return{...base,status:'NOT_DUE',reason:'Only published occurrences create a closeout obligation.'};
 if(!endAt||!base.dueAt)return{...base,status:'INCOMPLETE',reason:'Event end time is unavailable, so House OS cannot calculate a deadline.'};
 const at=now.getTime(),ended=Date.parse(endAt),due=Date.parse(base.dueAt);
 if(at<ended)return{...base,status:'NOT_DUE'};
 if(resultsComplete&&debriefComplete)return{...base,status:'COMPLETE'};
 if(at<due)return{...base,status:'DUE'};
 return{...base,status:'OVERDUE',overdueMinutes:Math.max(0,Math.floor((at-due)/60_000))};
}

export function preserveEventCloseoutCompletion(event:CalendarEvent,plan:EventPlan,now=new Date()):EventPlan{
 if(plan.closeoutCompletedAt)return plan;
 const closeout=eventCloseout(event,plan,now);
 return closeout.status==='COMPLETE'?{...plan,closeoutCompletedAt:now.toISOString()}:plan;
}
