import type {CalendarEvent,EventDebrief,EventPlan,ToolsState} from '@/domain/tools';

export const EMPTY_EVENT_DEBRIEF:EventDebrief={worked:'',improve:'',surprised:'',nextChange:'',improvementOwner:'',standardRevision:''};

export type PriorOccurrenceLearning={eventId:string;title:string;date:string;debrief:EventDebrief};

export function hasDebriefLearning(debrief:EventDebrief|undefined){
 return Boolean(debrief&&(debrief.worked.trim()||debrief.improve.trim()||debrief.surprised.trim()||debrief.nextChange.trim()||debrief.improvementOwner.trim()||debrief.standardRevision.trim()||debrief.standardRevisionNeeded));
}

export function standardRevisionRequested(debrief:EventDebrief|undefined){
 if(debrief?.standardRevisionNeeded!==undefined)return debrief.standardRevisionNeeded;
 return /^(yes|true|needed|required|review)\b/i.test(debrief?.standardRevision?.trim()||'');
}

/**
 * Prior learning is linked only through an explicit recurring-series identity.
 * Similar titles or Standards are not guessed to be the same operating series.
 */
export function previousOccurrenceLearning(state:Pick<ToolsState,'calendarEvents'|'eventPlans'>,event:CalendarEvent):PriorOccurrenceLearning|null{
 if(event.type!=='ACTIVITY'||!event.recurrenceSeriesId)return null;
 const prior=state.calendarEvents
  .filter(row=>row.id!==event.id&&row.recurrenceSeriesId===event.recurrenceSeriesId&&row.date<event.date)
  .sort((a,b)=>b.date.localeCompare(a.date))
  .find(row=>hasDebriefLearning(state.eventPlans.find(plan=>plan.eventId===row.id)?.debrief));
 if(!prior)return null;
 const plan=state.eventPlans.find(row=>row.eventId===prior.id) as EventPlan;
 return{eventId:prior.id,title:prior.title,date:prior.date,debrief:{...EMPTY_EVENT_DEBRIEF,...plan.debrief}};
}
