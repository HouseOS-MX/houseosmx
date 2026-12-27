import {housekeepingHours,housekeepingIndex,housekeepingLane} from './schedule-housekeeping';
import type {ScheduleTemplateWeek} from './schedule-templates';
import type {ScheduleTemplateSlot} from './schedule-templates';
import type {DefinitionState} from './schedule-responsibility-definitions';

type Slot=ScheduleTemplateSlot;
export type ScheduleColumn={key:string;name:string;department:Slot['department'];slot:Slot|null;hoursUnset?:boolean;housekeepingLane?:number;byDate?:Map<string,Slot>};
const suffix=(date:string)=>' · '+new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric'}).format(new Date(date+'T12:00:00Z'));
export const occurrenceName=(position:string,date:string)=>position+suffix(date);
export function positionName(slot:Slot,date:string){
 const end=suffix(date),name=slot.name.trim();
 return name.endsWith(end)&&name.length>end.length?name.slice(0,-end.length).trim():name;
}

// Group for display only. Each cell still resolves to its exact dated identity.
// Recurring posts keep their own rules, even if a one-day post has a similar name.
export function scheduleColumns(columns:ScheduleColumn[],state:DefinitionState){
 const dated=new Map((state.scheduleResponsibilityDefinitions??[]).filter(row=>row.oneDay).map(row=>[row.responsibilityId,row.effectiveFrom]));
 const result:ScheduleColumn[]=[];
 for(const column of columns){
  const slot=column.slot,date=slot&&dated.get(slot.id);
  if(!slot||(!date&&!column.hoursUnset)){result.push(column);continue;}
  const name=date?positionName(slot,date):slot.name;
  const existing=result.find(item=>item.byDate&&item.department===slot.department&&item.name===name&&(!date||!item.byDate.has(date)));
  if(existing){
   if(date)existing.byDate!.set(date,slot);
   continue;
  }
  result.push({...column,name,byDate:new Map(date?[[date,slot]]:[])});
 }
 return result;
}
export function columnSlot(column:ScheduleColumn,date:string){
 return column.byDate?.get(date)??column.slot;
}

// Project the numbered positions onto the six time columns without changing
// template seats, dates or assignment IDs. The fifth position is optional on
// four-shift days, so keep its existing editor available as an extra shift.
export function housekeepingColumns(columns:ScheduleColumn[],snapshot:ScheduleTemplateWeek,dates:string[]){
 const ordered=Array.from({length:5},(_,i)=>columns.find(c=>c.slot&&housekeepingIndex(snapshot,c.slot)===i));
 if(ordered.some(c=>!c?.slot))return columns;
 const lanes:ScheduleColumn[]=housekeepingHours.map(({start,end},i)=>({
   key:"housekeeping-hours-"+i,department:"Cleaning",name:start+"–"+end+(i===1?" A":i===2?" B":""),
   housekeepingLane:i,slot:null,byDate:new Map<string,Slot>(),
 }));
 for(const date of dates){
   const used=new Set<number>();
   for(const [index,column] of ordered.entries()){
     const lane=housekeepingLane(index,date)??lanes.findIndex((_,i)=>!used.has(i));
     if(lane<0||used.has(lane))return columns;
     used.add(lane);
     lanes[lane].byDate!.set(date,column!.slot!);
   }
 }
 return [...lanes,...columns.filter(c=>!ordered.includes(c))];
}
