import type {DailyInspectionSummary} from '@/domain/staff-overview';

/** Saved operating-day facts are independent of current queue membership. */
export function InspectionDaySummary({summary,date,pending=false,retained=false,testId}:{summary?:DailyInspectionSummary;date?:string;pending?:boolean;retained?:boolean;testId:string}){
 const scoped=date&&summary?.date===date?summary:null;
 const completed=scoped?.completed,awaiting=scoped?.awaiting;
 const completedKnown=Number.isSafeInteger(completed?.data)&&(completed?.data??-1)>=0&&['CURRENT','LAST_CONFIRMED'].includes(completed!.state);
 const awaitingKnown=Number.isSafeInteger(awaiting?.data)&&(awaiting?.data??-1)>=0&&['CURRENT','LAST_CONFIRMED'].includes(awaiting!.state);
 return <div className="inspection-day-summary311" data-testid={testId}>
  <span className="inspection-day-heading311">Today · Bed inspections</span>
  <strong>{pending?'Reading saved inspections…':completedKnown?`${retained||completed!.state==='LAST_CONFIRMED'?'Last confirmed · ':''}${completed!.data} inspection${completed!.data===1?'':'s'} completed today`:'Saved inspection count unavailable'}</strong>
  <span> · {pending?'Awaiting inspection count unconfirmed':awaitingKnown?retained||awaiting!.state==='LAST_CONFIRMED'?`Awaiting inspection count unconfirmed · last confirmed ${awaiting!.data}`:awaiting!.data===0?'No beds awaiting inspection':`${awaiting!.data} bed${awaiting!.data===1?'':'s'} awaiting inspection`:'Awaiting inspection count unconfirmed'}</span>
  <small>Operating day {date||'unconfirmed'} · complete saved 12-check records, including beds no longer in the queue. Inspections alone do not establish current check-in availability.</small>
 </div>;
}
