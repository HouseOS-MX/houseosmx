import {hasPermission,hasPropertyAccess,type AccessProfile} from "@/config/access/permissions";
import {regularSlotDay,nextTemplateSeat,personEligibleForSlot,schedulePropertyId,scheduleTemplateError,snapshotMatchesTemplate,templateEqual,templateSlotAssignment,templateWeekError,type ScheduleTemplate,type ScheduleTemplateWeek} from "@/domain/schedule-templates";
import type {ToolsState} from "@/domain/tools";
import {isOperatingWeek} from "@/domain/schedule-responsibilities";
import {monday} from "@/domain/schedule-roster";
import {propertyToday} from "@/domain/schedule-week-reset";
const equal=templateEqual;
const rows=<T>(value:unknown)=>Array.isArray(value)?value as T[]:[];

/** The generic Tools write still requires all existing roster permissions separately. */
export function scheduleTemplateDenial(old:Record<string,unknown>,next:Record<string,unknown>,profile:AccessProfile,propertyId=schedulePropertyId,configurationSave=false,developmentAmendments=false):string|null {
 try {
 const templates=rows<ScheduleTemplate>(next.scheduleTemplates),previousTemplates=rows<ScheduleTemplate>(old.scheduleTemplates);
 const weeks=rows<ScheduleTemplateWeek>(next.scheduleTemplateWeeks),previousWeeks=rows<ScheduleTemplateWeek>(old.scheduleTemplateWeeks);
 const authority=(property:string)=>property===propertyId&&hasPropertyAccess(profile,property);
 for(const key of ["scheduleTemplates","scheduleTemplateWeeks"]){
  if(next[key]!==undefined&&!Array.isArray(next[key]))return "Template collections must be arrays.";
  const collection=rows<{id:string}>(next[key]);if(collection.some(row=>!row?.id)||new Set(collection.map(row=>row.id)).size!==collection.length)return "Template IDs must be unique.";
  if(rows<{id:string}>(old[key]).some(row=>!collection.some(candidate=>candidate.id===row.id)))return "Template and applied-week history cannot be deleted.";
 }
 for(const template of templates){
  const prior=previousTemplates.find(row=>row.id===template.id);if(equal(prior,template))continue;
  if(!hasPermission(profile,"SCHEDULE_TEMPLATE_MANAGE"))return "Permission required: SCHEDULE_TEMPLATE_MANAGE.";
  if(!authority(template.propertyId)||prior&&prior.propertyId!==template.propertyId)return "Template property access required; property cannot be transferred.";
  const error=scheduleTemplateError(template);if(error)return error;
  if(template.version!==(prior?prior.version+1:1))return "Template edits must advance the version exactly once.";
  if(prior?.slots.some(slot=>!template.slots.some(row=>row.id===slot.id)))return "Archive template slots instead of deleting them.";
 }
 const publications=(next.schedulePublications??{}) as ToolsState["schedulePublications"];
 for(const snapshot of weeks){
  const prior=previousWeeks.find(row=>row.id===snapshot.id);if(equal(prior,snapshot))continue;
  if(!authority(snapshot.propertyId)||prior&&prior.propertyId!==snapshot.propertyId)return "Applied template property access required.";
  const error=templateWeekError(snapshot);if(error)return error;
  for(const [key,time] of Object.entries(snapshot.overrides)){
   if(!developmentAmendments&&snapshot.slots.some(slot=>slot.dailyHours&&key.startsWith(slot.id+':'))&&key.slice(-10)<propertyToday()&&!equal(prior?.overrides[key],time))return "Historical daily hours are protected.";
  }
  if(weeks.some(row=>row.id!==snapshot.id&&row.propertyId===snapshot.propertyId&&row.weekStart===snapshot.weekStart))return "Only one template snapshot may be applied per property and week.";
  const {overrides:_oldOverrides,published:_oldPublished,...oldDefinition}=prior??{};
  const {overrides:_overrides,published:_published,...definition}=snapshot;
  const sameDefinition=!!prior&&equal(oldDefinition,definition);
  const operating=isOperatingWeek(snapshot,next as unknown as ToolsState);
  for(const key of Object.keys(snapshot.overrides)){
   const date=key.slice(-10),slot=snapshot.slots.find(s=>s.id===key.slice(0,-11));
   if(!slot||regularSlotDay(slot,date)||prior?.overrides?.[key])continue;
   const state=next as unknown as ToolsState;
   if(!operating||slot.department==="Activities"||state.scheduleResponsibilityDefinitions?.some(row=>row.responsibilityId===slot.id&&row.oneDay))
    return "An extra shift needs an existing recurring position.";
   if(!hasPermission(profile,"SHIFT_CREATE")||!hasPermission(profile,"SHIFT_ASSIGN")||!hasPermission(profile,"SHIFT_EDIT")||(!developmentAmendments&&date<propertyToday()))
    return "Permission required to add this dated shift.";
   if(!state.scheduleAssignments.some(row=>row.templateWeekId===snapshot.id&&row.templateSlotId===slot.id&&row.date===date&&row.status!=="ARCHIVED"))
    return "Add an eligible person with the extra shift.";
  }
  // The shared Tools gate has already reconstructed and authorized this exact setup Save.
  if(configurationSave&&operating&&prior&&snapshot.published===prior.published)continue;
  const liveOccurrenceEdit=!!prior?.published&&operating&&isOperatingWeek(prior,old as unknown as ToolsState)&&sameDefinition&&snapshot.published&&(snapshot.weekStart>=monday()||developmentAmendments)&&hasPermission(profile,"SHIFT_EDIT");
  if(prior?.published&&!liveOccurrenceEdit)return "Published template history is immutable.";
  const publishing=!!prior&&!prior.published&&snapshot.published;
  if(publishing){
   const approvedCutover=operating&&prior.templateId!==snapshot.templateId;
   if((!sameDefinition&&!approvedCutover)||(!approvedCutover&&!equal(prior.overrides,snapshot.overrides))||publications?.[snapshot.weekStart]?.status!=="PUBLISHED"||!hasPermission(profile,"SCHEDULE_PUBLISH"))return "Snapshot publication must accompany validated schedule publication.";
  }else{
   if(snapshot.published&&!liveOccurrenceEdit&&!(operating&&!prior&&publications?.[snapshot.weekStart]?.status==="PUBLISHED"&&hasPermission(profile,"SCHEDULE_PUBLISH")))return "New snapshots must start unpublished.";
   if(!hasPermission(profile,"SHIFT_EDIT"))return "Permission required: SHIFT_EDIT.";
   if(!operating&&(old.schedulePublications as ToolsState["schedulePublications"])?.[snapshot.weekStart]?.status==="PUBLISHED")return "Published template history cannot be reapplied or overridden.";
   if(prior&&prior.weekStart!==snapshot.weekStart)return "Applied template week cannot be transferred.";
   if(!sameDefinition&&!operating){
    const source=templates.find(row=>row.id===snapshot.templateId&&!row.archived);
    const appended=!!prior&&snapshot.slots.length===prior.slots.length+1&&prior.slots.every((slot,index)=>equal(slot,snapshot.slots[index]))&&snapshot.templateId===prior.templateId&&snapshot.templateVersion===prior.templateVersion+1&&snapshot.templateName===prior.templateName&&equal(prior.overrides,snapshot.overrides);
    if(!source||!snapshotMatchesTemplate(snapshot,source)||Object.keys(snapshot.overrides).length&&!appended)return "Applied slots must exactly match the canonical active template.";
   }
  }
 }
 const state=next as unknown as ToolsState;
 const assignments=state.scheduleAssignments??[],priorAssignments=rows<ToolsState["scheduleAssignments"][number]>(old.scheduleAssignments);
 const seats=new Set<string>();
 for(const row of assignments){
  const previous=priorAssignments.find(value=>value.id===row.id);
  if(!row.templateWeekId){if(row.templateSlotId!==undefined||row.templateSeat!==undefined)return "Incomplete template shift linkage.";continue;}
  const snapshot=weeks.find(week=>week.id===row.templateWeekId),slot=snapshot?.slots.find(slot=>slot.id===row.templateSlotId&&!slot.archived);
  if(!snapshot||!slot)return "Template shift requires a canonical applied slot.";
  const key=`${snapshot.id}:${slot.id}:${row.date}:${row.templateSeat}`;if(seats.has(key))return "A template position already has a canonical shift.";seats.add(key);
  if(equal(previous,row))continue;
  if(!authority(snapshot.propertyId))return "Template shift property access required.";
  if(isOperatingWeek(snapshot,state)&&(!Number.isSafeInteger(row.templateSeat)||row.templateSeat!<0||row.templateSeat!>=slot.headcount))return "Responsibility headcount is already covered.";
  if(!previous&&row.templateSeat!>=slot.headcount&&row.templateSeat!==nextTemplateSeat(priorAssignments.filter(prior=>prior.templateWeekId===snapshot.id&&prior.templateSlotId===slot.id&&prior.date===row.date)))return "Add the next available canonical position.";
  const canonical=templateSlotAssignment(state,snapshot.id,slot.id,row.date,row.templateSeat!,row.personId!);
  const person=state.people.find(person=>person.id===row.personId);
  if(!person||!personEligibleForSlot(person,slot)||row.person!==person.name||row.function!==canonical.function||row.position!==canonical.position)return "Template shift must use the canonical eligible Person, department and slot.";
  if(!previous&&(row.start!==canonical.start||row.end!==canonical.end||row.endDate!==canonical.endDate||row.location!==canonical.location))return "New template shifts must use the exact instantiated slot times and location.";
 }
 return null;
 }catch{return "Invalid schedule template data. Nothing was saved.";}
}
