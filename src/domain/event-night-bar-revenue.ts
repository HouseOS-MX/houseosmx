import type {CalendarEvent,EventActualFact,EventPerformance} from './tools';

export type EventNightBarRevenue={
 serviceDate:string|null;
 state:'VERIFIED_SOURCE'|'UNKNOWN';
 basis:'NET_FINISHED_ORDER_SALES';
 explanation:string;
 fact?:EventActualFact;
};

/** The existing Parrot operating report covers one Mexico City calendar service date. */
export function eventBarServiceDate(event:CalendarEvent):string|null{
 const date=event.date;
 const parsed=new Date(`${date}T12:00:00Z`);
 if(!['EVENT','ACTIVITY'].includes(event.type)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return null;
 if(event.endDate&&event.endDate!==date)return null;
 if(!/^\d{2}:\d{2}$/.test(event.start)||!/^\d{2}:\d{2}$/.test(event.end)||event.start>=event.end||[event.start,event.end].some(time=>Number(time.slice(0,2))>23||Number(time.slice(3))>59))return null;
 return date;
}

/** One effective fact feeds both the nightly headline and every target Actual. Never persist this projection. */
export function eventNightPerformance(recorded:EventPerformance={},night?:EventNightBarRevenue):EventPerformance{
 const stored=recorded.facts?.FULL_NIGHT_BAR_REVENUE;
 const fact=night?.state==='VERIFIED_SOURCE'&&night.fact?night.fact:stored?.revenueSalesBasis==='NET_FINISHED_ORDER_SALES'?stored:stored?{...stored,value:undefined,verification:'UNKNOWN' as const}:undefined;
 return {...recorded,facts:{...recorded.facts,FULL_NIGHT_BAR_REVENUE:fact}};
}
