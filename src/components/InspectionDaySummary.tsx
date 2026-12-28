import type {DailyInspectionSummary} from '@/domain/staff-overview';
import {operatingDateFor} from '@/domain/operating-day';
import {INSPECTION_SOURCE_MAX_AGE_MS} from '@/domain/inspection-day-summary';

/** Saved operating-day facts are independent of current queue membership. */
export function InspectionDaySummary({summary,date,pending=false,retained=false,testId,now=Date.now()}:{summary?:DailyInspectionSummary;date?:string;pending?:boolean;retained?:boolean;testId:string;now?:number}){
 const currentDay=Number.isFinite(now)&&date===operatingDateFor(new Date(now));
 const scoped=currentDay&&summary?.date===date?summary:null;
 const completed=scoped?.completed,awaiting=scoped?.awaiting;
 const completedKnown=Number.isSafeInteger(completed?.data)&&(completed?.data??-1)>=0&&['CURRENT','LAST_CONFIRMED'].includes(completed!.state);
 const queueAge=now-Date.parse(awaiting?.asOf??'');
 const awaitingKnown=Number.isSafeInteger(awaiting?.data)&&(awaiting?.data??-1)>=0&&['CURRENT','LAST_CONFIRMED'].includes(awaiting!.state)&&Number.isFinite(queueAge)&&queueAge>=0&&queueAge<=INSPECTION_SOURCE_MAX_AGE_MS;
 return <div className="inspection-day-summary311" data-testid={testId}>
  <span className="inspection-day-heading311">Today · Bed inspections</span>
  <strong>{pending?'Reading saved inspections…':completedKnown?`${retained||completed!.state==='LAST_CONFIRMED'?'Last confirmed · ':''}${completed!.data} inspection${completed!.data===1?'':'s'} completed today`:'Saved inspection count unavailable'}</strong>
  <span> · {pending?'Awaiting inspection count unconfirmed':awaitingKnown?retained||awaiting!.state==='LAST_CONFIRMED'?`Awaiting inspection count unconfirmed · last confirmed ${awaiting!.data}`:awaiting!.data===0?'No beds awaiting inspection':`${awaiting!.data} bed${awaiting!.data===1?'':'s'} awaiting inspection`:'Awaiting inspection count unconfirmed'}</span>
  <small>Operating day {currentDay?date:'unconfirmed'} · Counts each verified bed separately, including beds no longer in the queue. Inspections alone do not establish current check-in availability.</small>
 </div>;
}
