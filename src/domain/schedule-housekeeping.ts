import type {ScheduleColumn} from './schedule-columns';
import {schedulePropertyId,slotOnDate} from './schedule-templates';
import type {ScheduleTemplateSlot,ScheduleTemplateWeek} from "./schedule-templates";
import {operatingScheduleId} from "@/config/operations/schedule-responsibilities";

// Apapacho Housekeeping sheet order. The two 10–18 columns are independent seats.
// The five saved position IDs stay in the order used to enter each day's shifts.
export const housekeepingPositions=[
  "RSP-1794278078533-jk0e", "RSP-1794278130427-103u", "RSP-1794278188221-m2f6",
  "RSP-1794278245008-tx0i", "RSP-1794278279635-fyer",
] as const;
export const housekeepingHours=[
  {start:"08:00",end:"16:00"},
  {start:"10:00",end:"18:00"},
  {start:"10:00",end:"18:00"},
  {start:"09:00",end:"17:00"},
  {start:"11:00",end:"19:00"},
  {start:"10:00",end:"14:00"},
] as const;
const lanesByDay:readonly (readonly number[])[]=[
  [0,1,4,5],   // Sunday
  [0,3,4,5],
  [0,1,4,5],
  [0,1,3,4],
  [0,2,4,5],
  [0,2,4,5],
  [0,1,2,4,5], // Saturday
];

export function housekeepingIndex(snapshot:ScheduleTemplateWeek,slot:ScheduleTemplateSlot){
  if(snapshot.propertyId!==schedulePropertyId || snapshot.templateId!==operatingScheduleId ||
     snapshot.weekStart<"2026-12-28" || slot.department!=="Cleaning" || !slot.dailyHours || slot.archived) return -1;
  return housekeepingPositions.findIndex(id=>id===slot.id);
}

export function housekeepingLane(index:number,date:string):number|undefined {
  return lanesByDay[new Date(date+"T12:00:00Z").getUTCDay()]?.[index];
}

export function usualHousekeepingTime(snapshot:ScheduleTemplateWeek,slot:ScheduleTemplateSlot,date:string){
  const index=housekeepingIndex(snapshot,slot);
  if(index<0 || !date || date<snapshot.weekStart || !slot.weekdays.includes(new Date(date+"T12:00:00Z").getUTCDay())) return;
  const lane=housekeepingLane(index,date);
  return lane===undefined ? undefined : housekeepingHours[lane];
}

/** A suggestion is an editor default only. It never creates a coverage rule or assignment. */
export function housekeepingSuggestion(snapshot:ScheduleTemplateWeek,slot:ScheduleTemplateSlot,date:string) {
  const saved=slotOnDate(snapshot,slot,date);
  if(saved.start||saved.end)return;
  return usualHousekeepingTime(snapshot,slot,date);
}

// Project the numbered positions onto the six time columns without changing
// template seats, dates or assignment IDs. The fifth position is optional on
// four-shift days, so keep its existing editor available as an extra shift.
export function housekeepingColumns(columns:ScheduleColumn[],snapshot:ScheduleTemplateWeek,dates:string[]){
 const ordered=Array.from({length:5},(_,i)=>columns.find(c=>c.slot&&housekeepingIndex(snapshot,c.slot)===i));
 if(ordered.some(c=>!c?.slot))return columns;
 const lanes:ScheduleColumn[]=housekeepingHours.map(({start,end},i)=>({
   key:"housekeeping-hours-"+i,department:"Cleaning",name:start+"–"+end+(i===1?" A":i===2?" B":""),
   housekeeping:true,extra:new Set<string>(),slot:null,byDate:new Map<string,ScheduleTemplateSlot>(),
 }));
 for(const date of dates){
   const used=new Set<number>();
   for(const [index,column] of ordered.entries()){
     const usual=housekeepingLane(index,date);
     const lane=usual??lanes.findIndex((_,i)=>!used.has(i));
     if(lane<0||used.has(lane))return columns;
     used.add(lane);
     if(usual===undefined)lanes[lane].extra!.add(date);
     lanes[lane].byDate!.set(date,column!.slot!);
   }
 }
 return [...lanes,...columns.filter(c=>!ordered.includes(c))];
}
