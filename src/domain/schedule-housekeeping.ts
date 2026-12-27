import type {ScheduleTemplateSlot,ScheduleTemplateWeek} from "./schedule-templates";
import {operatingScheduleId} from "@/config/operations/schedule-responsibilities";

// Apapacho's approved board order. The two 10–18 columns are independent seats.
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
  if(snapshot.propertyId!=="8335835769864192" || snapshot.templateId!==operatingScheduleId ||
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
