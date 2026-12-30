import {occurrenceWork} from '@/domain/weekly-action-dates';
import {marketingArchived,marketingComplete} from "./marketing-work";
import type {CalendarEvent,EventDepartment,EventPlan,MarketingItem,StandardTemplateDefinition} from "@/domain/tools";
import type {RevenueStrategyConfig} from "@/domain/revenue-strategy";

export type Wave2ConsequenceStatus="COMPLETE"|"UPCOMING"|"DUE"|"OVERDUE"|"BLOCKED";
export type Wave2ConsequenceKind="REVENUE_CHECKPOINT"|"MARKETING"|"EVENT_BRIEF"|"DEPARTMENT_WORK"|"SCHEDULE"|"RESULTS";
export type Wave2Department=EventDepartment;

export type Wave2CalendarConsequence={
 id:string;
 eventId:string;
 eventTitle:string;
 eventDate:string;
 dueDate:string;
 daysBefore:number;
 kind:Wave2ConsequenceKind;
 department:Wave2Department;
 label:string;
 detail:string;
 status:Wave2ConsequenceStatus;
 source:string;
};

const DAY=86_400_000;
const parseDate=(date:string)=>Date.parse(`${date}T00:00:00Z`);
export const shiftWave2Date=(date:string,days:number)=>new Date(parseDate(date)+days*DAY).toISOString().slice(0,10);
export const wave2DaysBetween=(from:string,to:string)=>Math.round((parseDate(to)-parseDate(from))/DAY);
export const mexicoServiceDate=(now=new Date())=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);

const statusFor=(dueDate:string,complete:boolean,blocked:boolean,today:string):Wave2ConsequenceStatus=>{
 if(complete)return"COMPLETE";
 if(blocked)return"BLOCKED";
 if(dueDate<today)return"OVERDUE";
 if(dueDate===today)return"DUE";
 return"UPCOMING";
};

export function publishedRevenueStrategy(standards:StandardTemplateDefinition[]):RevenueStrategyConfig|null{
 const rows=standards.filter(row=>row.status==="PUBLISHED"&&row.revenueStrategy?.enabled);
 return rows.sort((a,b)=>b.version-a.version)[0]?.revenueStrategy||null;
}

function parseMarketingDue(event:CalendarEvent,item:MarketingItem){
 const value=item.due.trim().toUpperCase();
 if(value==="EVENT")return event.date;
 const match=value.match(/^T\s*-\s*(\d+)$/);
 return match?shiftWave2Date(event.date,-Number(match[1])):event.date;
}

export function deriveWave2Consequences(input:{
 events:CalendarEvent[];
 eventPlans:EventPlan[];
 marketingItems:MarketingItem[];
 standards:StandardTemplateDefinition[];
 scheduleAssignments?:Array<{activityId?:string;status:string}>;
 today?:string;
}):Wave2CalendarConsequence[]{
 const today=input.today||mexicoServiceDate();
 const revenue=publishedRevenueStrategy(input.standards);
 const rows:Wave2CalendarConsequence[]=[];
 for(const event of input.events.filter(row=>row.status==="PUBLISHED"&&["SPECIAL_DATE","EVENT","ACTIVITY"].includes(row.type))){
  const plan=input.eventPlans.find(row=>row.eventId===event.id)||null;
  const briefComplete=plan?.status==="PUBLISHED";
  rows.push({id:`${event.id}:brief`,eventId:event.id,eventTitle:event.title,eventDate:event.date,dueDate:event.date,daysBefore:0,kind:"EVENT_BRIEF",department:"Management",label:"Event brief / operating plan",detail:briefComplete?"Published Event Plan is linked to this calendar object.":"Publish the Event Plan before execution so departments share one operating brief.",status:statusFor(event.date,briefComplete,false,today),source:"House Calendar + Event Builder"});

  const scheduleComplete=Boolean(input.scheduleAssignments?.some(row=>row.activityId===event.id&&row.status==="PUBLISHED"));
  if(event.type==="EVENT"||event.type==="ACTIVITY")rows.push({id:`${event.id}:schedule`,eventId:event.id,eventTitle:event.title,eventDate:event.date,dueDate:event.date,daysBefore:0,kind:"SCHEDULE",department:"Management",label:"Event coverage published",detail:scheduleComplete?"A published schedule assignment is linked to this event.":"No published schedule assignment is linked to this event yet.",status:statusFor(event.date,scheduleComplete,false,today),source:"House Calendar + Schedule"});

  if(event.revenueManaged&&revenue?.eventRelease.enabled){
   let cumulative=0;
   for(const step of [...revenue.eventRelease.steps].sort((a,b)=>b.daysBefore-a.daysBefore)){
    cumulative=Math.min(1,cumulative+step.releasePct);
    const dueDate=shiftWave2Date(event.date,-step.daysBefore);
    rows.push({id:`${event.id}:revenue:${step.daysBefore}`,eventId:event.id,eventTitle:event.title,eventDate:event.date,dueDate,daysBefore:step.daysBefore,kind:"REVENUE_CHECKPOINT",department:"Management",label:`Revenue checkpoint · T-${step.daysBefore}`,detail:`Inventory release target ${Math.round(cumulative*100)}% of total. ${step.priceIncreasePct?`${step.priceIncreasePct>=0?"+":""}${Math.round(step.priceIncreasePct*100)}% price review.`:"Base-rate review."} ${step.pricingNote}`.trim(),status:statusFor(dueDate,false,false,today),source:"Published Revenue Standard · verification feed not connected"});
   }
  }

  for(const item of input.marketingItems.filter(row=>row.eventId===event.id)){
   if(marketingArchived(item,event))continue;
   const dueDate=parseMarketingDue(event,item),complete=marketingComplete(item);
   rows.push({id:`${event.id}:marketing:${item.id}`,eventId:event.id,eventTitle:event.title,eventDate:event.date,dueDate,daysBefore:Math.max(0,wave2DaysBetween(dueDate,event.date)),kind:"MARKETING",department:"Marketing",label:item.title,detail:`${item.deliverable} · ${item.channel}`,status:statusFor(dueDate,complete,item.promiseStatus==="REJECTED",today),source:"Marketing Workspace"});
  }

  for(const work of occurrenceWork(event,plan?.departmentWork||[])){
   const dueDate=work.scheduledAt?.slice(0,10)||shiftWave2Date(event.date,-Math.max(0,work.daysBefore||0));
   rows.push({id:`${event.id}:work:${work.id}`,eventId:event.id,eventTitle:event.title,eventDate:event.date,dueDate,daysBefore:Math.max(0,work.daysBefore||0),kind:"DEPARTMENT_WORK",department:work.department,label:work.task,detail:`${work.owner?`Owner ${work.owner}. `:""}${work.note||"Department deliverable from the Event Plan."}`,status:work.status==="DONE"?"COMPLETE":statusFor(dueDate,false,work.status==="BLOCKED",today),source:"Event Builder · department work"});
  }

  const resultsComplete=Boolean(plan?.performance?.recordedAt&&[plan.performance.participants,plan.performance.spotsSold,plan.performance.eventRevenue].some(value=>typeof value==="number"&&Number.isFinite(value)));
  rows.push({id:`${event.id}:results`,eventId:event.id,eventTitle:event.title,eventDate:event.date,dueDate:event.date,daysBefore:0,kind:"RESULTS",department:"Management",label:"Record event result",detail:resultsComplete?"Performance result is recorded against the event object.":"After execution, record participation and commercial result so House OS can learn.",status:event.date>today&&!resultsComplete?"UPCOMING":statusFor(event.date,resultsComplete,false,today),source:"Event Performance"});
 }
 return rows.sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.eventTitle.localeCompare(b.eventTitle)||a.label.localeCompare(b.label));
}

export function wave2ConsequenceSummary(rows:Wave2CalendarConsequence[]){
 const counts=(status:Wave2ConsequenceStatus)=>rows.filter(row=>row.status===status).length;
 return{total:rows.length,complete:counts("COMPLETE"),due:counts("DUE"),overdue:counts("OVERDUE"),blocked:counts("BLOCKED"),upcoming:counts("UPCOMING"),attention:rows.filter(row=>["DUE","OVERDUE","BLOCKED"].includes(row.status))};
}
