import {guestAccessError} from '@/domain/brief-guest-access';
import {editorRole} from '@/domain/volunteers';
import {hasPermission,type AccessProfile,type Permission} from "@/config/access/permissions";
import type {StoredUser} from "@/server/house-store";
import {executionPlanError,participationPlanningError} from '@/domain/event-execution-plan';
import type {EventPlan,RosterPerson,ScheduleAssignment,StandardTemplateDefinition,ToolsState} from '@/domain/tools';
import {averageGuestSpendOccurrenceDenial,averageGuestSpendStandardDenial} from './event-average-guest-spend-governance';
import {planningDefinitionFromBrief} from '@/domain/event-to-activity';
import {recreationDenial} from '@/domain/calendar-recreation';
import {monday,validateScheduleCandidate,validateScheduleWeek,weekStartForDate} from '@/domain/schedule-roster';
import {checklistForActivity} from '@/domain/activity-publication';
import {occurrenceId,recurrenceError,recurringEventFromStandard,recurringPlanFromStandard,recurringPlanDates,RecurringActionTimingError} from '@/domain/activity-recurrence';
import {scheduleTemplateDenial} from './schedule-template-authorization';
import {scheduleResponsibilityDenial} from './schedule-responsibility-authorization';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import {maintenanceCanSubmit} from '@/domain/maintenance-assignment';
import {isMaintenanceContributor,maintenanceStepsComplete} from '@/domain/maintenance-steps';
import {scheduleCoverageForWeek,schedulePropertyId,templateEqual,type ScheduleTemplateWeek} from '@/domain/schedule-templates';
import {matchesOpenCoverage,unacknowledgedScheduleBlockers,type ScheduleOpenCoverage} from '@/domain/schedule-open-coverage';
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const collectionPolicy:Record<string,Permission>={scheduleAssignments:"SHIFT_EDIT",people:"USER_EDIT",retiredUserCodes:"USER_EDIT",calendarEvents:"EVENT_EDIT",activityRecurrenceSeries:"EVENT_PUBLISH",eventPlans:"EVENT_EDIT",marketingItems:"TOOLS_MARKETING",checklists:"TOOLS_CHECKLIST_BUILDER",standards:"STANDARD_EDIT",trainingPrograms:"TRAINING_EDIT",trainingProgress:"TRAINING_COMPLETE",messageTemplates:"HANDOVER_EDIT_OWN",exportHistory:"REPORT_EXPORT"};

/** Profile contact/name edits do not change roster eligibility. Preserve every
 * other field, including unknown future planning constraints, in this check. */
function personScheduleIdentity(value:unknown){
 const {name:_name,phone:_phone,email:_email,notes:_notes,availability,capabilities,...identity}=object(value);
 return {...identity,availability:availability===undefined?'':availability,capabilities:capabilities===undefined?[]:capabilities};
}

/** TOOLS/TOOLS_* navigation compatibility never authorizes another department's writes. */
export function sharedToolsDenial(before:unknown,after:unknown,profile:AccessProfile,actor:Pick<StoredUser,"id"|"displayName"|"userCode">,propertyId=schedulePropertyId,confirmedScheduleResetWeek?:string,developmentAmendments=false,reviewedPublication?:{week:string;openCoverage?:ScheduleOpenCoverage},trainingLibraryWrite=false):string|null{
 const old=object(before),next=object(after),need=(permission:Permission)=>hasPermission(profile,permission)?null:`Permission required: ${permission}.`;
 const changed=Object.keys(next).filter(key=>!equal(old[key],next[key]));
 // A full document may not silently erase a department's collection.
 if(Object.keys(old).some(key=>!(key in next)))return"Tools collections may not be omitted or removed.";
 if(changed.includes('eventPlans')&&Array.isArray(old.eventPlans)&&Array.isArray(next.eventPlans)&&Array.isArray(old.calendarEvents)&&Array.isArray(next.calendarEvents)){
  const denied=recreationDenial(old as unknown as ToolsState,next as unknown as ToolsState);if(denied)return denied;
 }
 const responsibilityError=scheduleResponsibilityDenial(old,next,profile,propertyId,developmentAmendments);if(responsibilityError)return responsibilityError;
 const configurationSave=!templateEqual(old.scheduleResponsibilityDefinitions,next.scheduleResponsibilityDefinitions);
 const templateError=scheduleTemplateDenial(old,next,profile,propertyId,configurationSave,developmentAmendments);if(templateError)return templateError;
 const scheduleRows=(Array.isArray(next.scheduleAssignments)?next.scheduleAssignments:[]) as ScheduleAssignment[];
 const people=(Array.isArray(next.people)?next.people:[]) as RosterPerson[];
 const previousPeople=(Array.isArray(old.people)?old.people:[]) as RosterPerson[];
 const profileMetadataOnly=changed.includes('people')&&changed.every(key=>['people','scheduleAssignments'].includes(key))
  &&templateEqual(previousPeople.map(personScheduleIdentity),people.map(personScheduleIdentity));
 const canonicalNamePropagation=(row:ScheduleAssignment,previous?:ScheduleAssignment)=>{
  if(!profileMetadataOnly||!previous||!row.personId||!templateEqual({...previous,person:row.person},row))return false;
  const beforePerson=previousPeople.find(person=>person.id===row.personId),person=people.find(person=>person.id===row.personId);
  return Boolean(beforePerson&&person&&typeof person.name==='string'&&person.name.trim()&&beforePerson.name!==person.name&&row.person===person.name);
 };
 const previousSchedule=(Array.isArray(old.scheduleAssignments)?old.scheduleAssignments:[]) as ScheduleAssignment[];
 const profileNamePropagationOnly=profileMetadataOnly&&scheduleRows.length===previousSchedule.length
  &&scheduleRows.every((row,index)=>{const previous=previousSchedule[index];return previous?.id===row.id&&(equal(previous,row)||canonicalNamePropagation(row,previous));});
 for(const key of changed){
  if(key==='retiredUserCodes'||key==='recyclableUserCodes'||key==='pendingUserCodeReleases')return 'Code lifecycle classifications are server-owned. Use the governed access-code action.';
  if(key==="scheduleTemplates"||key==="scheduleTemplateWeeks"||key==="scheduleResponsibilityDefinitions")continue;
  if(key==="maintenanceTickets"){const error=maintenanceDenial(old,next,need,actor);if(error)return error;continue;}
  if(key==="scheduleStatus"||key==="schedulePublications"){
   const previous=key==="scheduleStatus"?{current:{status:old[key]}}:object(old[key]),submitted=key==="scheduleStatus"?{current:{status:next[key]}}:object(next[key]);
   const changedRows=Object.entries(submitted).filter(([id,value])=>!equal(previous[id],value));
   const draftOnly=changedRows.every(([,value])=>["DRAFT","IN_REVIEW"].includes(String(object(value).status))&&Object.keys(object(value)).every(field=>["weekStart","status"].includes(field)));
   const error=need(draftOnly?"SHIFT_EDIT":"SCHEDULE_PUBLISH");if(error)return error;
   // Only the server-constructed, confirmed weekly CLEAR command uses existing property/shift authority.
   // Generic unpublish and every other week retain their separate permission requirement.
   if(Object.entries(previous).some(([id,value])=>object(value).status==="PUBLISHED"&&object(submitted[id]).status!=="PUBLISHED"&&!(key==='schedulePublications'&&id===confirmedScheduleResetWeek&&object(submitted[id]).status==='DRAFT'))){const no=need("SCHEDULE_UNPUBLISH");if(no)return no;}
   if(changedRows.some(([,value])=>!["DRAFT","IN_REVIEW","PUBLISHED","ARCHIVED"].includes(String(object(value).status))))return"Invalid schedule publication status.";
   continue;
  }
  const permission=collectionPolicy[key];if(!permission)return`Tools field ${key} has no client mutation authority.`;
  const special=['scheduleAssignments','trainingPrograms','trainingProgress','calendarEvents','eventPlans'].includes(key);
  if(!special){const error=need(permission);if(error)return error;}
  if(key==='trainingProgress'&&!(['TRAINING_COMPLETE','TRAINING_ASSIGN','TRAINING_COMPETENCY_VERIFY','TRAINING_CERTIFY'] as const).some(p=>hasPermission(profile,p)))return 'Training progress authority required.';
  if(key==='trainingPrograms'){
   const previous=Array.isArray(old[key])?(old[key] as unknown[]).map(object):[],submitted=Array.isArray(next[key])?(next[key] as unknown[]).map(object):[];
   if(previous.some(row=>!submitted.some(nextRow=>nextRow.id===row.id)))return 'Training history cannot be removed.';
   if(previous.some(row=>row.status==='PUBLISHED'&&!equal(row,submitted.find(r=>r.id===row.id))))return 'Published training is immutable. Create a new version.';
   if(!trainingLibraryWrite&&submitted.some(row=>{
    const prior=previous.find(p=>p.id===row.id);
    return !equal(row,prior)&&(prior?.seriesId||row.seriesId||row.previousId||Array.isArray(row.modules)&&row.modules.some(m=>object(m).materials||object(m).standard||object(m).additionalStandards||object(m).standardGap||object(m).video));
   }))return 'Use the Training Library to change versioned lessons and files.';
   for(const row of submitted){const prior=previous.find(prior=>prior.id===row.id);if(equal(prior,row))continue;const denied=need(prior||!hasPermission(profile,'TRAINING_CREATE')?'TRAINING_EDIT':'TRAINING_CREATE');if(denied)return denied;}
  }
  if(!Array.isArray(next[key]))return`Invalid Tools collection: ${key}.`;
  const prior=Array.isArray(old[key])?(old[key] as unknown[]).map(object):[],rows=(next[key] as unknown[]).map(object),ids=rows.map(row=>key==="trainingProgress"&&[row.personId,row.programId,row.moduleId].every(v=>typeof v==="string"&&v)?`${row.personId}:${row.programId}:${row.moduleId}`:row.id);
  if(key!=="retiredUserCodes"&&(ids.some(id=>typeof id!=="string"||!id)||new Set(ids).size!==ids.length))return`Invalid or duplicate IDs in ${key}.`;
  if(key==="people"&&rows.some(row=>row.staffType!==undefined&&!["STAFF","VOLUNTEER"].includes(String(row.staffType))))return "Invalid staff type.";
  if(key==="people"){
   if(prior.some(person=>!rows.some(row=>row.id===person.id)))return "Person removal must use /api/people so attached access and history are protected.";
   for(const person of rows){const previous=prior.find(row=>row.id===person.id);
    if(!previous&&editorRole(String(person.id)))return 'Reserved Person identity.';
    if(previous?.staffType!=='VOLUNTEER'&&person.staffType==='VOLUNTEER')return 'Change staff type through the volunteer profile action.';
    if(previous?.staffType==='VOLUNTEER'&&!equal(previous,person)&&!previousPeople.some(p=>p.active&&p.authUserId===actor.id&&editorRole(p.id)))return 'Volunteer management access required.';
    if(!equal(previous?.photo,person.photo)||!equal(previous?.photoAudit,person.photoAudit))return 'Staff photos are server-owned. Use the authorized photo upload or remove action.';
    if(previous&&!equal(previous.active,person.active))return "Person active-state changes must use the governed People lifecycle action.";
    if(!equal(previous?.authUserId,person.authUserId))return "Login bindings are server-owned. Use the explicit People binding action.";
    if(!equal(previous?.userCode,person.userCode))return 'Code snapshots are server-owned. Enable or restore access through People.';
   }
  }
  if(key==="calendarEvents"){
   if(prior.some(row=>!rows.some(nextRow=>nextRow.id===row.id)))return"Event and Activity briefs may only be deleted through the governed Delete Draft command.";
   for(const row of rows){const previous=prior.find(item=>item.id===row.id);
    if(!equal(previous?.cancellation,row.cancellation)||!equal(previous?.replacesId,row.replacesId))return 'Calendar cancellation and replacement history is server-owned.';
    if(previous?.cancellation&&object(previous.cancellation).replacementId&&row.status!=='ARCHIVED')return 'This date has a replacement. Review it in House Calendar.';
    if(!equal(previous?.eventLeadPersonId,row.eventLeadPersonId)&&row.eventLeadPersonId!==undefined){
     const people=(Array.isArray(old.people)?old.people:[]) as RosterPerson[],person=people.find(person=>person.id===row.eventLeadPersonId);
     if(!['EVENT','ACTIVITY'].includes(String(row.type))||!person?.authUserId||explicitPersonForAuthUser(people,person.authUserId)?.id!==person.id)return 'Event Lead requires one active Person with an explicit login binding.';
    }
    if(!previous)continue;
    if(previous.type!==row.type)return 'Calendar object types cannot be rewritten. Use Recreate as to preserve the source and its history.';
    if(!equal(previous.briefArchive,row.briefArchive))return"Brief archival metadata is server-owned. Use Archive Brief.";
    if(previous.briefArchive&&row.status!=="ARCHIVED")return"An archived brief cannot be restored through a generic calendar edit.";
    const storedPlan=(Array.isArray(old.eventPlans)?old.eventPlans:[]).map(object).find(plan=>plan.eventId===row.id),submittedPlan=(Array.isArray(next.eventPlans)?next.eventPlans:[]).map(object).find(plan=>plan.eventId===row.id);
    if(storedPlan&&submittedPlan){try{const denied=averageGuestSpendOccurrenceDenial(submittedPlan as unknown as EventPlan,storedPlan as unknown as EventPlan,next as unknown as ToolsState,undefined,old as unknown as ToolsState);if(denied)return denied;}catch{return 'Invalid Average Guest Spend occurrence definition. Nothing was saved.';}}
   }
  }
  if(key==="eventPlans"&&prior.some(row=>!rows.some(nextRow=>nextRow.id===row.id)))return"Event Plans may only be deleted through the governed Delete Draft command.";
  if(key==="activityRecurrenceSeries"){
   if(prior.some(row=>!rows.some(nextRow=>nextRow.id===row.id)))return"Recurring Activity history cannot be deleted; pause the series instead.";
   const standards=Array.isArray(next.standards)?next.standards.map(object):[];
   for(const row of rows){const invalid=recurrenceError(row as never);if(invalid)return invalid;const standard=standards.find(item=>item.id===row.activityStandardId&&item.version===row.activityStandardVersion&&item.status==="PUBLISHED");if(!standard||object(standard.activityDefinition).activityKey!==row.activityKey)return"Recurring Activities must pin an available published version of the same Activity Standard.";}
  }
  if(key==="scheduleAssignments"){
   for(const row of rows){const previous=prior.find(p=>p.id===row.id);if(!previous)continue;const fields=Object.keys({...previous,...row}).filter(field=>!equal(previous[field],row[field]));if(fields.some(field=>!['personId','person','personName','humanAttribution'].includes(field))){const error=need('SHIFT_EDIT');if(error)return error;}}
   const scheduleRows=rows as unknown as ScheduleAssignment[],people=(Array.isArray(next.people)?next.people:[]) as RosterPerson[];
   for(const row of scheduleRows){if(profileNamePropagationOnly||equal(prior.find(value=>value.id===row.id),row))continue;const week=weekStartForDate(String(row.date||"")),invalid=validateScheduleCandidate(scheduleRows,people,week,row);if(invalid.length)return`Schedule integrity: ${invalid[0].message}`;}
   if(rows.some(row=>row.status==="PUBLISHED"&&!equal(prior.find(p=>p.id===row.id),row))){const no=need("SCHEDULE_PUBLISH");if(no)return no;}
   if(prior.some(row=>row.status==="PUBLISHED"&&rows.find(p=>p.id===row.id)?.status!=="PUBLISHED"&&!(confirmedScheduleResetWeek&&weekStartForDate(String(row.date))===confirmedScheduleResetWeek&&!rows.some(p=>p.id===row.id)))){const no=need("SCHEDULE_UNPUBLISH");if(no)return no;}
   if(rows.some(row=>!prior.some(p=>p.id===row.id))){const no=need("SHIFT_CREATE");if(no)return no;}
   if(prior.some(row=>!rows.some(p=>p.id===row.id))){const no=need("SHIFT_DELETE");if(no)return no;}
   if(rows.some(row=>{const p=prior.find(p=>p.id===row.id);return !p||["personId","person","personName"].some(field=>!equal(p[field],row[field]));})){const no=need("SHIFT_ASSIGN");if(no)return no;}
  }
  if(key==='eventPlans'){const denied=need('EVENT_EDIT');if(denied)return denied;}
  if(key==='eventPlans'||key==='standards')for(const row of rows){
   const previous=prior.find(p=>p.id===row.id);
   if(equal(previous,row))continue;
   const source=key==='eventPlans'?row:object(row.activityDefinition);
   const wasLive=previous?.status==='PUBLISHED';
   const securityError=guestAccessError(source,row.status==='PUBLISHED',wasLive?(key==='eventPlans'?previous:object(previous.activityDefinition)):undefined);
   if(securityError)return securityError;
  }
  if(["calendarEvents","eventPlans"].includes(key)&&rows.some(row=>row.status==="PUBLISHED"&&!equal(prior.find(p=>p.id===row.id),row))){const no=need("EVENT_PUBLISH");if(no)return no;}
  if(['calendarEvents','eventPlans'].includes(key))for(const row of rows){const previous=prior.find(p=>p.id===row.id);if(equal(previous,row))continue;const denied=need(key==='eventPlans'||previous?'EVENT_EDIT':'EVENT_CREATE');if(denied)return denied;}
  // New recreation targets have already matched canonical source planning above.
  // Preserve legacy target definitions only; fresh actions still need valid exclusions.
  if(key==='eventPlans')for(const row of rows){const priorRow=prior.find(p=>p.id===row.id);if(equal(priorRow,row))continue;try{const plan=row as unknown as EventPlan,previous=priorRow as unknown as EventPlan|undefined;const inherited=canonicalRecurringPlan(old,next,plan,previous)||canonicalAppliedStandardPlan(old,next,plan,previous)||(plan.recreatedFrom&&!previous?{...plan,departmentWork:[]}:undefined);const invalid=executionPlanError(plan,inherited||previous)||averageGuestSpendOccurrenceDenial(plan,previous,next as unknown as ToolsState,undefined,old as unknown as ToolsState);if(invalid)return invalid;}catch{return 'Invalid event execution plan. Nothing was saved.';}}
  if(key==='standards')for(const row of rows){
   const previous=prior.find(item=>item.id===row.id);if(equal(previous,row))continue;
   const source=object(object(row.activityDefinition).sourceEvent),previousSource=object(object(previous?.activityDefinition).sourceEvent);
   if(previous&&Object.keys(previousSource).length&&!equal(previousSource,source))return 'Activity Standard source Event linkage cannot be changed or removed.';
   if(!Object.keys(source).length||previous&&equal(previousSource,source))continue;
   try{
    const sourceState={calendarEvents:old.calendarEvents,eventPlans:old.eventPlans} as Pick<ToolsState,'calendarEvents'|'eventPlans'>;
    // A revision retains its original provenance even if the historical Event was later archived.
    const familyVersion=prior.find(item=>item.area==='Activities'&&object(item.activityDefinition).activityKey===object(row.activityDefinition).activityKey&&equal(object(object(item.activityDefinition).sourceEvent),source));
    const canonical=familyVersion?object(object(familyVersion.activityDefinition).sourceEvent):planningDefinitionFromBrief(sourceState,String(source.eventId)).sourceEvent;
    if(!previous&&row.version===1&&familyVersion)return 'A source-backed Activity Standard already exists. Open it or create its governed next version.';
    if(row.area!=='Activities'||!canonical||Object.keys(source).length!==4||Object.entries(canonical).some(([key,value])=>source[key]!==value))return 'Activity Standard must reference the exact saved source Event and brief.';
    const sourceEvent=(old.calendarEvents as Array<Record<string,unknown>>).find(item=>item.id===source.eventId),sourcePlan=(old.eventPlans as Array<Record<string,unknown>>).find(item=>item.id===source.eventPlanId);
    if(!sourceEvent||!sourcePlan||!equal(sourceEvent,(next.calendarEvents as Array<Record<string,unknown>>).find(item=>item.id===source.eventId))||!equal(sourcePlan,(next.eventPlans as Array<Record<string,unknown>>).find(item=>item.id===source.eventPlanId)))return 'Recreating an Activity must preserve its source Event and brief unchanged.';
   }catch{return 'Source Event or saved brief is unavailable. No Activity Standard was created.';}
  }
  if(key==="standards"&&rows.some(row=>row.status==="PUBLISHED"&&!equal(prior.find(p=>p.id===row.id),row))){const no=need("STANDARD_PUBLISH");if(no)return no;}
  if(key==='standards'&&prior.some(row=>['PUBLISHED','ARCHIVED'].includes(String(row.status))&&(row as unknown as StandardTemplateDefinition).activityDefinition?.successMeasures?.some(measure=>measure.metric==='averageGuestSpend')&&!rows.some(item=>item.id===row.id)))return 'Published Average Guest Spend Standard history cannot be removed.';
  if(key==='standards')for(const row of rows){
   const standard=row as unknown as StandardTemplateDefinition;
   const previous=prior.find(p=>p.id===row.id) as unknown as StandardTemplateDefinition|undefined;
   if(equal(previous,row))continue;
   try{
    const invalid=averageGuestSpendStandardDenial(standard,previous);
    if(invalid)return invalid;
    // A revision starts as an exact copy. Allow the planner to open it and
    // correct an older target before publication, preserving its source.
    const source=previous??(standard.status==='DRAFT'&&standard.activityDefinition?.activityKey?
     (prior as unknown as StandardTemplateDefinition[]).find(p=>p.status==='PUBLISHED'&&p.version+1===standard.version&&p.activityDefinition?.activityKey===standard.activityDefinition?.activityKey):undefined);
    const rateError=participationPlanningError(standard.activityDefinition?.successMeasures,source?.activityDefinition?.successMeasures,standard.status==='PUBLISHED'&&previous?.status!=='PUBLISHED');
    if(rateError)return rateError;
   }catch{return 'Invalid Activity Standard target. Nothing was saved.';}
  }
  if(key==="trainingProgress"&&rows.some(row=>row.status==="CERTIFIED"&&!equal(prior.find(p=>p.personId===row.personId&&p.programId===row.programId&&p.moduleId===row.moduleId),row))){const no=need("TRAINING_CERTIFY");if(no)return no;}
 }
 const recurrenceState=next as unknown as Partial<ToolsState>,previousEvents=(old as unknown as Partial<ToolsState>).calendarEvents||[];
 for(const event of recurrenceState.calendarEvents||[]){
  if(!event.recurrenceSeriesId||event.status==='ARCHIVED'||equal(event,previousEvents.find(row=>row.id===event.id)))continue;
  const series=recurrenceState.activityRecurrenceSeries?.find(row=>row.id===event.recurrenceSeriesId),plan=recurrenceState.eventPlans?.find(row=>row.eventId===event.id);
  if(!series||event.type!=='ACTIVITY'||event.id!==occurrenceId(series.id,event.recurrenceDate||event.date)||!event.recurrenceDate||!plan||plan.activityStandardId!==event.activityStandardId||plan.activityStandardVersion!==event.activityStandardVersion)return 'A recurring Activity requires its stable occurrence identity and matching canonical Event Plan.';
 }
 // Publication metadata is a mutation path too: validate stored, unchanged rows.
 const publishedWeeks=new Set<string>();
 for(const [week,value] of Object.entries(object(next.schedulePublications))){
  const prior=object(object(old.schedulePublications)[week]),submitted=object(value);
  if(submitted.status==='PUBLISHED'&&!templateEqual(prior.openCoverage,submitted.openCoverage)&&!(reviewedPublication?.week===week&&templateEqual(reviewedPublication.openCoverage,submitted.openCoverage)))return 'Open coverage acknowledgement requires the reviewed Schedule publication command.';
  if(object(value).status==="PUBLISHED"&&!equal(object(old.schedulePublications)[week],value)){
   if(weekStartForDate(week)!==week||object(value).weekStart!==undefined&&object(value).weekStart!==week)return "Invalid schedule publication week.";
   publishedWeeks.add(week);
  }
 }
 for(const row of scheduleRows){
  const previous=previousSchedule.find(prior=>prior.id===row.id);
  // The existing row/permission/template checks above still run. Updating the
  // exact same Person's readable name is not publication of its historical week.
  if(row.status==="PUBLISHED"&&!equal(previous,row)&&!profileNamePropagationOnly)publishedWeeks.add(weekStartForDate(row.date));
 }
 if(next.scheduleStatus==="PUBLISHED"&&old.scheduleStatus!=="PUBLISHED"&&!publishedWeeks.size)for(const row of scheduleRows)publishedWeeks.add(weekStartForDate(row.date));
 if(next.scheduleStatus==="PUBLISHED"&&old.scheduleStatus!=="PUBLISHED"&&!scheduleRows.length)return "Schedule integrity: there are no assignments to publish.";
 for(const week of publishedWeeks){
  // Assignment integrity/permissions above still apply. Already shared weeks are not released again.
  if((week>=monday()||developmentAmendments)&&object(object(old.schedulePublications)[week]).status==="PUBLISHED"&&equal(object(old.schedulePublications)[week],object(next.schedulePublications)[week]))continue;
  const validation=validateScheduleWeek(scheduleRows,people,week,scheduleCoverageForWeek({scheduleTemplateWeeks:next.scheduleTemplateWeeks as ScheduleTemplateWeek[]|undefined},week,propertyId));
  const acknowledgement=reviewedPublication?.week===week&&matchesOpenCoverage(reviewedPublication.openCoverage,validation.issues)&&templateEqual(object(object(next.schedulePublications)[week]).openCoverage,reviewedPublication.openCoverage)?reviewedPublication.openCoverage:undefined;
  const blockers=unacknowledgedScheduleBlockers(validation.issues,acknowledgement);if(blockers.length)return `Schedule integrity: ${blockers.map(issue=>issue.message).join("; ")}`;
  if((next.scheduleTemplateWeeks as ScheduleTemplateWeek[]|undefined)?.some(snapshot=>snapshot.propertyId===propertyId&&snapshot.weekStart===week&&!snapshot.published))return "Published schedule must freeze its template snapshot.";
 }
 return null;
}

/** Only an exact derivation from an already persisted published Standard may inherit legacy definitions. */
function canonicalRecurringPlan(old:Record<string,unknown>,next:Record<string,unknown>,plan:EventPlan,previous?:EventPlan):EventPlan|undefined{
 const before=old as unknown as Partial<ToolsState>,after=next as unknown as Partial<ToolsState>;
 const event=after.calendarEvents?.find(row=>row.id===plan.eventId&&row.type==='ACTIVITY'&&row.recurrenceSeriesId&&!row.recurrenceOverride);
 const series=after.activityRecurrenceSeries?.find(row=>row.id===event?.recurrenceSeriesId);
 if(!event||!series||event.id!==occurrenceId(series.id,event.recurrenceDate||event.date)||event.recurrenceDate!==event.date)return;
 const standard=before.standards?.find(row=>row.id===event.activityStandardId&&row.version===event.activityStandardVersion&&row.status==='PUBLISHED'&&row.activityDefinition?.activityKey===series.activityKey);
 if(!standard||plan.activityStandardId!==standard.id||plan.activityStandardVersion!==standard.version)return;
 const oldEvent=before.calendarEvents?.find(row=>row.id===event.id);
 const expectedEvent={...recurringEventFromStandard(series,event.date,standard,oldEvent,before.people),recurrenceArchived:event.recurrenceArchived};
 if(!equal(event,oldEvent)&&(!equal(event,expectedEvent)||series.activityStandardId!==standard.id||series.activityStandardVersion!==standard.version))return;
 let dates:ReturnType<typeof recurringPlanDates>;
 try{dates=recurringPlanDates(series,standard,event.date,{calendarEvents:before.calendarEvents||[],standards:before.standards});}
 catch(error){
  // A stored plan still validates against its stored baseline. Ambiguous source
  // timing prevents new inheritance, not an otherwise authorized ordinary edit.
  if(previous&&error instanceof RecurringActionTimingError)return;
  throw error;
 }
 const inherited=recurringPlanFromStandard(event.id,standard,previous,dates,event);
 return equal(plan,inherited)?inherited:undefined;
}

/** Applying a stored published Standard is inheritance, not authoring new legacy exceptions. */
function canonicalAppliedStandardPlan(old:Record<string,unknown>,next:Record<string,unknown>,plan:EventPlan,previous?:EventPlan):EventPlan|undefined{
 const before=old as unknown as Partial<ToolsState>,after=next as unknown as Partial<ToolsState>;
 const oldEvent=before.calendarEvents?.find(row=>row.id===plan.eventId&&row.type==='ACTIVITY'&&!row.recurrenceSeriesId&&!row.briefArchive);
 const event=after.calendarEvents?.find(row=>row.id===oldEvent?.id);
 const standard=before.standards?.find(row=>row.id===plan.activityStandardId&&row.version===plan.activityStandardVersion&&row.area==='Activities'&&row.status==='PUBLISHED'&&row.activityDefinition);
 if(!oldEvent||!event||!standard||!equal(standard,after.standards?.find(row=>row.id===standard.id)))return;
 if(!equal(previous,before.eventPlans?.find(row=>row.eventId===event.id)))return;
 const pinned=before.standards?.find(row=>row.id===(oldEvent.activityStandardId||previous?.activityStandardId));
 const activityIdentity=pinned?.activityDefinition?.activityKey||oldEvent.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
 const definition=standard.activityDefinition!;
 if(definition.activityKey!==activityIdentity)return;
 if(!previous && oldEvent.activityStandardId===standard.id && oldEvent.activityStandardVersion===standard.version
   && event.status==='PUBLISHED' && !event.briefArchive && !event.recurrenceSeriesId){
  // Only an exact server-derived copy can inherit legacy exclusions.
  try{
   const dated=checklistForActivity(event,[standard]);
   if(equal(plan,dated))return dated;
  }catch{ /* Existing manual Apply Standard still has its own exact check below. */ }
 }
 const expectedEvent={...oldEvent,title:definition.title,start:definition.start,end:definition.end,location:definition.location,owner:definition.owner,expectedAttendance:definition.expectedAttendance,promise:definition.guestPromise,guestFacing:true,status:'PUBLISHED',activityStandardId:standard.id,activityStandardVersion:standard.version};
 if(!equal(event,expectedEvent))return;
 const inherited=recurringPlanFromStandard(event.id,standard,previous,undefined,event);
 return equal(plan,inherited)?inherited:undefined;
}

function maintenanceDenial(old:Record<string,unknown>,next:Record<string,unknown>,need:(p:Permission)=>string|null,actor:Pick<StoredUser,"id"|"displayName"|"userCode">){
 if(!Array.isArray(next.maintenanceTickets))return"Invalid maintenance collection.";
 const prior=Array.isArray(old.maintenanceTickets)?old.maintenanceTickets.map(object):[],rows=next.maintenanceTickets.map(object),ids=rows.map(row=>row.id);
 if(ids.some(id=>typeof id!=="string"||!id)||new Set(ids).size!==ids.length)return"Maintenance IDs must be unique.";
 if(prior.some(row=>!rows.some(next=>next.id===row.id)))return"Maintenance history cannot be deleted through shared state.";
 const person=explicitPersonForAuthUser((Array.isArray(old.people)?old.people:[]) as RosterPerson[],actor.id,actor.userCode);
 for(const row of rows){
  const p=prior.find(p=>p.id===row.id);if(equal(p,row))continue;
  if(!equal(p?.repairRoute,row.repairRoute)){
   if(row.repairRoute!=='IN_HOUSE'&&row.repairRoute!=='ESCALATE')return 'Choose in-house or escalation.';
   if(p?.ownerClosure||row.status==='CLOSED'||row.status==='VERIFIED')return 'This repair decision is archived.';
  }
  if(!equal(p?.ownerClosure,row.ownerClosure))return 'The Owner closure receipt is server-owned.';
  if(!equal(p?.workSteps,row.workSteps))return 'Repair steps and their history are server-owned. Use the repair step action.';
  if(!["OPEN","DIAGNOSING","ASSIGNED","SUBMITTED","VERIFIED","CLOSED"].includes(String(row.status)))return"Invalid maintenance status.";
  if(!p){const no=need("MAINTENANCE_CREATE");if(no)return no;if(row.status!=="OPEN"||row.verification)return"New maintenance must start OPEN without verification.";continue;}
  if(["sourceWorkId","sourceRequirementId"].some(key=>!equal(p[key],row[key])))return"Maintenance source provenance is immutable through shared state.";
  const fields=Object.keys({...p,...row}).filter(key=>!equal(p[key],row[key]));
  if((p.status==="VERIFIED"||p.status==="CLOSED")&&fields.some(key=>!["status","verification"].includes(key)))return"Verified maintenance evidence and outcome are immutable until an authorized reopen.";
  if(fields.some(key=>["assignedPersonId","assignedPersonName","requiredOutcome","assignmentDue","assignedAt","owner"].includes(key))){const no=need("MAINTENANCE_ASSIGN");if(no)return no;}
  if(fields.includes("evidence")){const no=need("MAINTENANCE_EVIDENCE_ADD");if(no)return no;const evidence=row.evidence;if(!Array.isArray(evidence)||!Array.isArray(p.evidence)||p.evidence.some((entry,index)=>evidence[index]!==entry))return 'Existing Maintenance evidence cannot be erased or rewritten.';}
  if(fields.includes("defectImpact")){const no=need("MAINTENANCE_VERIFY");if(no)return no;return"Defect impact cannot be downgraded through a generic maintenance edit.";}
  if(fields.some(key=>!["status","verification","evidence","assignedPersonId","assignedPersonName","requiredOutcome","assignmentDue","assignedAt","owner"].includes(key))){const no=need("MAINTENANCE_UPDATE");if(no)return no;}
  if(fields.includes("verification")||fields.includes("status")){
   if(row.status==='SUBMITTED'&&!maintenanceStepsComplete(p as unknown as import('@/domain/tools').MaintenanceTicket))return 'Complete every repair step before submitting the repair for independent verification.';
   if(row.status==='SUBMITTED'&&['ASSIGNED','DIAGNOSING'].includes(String(p.status))&&!maintenanceCanSubmit(p as unknown as import('@/domain/tools').MaintenanceTicket))return 'A named assignment, required outcome and due commitment are required before submission.';
   if(row.status==="VERIFIED"||row.status==="CLOSED"){
    if(!maintenanceStepsComplete(p as unknown as import('@/domain/tools').MaintenanceTicket))return 'Complete the recorded repair steps before independent repair verification.';
    const no=need("MAINTENANCE_VERIFY");if(no)return no;
    if(!((p.status==="SUBMITTED"&&row.status==="VERIFIED")||(p.status==="VERIFIED"&&row.status==="CLOSED")))return"Maintenance verification requires submitted work before verification and verification before closure.";
    if(!person||!p.assignedPersonId||!p.assignedPersonName||isMaintenanceContributor(p as unknown as import('@/domain/tools').MaintenanceTicket,person.id,actor.id))return"An explicitly bound independent verifier who did not perform the repair steps and a named maintenance assignee are required.";
    if(!Array.isArray(p.evidence)||!p.evidence.length||typeof row.verification!=="string"||!row.verification.trim())return"Stored evidence and a verification result are required.";
    if(fields.some(key=>!["status","verification"].includes(key)))return"Verification cannot simultaneously rewrite the submitted work.";
   }else{
    if(fields.includes("verification"))return"Verification text is server-guarded with the verification transition.";
    // A return from verified/closed work is a reopen, even when its target is SUBMITTED.
    // VERIFIED -> CLOSED stays in the verification/forward-closure branch above.
    const no=need(p.status==="VERIFIED"||p.status==="CLOSED"?"MAINTENANCE_REOPEN":row.status==="SUBMITTED"?"MAINTENANCE_COMPLETE":p.status==='ASSIGNED'&&row.status==='DIAGNOSING'?'MAINTENANCE_ACCEPT':"MAINTENANCE_UPDATE");if(no)return no;
   }
  }
 }
 return null;
}
