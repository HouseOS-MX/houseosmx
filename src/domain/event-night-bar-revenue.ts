import type {CalendarEvent,EventActualFact,EventPerformance} from './tools';

export type EventNightBarRevenue={
 serviceDate:string|null;
 state:'VERIFIED_SOURCE'|'UNKNOWN';
 basis:'NET_FINISHED_ORDER_SALES';
 explanation:string;
 fact?:EventActualFact;
};

/** Whole-day Bar sales use the occurrence's dated Mexico City calendar day,
 * independently of its Activity hours. This is not an event-window total. */
export function eventBarServiceDate(event:CalendarEvent):string|null{
 const date=event.date;
 const parsed=new Date(`${date}T12:00:00Z`);
 if(!['EVENT','ACTIVITY'].includes(event.type)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return null;
 return date;
}

/** One effective fact feeds both the nightly headline and every target Actual. Never persist this projection. */
export function eventNightPerformance(recorded:EventPerformance={},night?:EventNightBarRevenue):EventPerformance{
 const stored=recorded.facts?.FULL_NIGHT_BAR_REVENUE;
 const fact=night?.state==='VERIFIED_SOURCE'&&night.fact?night.fact:stored?.revenueSalesBasis==='NET_FINISHED_ORDER_SALES'?stored:stored?{...stored,value:undefined,verification:'UNKNOWN' as const}:undefined;
 return {...recorded,facts:{...recorded.facts,FULL_NIGHT_BAR_REVENUE:fact}};
}
