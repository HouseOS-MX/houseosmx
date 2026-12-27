import {usualHousekeepingTime} from "./schedule-housekeeping";
import type {RosterPerson,ScheduleAssignment,ToolFunction,ToolsState} from "./tools";
import type {ScheduleCoverageRule} from "@/config/operations/schedule-coverage";
import {governedScheduleCoverageRules} from "@/config/operations/schedule-coverage";
import {canonicalScheduleAssignment,scheduleDraftSummary,scheduleDuration,scheduleFunctions,scheduleWeekDates,validateScheduleCandidate,weekStartForDate} from "./schedule-roster";
import {operatingScheduleId} from "@/config/operations/schedule-responsibilities";

// The existing House OS property; authority still comes from the server profile.
export const schedulePropertyId="8335835769864192";
export type ScheduleTemplateSeverity="BLOCK"|"WARN"|"INFORM";
export interface ScheduleTemplateSlot {
 id:string; department:ToolFunction; name:string; start:string; end:string;
 weekdays:number[]; headcount:number; eligibleFunctions:ToolFunction[];
 eligibleStaffType?:"STAFF"|"VOLUNTEER"; required:boolean;
 severity:ScheduleTemplateSeverity; order:number; archived:boolean;
 /** Reusable Cleaning position. An explicit dated override wins over the house pattern. */
 dailyHours?:true;
 /** Management's recurring weekday hours; a dated override still takes priority. */
 weekdayHours?:Partial<Record<number,{start:string;end:string}>>;
}
export interface ScheduleTemplate {
 id:string; propertyId:string; name:string; description:string;
 version:number; archived:boolean; slots:ScheduleTemplateSlot[];
}
export interface ScheduleTemplateWeek {
 id:string; propertyId:string; weekStart:string; templateId:string;
 templateVersion:number; templateName:string; slots:ScheduleTemplateSlot[];
 /** Copies are stable even when the source definition changes or is archived. */
 overrides:Record<string,{start:string;end:string}>;
 published:boolean;
}
export const templateEqual=(left:unknown,right:unknown):boolean=>{
 if(left===right)return true;
 if(!left||!right||typeof left!=="object"||typeof right!=="object")return false;
 if(Array.isArray(left)||Array.isArray(right))return Array.isArray(left)&&Array.isArray(right)&&left.length===right.length&&left.every((value,index)=>templateEqual(value,right[index]));
 const first=left as Record<string,unknown>,second=right as Record<string,unknown>,keys=Object.keys(first).filter(key=>first[key]!==undefined);
 return keys.length===Object.keys(second).filter(key=>second[key]!==undefined).length&&keys.every(key=>templateEqual(first[key],second[key]));
};
const exactKeys=(value:object,keys:string[])=>Object.keys(value).every(key=>keys.includes(key));
export const slotDayKey=(slotId:string,date:string)=>`${slotId}:${date}`;
export function regularSlotDay(slot:ScheduleTemplateSlot,date:string){
 return slot.weekdays.includes(new Date(date+"T12:00:00Z").getUTCDay());
}
// An extra shift is keyed to this exact saved operating week, never to its repeating definition.
export function scheduledSlotDay(snapshot:ScheduleTemplateWeek,slot:ScheduleTemplateSlot,date:string){
 return regularSlotDay(slot,date) || (snapshot.templateId===operatingScheduleId && slot.department!=="Activities" &&
   Object.hasOwn(snapshot.overrides,slotDayKey(slot.id,date)));
}
export function templateSlotError(slot:ScheduleTemplateSlot):string|null {
 if(!slot||!exactKeys(slot,["id","department","name","start","end","weekdays","headcount","eligibleFunctions","eligibleStaffType","required","severity","order","archived","dailyHours","weekdayHours"]))return "Invalid template slot fields.";
 if(typeof slot.id!=="string"||!slot.id||typeof slot.name!=="string"||!slot.name.trim())return "Each slot needs an ID and name.";
 if(!scheduleFunctions.includes(slot.department))return "Choose an existing scheduler department.";
 if(slot.dailyHours!==undefined&&(slot.dailyHours!==true||slot.department!=="Cleaning"||slot.start!==""||slot.end!==""||slot.required||slot.headcount!==1))return "Daily hours require an optional, single-person Cleaning position without recurring times.";
 if(!slot.dailyHours&&scheduleDuration(slot)===null)return "Slot start and end must be valid, unequal times. An earlier end is next day.";
 if(!Array.isArray(slot.weekdays)||!slot.weekdays.length||new Set(slot.weekdays).size!==slot.weekdays.length||slot.weekdays.some(day=>!Number.isInteger(day)||day<0||day>6))return "Choose valid active weekdays.";
 if(slot.weekdayHours!==undefined){
  if(slot.department!=="Management"||slot.dailyHours)return "Recurring weekday hours are available only for Management positions.";
  if(!slot.weekdayHours||typeof slot.weekdayHours!=="object"||Array.isArray(slot.weekdayHours))return "Invalid recurring weekday hours.";
  for(const [day,time] of Object.entries(slot.weekdayHours))if(!/^[0-6]$/.test(day)||!slot.weekdays.includes(Number(day))||!time||typeof time!=="object"||!exactKeys(time,["start","end"])||scheduleDuration(time)===null)return "Invalid recurring weekday hours or unscheduled day.";
 }
 if(!Number.isInteger(slot.headcount)||slot.headcount<1)return "Headcount must be a whole number of at least one.";
 if(!Array.isArray(slot.eligibleFunctions)||!slot.eligibleFunctions.length||new Set(slot.eligibleFunctions).size!==slot.eligibleFunctions.length||slot.eligibleFunctions.some(fn=>!scheduleFunctions.includes(fn)))return "Choose existing eligible Work Profile functions.";
 if(slot.eligibleStaffType!==undefined&&!["STAFF","VOLUNTEER"].includes(slot.eligibleStaffType))return "Invalid staff eligibility.";
 if(typeof slot.required!=="boolean"||typeof slot.archived!=="boolean"||!["BLOCK","WARN","INFORM"].includes(slot.severity)||!Number.isInteger(slot.order)||slot.order<0)return "Invalid slot requirement, severity or order.";
 return null;
}
export function scheduleTemplateError(template:ScheduleTemplate):string|null {
 if(!template||!exactKeys(template,["id","propertyId","name","description","version","archived","slots"]))return "Invalid template fields.";
 if(typeof template.id!=="string"||!template.id||typeof template.propertyId!=="string"||!template.propertyId||typeof template.name!=="string"||!template.name.trim()||typeof template.description!=="string")return "Template name and property are required.";
 if(typeof template.archived!=="boolean"||!Number.isInteger(template.version)||template.version<1||!Array.isArray(template.slots))return "Invalid template version or state.";
 if(new Set(template.slots.map(slot=>slot?.id)).size!==template.slots.length)return "Template slot IDs must be unique.";
 for(const slot of template.slots){const error=templateSlotError(slot);if(error)return error;}
 const names=template.slots.filter(slot=>!slot.archived).map(slot=>`${slot.department}:${slot.name.trim().toLowerCase()}`);
 if(new Set(names).size!==names.length)return "Active slot names must be distinct within their department; use headcount for multiple positions.";
 return null;
}
export function saveScheduleTemplate(state:ToolsState,input:ScheduleTemplate):ToolsState {
 const previous=state.scheduleTemplates?.find(row=>row.id===input.id);
 if(previous&&previous.propertyId!==input.propertyId)throw new Error("Template property cannot be changed.");
 if(previous?.slots.some(slot=>!input.slots.some(row=>row.id===slot.id)))throw new Error("Archive slots instead of deleting their history.");
 const template={...input,version:previous?previous.version+1:1};
 const error=scheduleTemplateError(template);if(error)throw new Error(error);
 return {...state,scheduleTemplates:previous?(state.scheduleTemplates??[]).map(row=>row.id===template.id?template:row):[...(state.scheduleTemplates??[]),template]};
}
export function templateWeekFor(state:Pick<ToolsState,"scheduleTemplateWeeks">,weekStart:string,propertyId=schedulePropertyId){
 return state.scheduleTemplateWeeks?.find(row=>row.propertyId===propertyId&&row.weekStart===weekStart);
}
export function applyScheduleTemplate(state:ToolsState,templateId:string,weekStart:string,propertyId:string,nextId:()=>string):ToolsState {
 if(!scheduleWeekDates(weekStart).length||weekStartForDate(weekStart)!==weekStart)throw new Error("Choose a valid Monday.");
 const source=state.scheduleTemplates?.find(row=>row.id===templateId&&row.propertyId===propertyId&&!row.archived);
 if(!source)throw new Error("An active template for this property is required.");
 const error=scheduleTemplateError(source);if(error)throw new Error(error);
 if(!source.slots.some(slot=>!slot.archived))throw new Error("Add at least one active slot before applying.");
 const previous=templateWeekFor(state,weekStart,propertyId);
 if(previous?.published||state.schedulePublications?.[weekStart]?.status==="PUBLISHED"||state.scheduleAssignments.some(row=>weekStartForDate(row.date)===weekStart&&row.status==="PUBLISHED"))throw new Error("Published template history cannot be reapplied.");
 const snapshot:ScheduleTemplateWeek={id:previous?.id??nextId(),propertyId,weekStart,templateId:source.id,templateVersion:source.version,templateName:source.name,slots:structuredClone(source.slots),overrides:{},published:false};
 // Reapplying replaces expectations only. Existing shifts remain canonical, with no stale slot linkage.
 return {...state,scheduleStatus:scheduleDraftSummary(state,new Set([weekStart])),schedulePublications:{...state.schedulePublications,[weekStart]:{weekStart,status:"DRAFT"}},scheduleTemplateWeeks:[...(state.scheduleTemplateWeeks??[]).filter(row=>row.id!==previous?.id),snapshot],scheduleAssignments:state.scheduleAssignments.map(row=>weekStartForDate(row.date)===weekStart?{...row,status:"DRAFT",...(row.templateWeekId===previous?.id?{templateWeekId:undefined,templateSlotId:undefined,templateSeat:undefined}:{})}:row)};
}
export function slotOnDate(snapshot:ScheduleTemplateWeek,slot:ScheduleTemplateSlot,date:string){
 return {...slot,...(slot.dailyHours?usualHousekeepingTime(snapshot,slot,date):undefined),...slot.weekdayHours?.[new Date(`${date}T12:00:00Z`).getUTCDay()],...snapshot.overrides[slotDayKey(slot.id,date)]};
}
export function housekeepingRole(person:Pick<RosterPerson,"primaryFunction"|"functions">) {
  const has=(role:"Cleaning"|"Night")=>person.primaryFunction===role || person.functions?.includes(role);
  if (has("Cleaning")) return "Cleaning";
  if (has("Night")) return "Night";
  return null;
}

export function personEligibleForSlot(person:RosterPerson,slot:ScheduleTemplateSlot){
 return person.active&&(!slot.dailyHours||housekeepingRole(person)!==null)&&(!slot.eligibleStaffType||person.staffType===slot.eligibleStaffType);
}
export function templateSlotAssignment(state:ToolsState,snapshotId:string,slotId:string,date:string,seat:number,personId:string):Omit<ScheduleAssignment,"id"> {
 const snapshot=state.scheduleTemplateWeeks?.find(row=>row.id===snapshotId),slot=snapshot?.slots.find(row=>row.id===slotId&&!row.archived);
 if(!snapshot||!slot||!scheduleWeekDates(snapshot.weekStart).includes(date)||!scheduledSlotDay(snapshot,slot,date)||!Number.isSafeInteger(seat)||seat<0)throw new Error("This template position is unavailable.");
 const person=state.people.find(row=>row.id===personId);if(!person||!personEligibleForSlot(person,slot))throw new Error("Select an active, eligible canonical Person.");
 const time=slotOnDate(snapshot,slot,date);
 if(scheduleDuration(time)===null)throw new Error("Set this date's hours before assigning a person. Unscheduled days remain blank.");
 return canonicalScheduleAssignment({date,function:slot.department,position:slot.name,person:person.name,personId:person.id,start:time.start,end:time.end,location:snapshot.propertyId===schedulePropertyId?"Apapacho":snapshot.propertyId,status:"DRAFT",templateWeekId:snapshot.id,templateSlotId:slot.id,templateSeat:seat});
}
/** Moving outside an applied slot becomes a custom shift; coverage expectations stay pinned. */
export function editedScheduleAssignment(state:ToolsState,row:ScheduleAssignment,patch:Partial<Omit<ScheduleAssignment,"id">>):ScheduleAssignment {
 const merged={...row,...patch},snapshot=state.scheduleTemplateWeeks?.find(week=>week.id===merged.templateWeekId),slot=snapshot?.slots.find(slot=>slot.id===merged.templateSlotId&&!slot.archived);
 const detached=merged.templateWeekId&&(!snapshot||!slot||weekStartForDate(merged.date)!==snapshot.weekStart||!scheduledSlotDay(snapshot,slot,merged.date)||merged.function!==slot.department||merged.position!==slot.name);
 return canonicalScheduleAssignment({...merged,...(detached?{templateWeekId:undefined,templateSlotId:undefined,templateSeat:undefined}:{})});
}
export function overrideTemplateSlot(state:ToolsState,snapshotId:string,slotId:string,date:string,start:string,end:string):ToolsState {
 const snapshot=state.scheduleTemplateWeeks?.find(row=>row.id===snapshotId),slot=snapshot?.slots.find(row=>row.id===slotId&&!row.archived);
 if(!snapshot||snapshot.published||state.schedulePublications?.[snapshot.weekStart]?.status==="PUBLISHED")throw new Error("Published template history cannot be overridden.");
 if(!slot||!scheduleWeekDates(snapshot.weekStart).includes(date)||!scheduledSlotDay(snapshot,slot,date)||scheduleDuration({start,end})===null)throw new Error("Choose valid slot times and an active date.");
 const affectedIds=new Set(assignmentsForTemplateSlot(state.scheduleAssignments,snapshot,slot,date).map(row=>row.id));
 const assignments=state.scheduleAssignments.map(row=>affectedIds.has(row.id)?canonicalScheduleAssignment({...row,start,end,status:"DRAFT" as const}):row);
 for(const row of assignments.filter(row=>affectedIds.has(row.id))){const errors=validateScheduleCandidate(assignments,state.people,snapshot.weekStart,row);if(errors.length)throw new Error(errors.map(issue=>issue.message).join("\n"));}
 return {...state,scheduleStatus:scheduleDraftSummary(state,new Set([snapshot.weekStart])),scheduleAssignments:assignments,schedulePublications:{...state.schedulePublications,[snapshot.weekStart]:{weekStart:snapshot.weekStart,status:"DRAFT"}},scheduleTemplateWeeks:state.scheduleTemplateWeeks?.map(row=>row.id===snapshotId?{...row,overrides:{...row.overrides,[slotDayKey(slotId,date)]:{start,end}}}:row)};
}
/** A projection over canonical shifts, including exact copied/custom occurrences. */
export function assignmentsForTemplateSlot(assignments:ScheduleAssignment[],snapshot:ScheduleTemplateWeek,slot:ScheduleTemplateSlot,date:string){
 const time=slotOnDate(snapshot,slot,date);
 return assignments.filter(row=>row.date===date&&((row.templateWeekId===snapshot.id&&row.templateSlotId===slot.id)||(!row.templateWeekId&&row.function===slot.department&&row.position===slot.name&&row.start===time.start&&row.end===time.end))).sort((a,b)=>(a.templateSeat??999)-(b.templateSeat??999)||a.id.localeCompare(b.id));
}
export function nextTemplateSeat(rows:ScheduleAssignment[]){
 const used=new Set(rows.map(row=>row.templateSeat).filter(seat=>seat!==undefined));
 let seat=0;while(used.has(seat))seat++;return seat;
}
/** Published definitions stay frozen; shift edits follow existing unpublish authority. */
export function editTemplateOccurrenceTimes(state:ToolsState,snapshotId:string,slotId:string,date:string,start:string,end:string):ToolsState{
 const snapshot=state.scheduleTemplateWeeks?.find(row=>row.id===snapshotId);
 if(!snapshot?.published)return overrideTemplateSlot(state,snapshotId,slotId,date,start,end);
 const slot=snapshot.slots.find(row=>row.id===slotId&&!row.archived);
 if(!slot||!scheduleWeekDates(snapshot.weekStart).includes(date)||!scheduledSlotDay(snapshot,slot,date)||scheduleDuration({start,end})===null)throw new Error("Choose valid slot times and an active date.");
 const affectedIds=new Set(assignmentsForTemplateSlot(state.scheduleAssignments,snapshot,slot,date).map(row=>row.id));
 if(!affectedIds.size)throw new Error("Assign a person before editing a published occurrence.");
 const assignments=state.scheduleAssignments.map(row=>affectedIds.has(row.id)?canonicalScheduleAssignment({...row,start,end,status:"DRAFT" as const}):row);
 for(const row of assignments.filter(row=>affectedIds.has(row.id))){const issues=validateScheduleCandidate(assignments,state.people,snapshot.weekStart,row);if(issues.length)throw new Error(issues.map(issue=>issue.message).join("\n"));}
 return {...state,scheduleAssignments:assignments.map(row=>weekStartForDate(row.date)===snapshot.weekStart?{...row,status:"DRAFT"}:row),scheduleStatus:scheduleDraftSummary(state,new Set([snapshot.weekStart])),schedulePublications:{...state.schedulePublications,[snapshot.weekStart]:{weekStart:snapshot.weekStart,status:"DRAFT"}}};
}
/** Add one canonical template slot and explicitly include it in this draft, atomically. */
export function addScheduleTemplateSlot(state:ToolsState,snapshotId:string,slot:ScheduleTemplateSlot):ToolsState{
 const snapshot=state.scheduleTemplateWeeks?.find(row=>row.id===snapshotId);
 if(!snapshot||snapshot.published||state.schedulePublications?.[snapshot.weekStart]?.status==="PUBLISHED")throw new Error("Published template history cannot be changed.");
 const source=state.scheduleTemplates?.find(row=>row.id===snapshot.templateId&&!row.archived);
 if(!source||!snapshotMatchesTemplate(snapshot,source))throw new Error("The template has changed. Explicitly reapply it before adding a slot to this week.");
 if(source.slots.some(row=>row.id===slot.id))throw new Error("Use a new slot ID.");
 const next=saveScheduleTemplate(state,{...source,slots:[...source.slots,slot]});
 const saved=next.scheduleTemplates!.find(row=>row.id===source.id)!;
 return {...next,scheduleStatus:scheduleDraftSummary(state,new Set([snapshot.weekStart])),schedulePublications:{...state.schedulePublications,[snapshot.weekStart]:{weekStart:snapshot.weekStart,status:"DRAFT"}},scheduleAssignments:state.scheduleAssignments.map(row=>weekStartForDate(row.date)===snapshot.weekStart?{...row,status:"DRAFT"}:row),scheduleTemplateWeeks:state.scheduleTemplateWeeks!.map(row=>row.id===snapshot.id?{...row,templateVersion:saved.version,slots:structuredClone(saved.slots)}:row)};
}
/** Adapter into the existing continuous coverage engine, shared by browser and server. */
export function scheduleCoverageForWeek(state:Pick<ToolsState,"scheduleTemplateWeeks">,weekStart:string,propertyId=schedulePropertyId):readonly ScheduleCoverageRule[]{
 const snapshot=templateWeekFor(state,weekStart,propertyId);if(!snapshot)return governedScheduleCoverageRules;
 return [...governedScheduleCoverageRules,...snapshot.slots.filter(slot=>!slot.archived).flatMap(slot=>scheduleWeekDates(weekStart).filter(date=>scheduledSlotDay(snapshot,slot,date)).flatMap(date=>{
  const time=slotOnDate(snapshot,slot,date);
  if(slot.dailyHours&&scheduleDuration(time)===null)return [];
  return {id:slotDayKey(slot.id,date),source:`${snapshot.templateName} v${snapshot.templateVersion} · ${slot.name}`,department:slot.department,weekdays:[new Date(`${date}T12:00:00Z`).getUTCDay()],start:time.start,end:time.end,minimumPeople:slot.headcount,requiredPosition:slot.name,allowLegacyTimeMatch:snapshot.templateId===operatingScheduleId,eligibleFunctions:slot.eligibleFunctions,eligibleStaffType:slot.eligibleStaffType,severity:slot.required?slot.severity==="BLOCK"?"BLOCKER":slot.severity==="WARN"?"WARNING":"INFORM":"INFORM"} as ScheduleCoverageRule;
 }))];
}
export function templateWeekError(snapshot:ScheduleTemplateWeek):string|null {
 if(!snapshot||!exactKeys(snapshot,["id","propertyId","weekStart","templateId","templateVersion","templateName","slots","overrides","published"])||typeof snapshot.id!=="string"||!snapshot.id||typeof snapshot.templateId!=="string"||!snapshot.templateId||typeof snapshot.published!=="boolean")return "Invalid applied template snapshot.";
 const error=scheduleTemplateError({id:snapshot.templateId,propertyId:snapshot.propertyId,name:snapshot.templateName,description:"",version:snapshot.templateVersion,archived:false,slots:snapshot.slots});if(error)return error;
 if(!scheduleWeekDates(snapshot.weekStart).length||weekStartForDate(snapshot.weekStart)!==snapshot.weekStart)return "Invalid snapshot week.";
 if(!snapshot.overrides||typeof snapshot.overrides!=="object"||Array.isArray(snapshot.overrides))return "Invalid week overrides.";
 const keys=new Set(snapshot.slots.filter(slot=>!slot.archived).flatMap(slot=>scheduleWeekDates(snapshot.weekStart).filter(date=>scheduledSlotDay(snapshot,slot,date)).map(date=>slotDayKey(slot.id,date))));
 for(const [key,time] of Object.entries(snapshot.overrides))if(!keys.has(key)||!time||!exactKeys(time,["start","end"])||scheduleDuration(time)===null)return "Invalid week slot time override.";
 return null;
}
export function snapshotMatchesTemplate(snapshot:ScheduleTemplateWeek,template:ScheduleTemplate){
 return snapshot.propertyId===template.propertyId&&snapshot.templateId===template.id&&snapshot.templateVersion===template.version&&snapshot.templateName===template.name&&templateEqual(snapshot.slots,template.slots);
}
