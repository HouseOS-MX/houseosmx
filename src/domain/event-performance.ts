import {eligibleAverageGuestSpendFact} from "./event-average-guest-spend";
import type {CalendarEvent,EventActualFact,EventPlan} from "@/domain/tools";

export type EventPerformanceRow={
 eventId:string;
 title:string;
 date:string;
 expectedAttendance:number|null;
 guestsInHouse:number|null;
 spotsSold:number|null;
 participants:number|null;
 participationRatePct:number|null;
 capacityFillPct:number|null;
 ticketPrice:number|null;
 eventRevenue:number|null;
 eventBarRevenue:number|null;
 commissionAmount:number|null;
 netRevenue:number|null;
 recorded:boolean;
};
export type ActivityPerformanceGroup={
 title:string;
 runs:number;
 runsWithResults:number;
 participants:number;
 averageParticipationRatePct:number|null;
 averageCapacityFillPct:number|null;
 averageTicketPrice:number|null;
 grossRevenue:number|null;
 commission:number|null;
 netRevenue:number|null;
};
const safe=(value:number|undefined)=>typeof value==="number"&&Number.isFinite(value)&&value>=0?value:null;
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
// A saved draft must never fall back to a different count or to a sales target.
const actual=(fact:EventActualFact|undefined,legacy?:number)=>
 fact===undefined?safe(legacy):eligibleAverageGuestSpendFact(fact)?fact.value:null;

export function eventPerformanceRows(events:CalendarEvent[],plans:EventPlan[]):EventPerformanceRow[]{
 return events.filter(event=>event.type==="EVENT"||event.type==="ACTIVITY").map(event=>{
  const p=plans.find(plan=>plan.eventId===event.id)?.performance;
  const participants=actual(p?.facts?.UNIQUE_EVENT_PARTICIPANTS,p?.participants);
  const guestsInHouse=actual(p?.facts?.GUESTS_IN_HOUSE,p?.guestsInHouse);
  const eventBarRevenue=actual(p?.facts?.EVENT_ATTRIBUTED_BAR_REVENUE);
  // General event income and commission are separate from bar sales attributed to an event.
  const eventRevenue=safe(p?.eventRevenue),commissionAmount=safe(p?.commissionAmount);
  const capacity=safe(p?.capacity)??safe(event.expectedAttendance);
  const spotsSold=safe(p?.spotsSold),ticketPrice=safe(p?.ticketPrice);
  const recorded=[participants,eventBarRevenue,spotsSold,eventRevenue,commissionAmount,ticketPrice].some(value=>value!==null);
  return {
   eventId:event.id,title:event.title,date:event.date,expectedAttendance:capacity,
   guestsInHouse,spotsSold,participants,eventBarRevenue,
   participationRatePct:participants!==null&&guestsInHouse!==null&&guestsInHouse>0?round(participants/guestsInHouse*100):null,
   capacityFillPct:participants!==null&&capacity!==null&&capacity>0?round(participants/capacity*100):null,
   ticketPrice,eventRevenue,commissionAmount,
   netRevenue:eventRevenue!==null&&commissionAmount!==null?round(eventRevenue-commissionAmount):null,recorded,
  };
 }).sort((a,b)=>b.date.localeCompare(a.date));
}
export function activityPerformanceGroups(rows:EventPerformanceRow[]):ActivityPerformanceGroup[]{
 const groups=new Map<string,EventPerformanceRow[]>();for(const row of rows){const key=row.title.trim().toLocaleLowerCase("es-MX");groups.set(key,[...(groups.get(key)||[]),row]);}
 return [...groups.values()].map(group=>{const recorded=group.filter(row=>row.recorded),participants=recorded.reduce((sum,row)=>sum+(row.participants||0),0),participation=recorded.map(row=>row.participationRatePct).filter((value):value is number=>value!==null),fill=recorded.map(row=>row.capacityFillPct).filter((value):value is number=>value!==null),prices=recorded.map(row=>row.ticketPrice).filter((value):value is number=>value!==null),revenues=recorded.map(row=>row.eventRevenue).filter((value):value is number=>value!==null),commissions=recorded.map(row=>row.commissionAmount).filter((value):value is number=>value!==null),net=recorded.map(row=>row.netRevenue).filter((value):value is number=>value!==null);return{title:group[0]?.title||"Activity",runs:group.length,runsWithResults:recorded.length,participants,averageParticipationRatePct:participation.length?round(participation.reduce((a,b)=>a+b,0)/participation.length):null,averageCapacityFillPct:fill.length?round(fill.reduce((a,b)=>a+b,0)/fill.length):null,averageTicketPrice:prices.length?round(prices.reduce((a,b)=>a+b,0)/prices.length):null,grossRevenue:revenues.length?round(revenues.reduce((a,b)=>a+b,0)):null,commission:commissions.length?round(commissions.reduce((a,b)=>a+b,0)):null,netRevenue:net.length?round(net.reduce((a,b)=>a+b,0)):null};}).sort((a,b)=>b.participants-a.participants||(b.grossRevenue||0)-(a.grossRevenue||0)||a.title.localeCompare(b.title));
}
export function eventPerformanceSummary(rows:EventPerformanceRow[]){
 const recorded=rows.filter(row=>row.recorded),participantRows=recorded.filter(row=>row.participants!==null),soldRows=recorded.filter(row=>row.spotsSold!==null),revenueRows=recorded.filter(row=>row.eventRevenue!==null),commissionRows=recorded.filter(row=>row.commissionAmount!==null),netRows=recorded.filter(row=>row.netRevenue!==null),participationRows=recorded.filter(row=>row.participationRatePct!==null),mostPopular=[...participantRows].sort((a,b)=>(b.participants||0)-(a.participants||0))[0]||null;
 return{
  eventsTracked:rows.length,
  eventsWithParticipants:participantRows.length,
  eventsWithBarRevenue:recorded.filter(row=>row.eventBarRevenue!==null).length,
  eventsWithResults:recorded.length,
  coveragePct:rows.length?round(recorded.length/rows.length*100):0,
  spotsSold:soldRows.reduce((sum,row)=>sum+(row.spotsSold||0),0),
  averageParticipation:participantRows.length?round(participantRows.reduce((sum,row)=>sum+(row.participants||0),0)/participantRows.length):null,
  averageParticipationRatePct:participationRows.length?round(participationRows.reduce((sum,row)=>sum+(row.participationRatePct||0),0)/participationRows.length):null,
  mostPopular,
  totalEventRevenue:revenueRows.length?round(revenueRows.reduce((sum,row)=>sum+(row.eventRevenue||0),0)):null,
  totalCommission:commissionRows.length?round(commissionRows.reduce((sum,row)=>sum+(row.commissionAmount||0),0)):null,
  totalNetRevenue:netRows.length?round(netRows.reduce((sum,row)=>sum+(row.netRevenue||0),0)):null,
 };
}
