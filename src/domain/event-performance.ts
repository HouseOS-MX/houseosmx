import type {CalendarEvent,EventPlan} from "@/domain/tools";

export type EventPerformanceRow={eventId:string;title:string;date:string;expectedAttendance:number|null;spotsSold:number|null;participants:number|null;participationRatePct:number|null;eventRevenue:number|null;recorded:boolean};
const safe=(value:number|undefined)=>typeof value==="number"&&Number.isFinite(value)&&value>=0?value:null;
export function eventPerformanceRows(events:CalendarEvent[],plans:EventPlan[]):EventPerformanceRow[]{
 return events.filter(event=>event.type==="EVENT"||event.type==="ACTIVITY").map(event=>{const p=plans.find(plan=>plan.eventId===event.id)?.performance,participants=safe(p?.participants),capacity=safe(p?.capacity)??safe(event.expectedAttendance),spotsSold=safe(p?.spotsSold),eventRevenue=safe(p?.eventRevenue),recorded=[participants,spotsSold,eventRevenue].some(value=>value!==null);return{eventId:event.id,title:event.title,date:event.date,expectedAttendance:capacity,spotsSold,participants,participationRatePct:participants!==null&&capacity!==null&&capacity>0?Math.round(participants/capacity*10000)/100:null,eventRevenue,recorded};}).sort((a,b)=>b.date.localeCompare(a.date));
}
export function eventPerformanceSummary(rows:EventPerformanceRow[]){
 const recorded=rows.filter(row=>row.recorded),participantRows=recorded.filter(row=>row.participants!==null),soldRows=recorded.filter(row=>row.spotsSold!==null),revenueRows=recorded.filter(row=>row.eventRevenue!==null),mostPopular=[...participantRows].sort((a,b)=>(b.participants||0)-(a.participants||0))[0]||null;
 return{
  eventsTracked:rows.length,
  eventsWithResults:recorded.length,
  coveragePct:rows.length?Math.round(recorded.length/rows.length*10000)/100:0,
  spotsSold:soldRows.reduce((sum,row)=>sum+(row.spotsSold||0),0),
  averageParticipation:participantRows.length?Math.round(participantRows.reduce((sum,row)=>sum+(row.participants||0),0)/participantRows.length*100)/100:null,
  mostPopular,
  totalEventRevenue:revenueRows.length?Math.round(revenueRows.reduce((sum,row)=>sum+(row.eventRevenue||0),0)*100)/100:null,
 };
}
