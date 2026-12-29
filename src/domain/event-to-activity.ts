import {activityBriefFields,activityPlanningMeasures,planBriefFields} from '@/domain/event-brief';
import type {ActivityStandardDefinition,EventPlan,ToolsState} from '@/domain/tools';

/** Carry forward planning only. Occurrence facts and the source objects remain historical truth. */
export function activityDefinitionFromEvent(state:Pick<ToolsState,'calendarEvents'|'eventPlans'>,eventId:string):ActivityStandardDefinition{
 if(state.calendarEvents.find(row=>row.id===eventId)?.type!=='EVENT')throw new Error('Source Event is unavailable or archived. No Activity Standard was created.');
 return planningDefinitionFromBrief(state,eventId);
}

export function planningDefinitionFromBrief(state:Pick<ToolsState,'calendarEvents'|'eventPlans'>,eventId:string):ActivityStandardDefinition{
 const event=state.calendarEvents.find(row=>row.id===eventId);
 if(!event||!['EVENT','ACTIVITY','SPECIAL_DATE'].includes(event.type)||event.briefArchive)throw new Error('Source Event / Activity / Special Date brief is unavailable or archived.');
 const plans=state.eventPlans.filter(row=>row.eventId===eventId);
 if(plans.length!==1)throw new Error('A single saved Event brief is required. Save or resolve the source brief before recreating it as an Activity.');
 const plan=plans[0];
 const departmentWork=(plan.departmentWork||[]).map(row=>{
  const {id,department,task,owner,executionRequired,executionExclusionReason,stage,phase,workstream,workstreamOwner,dependencyImpact,scheduledAt}=row;
  const planning={id,department,task,owner,executionRequired,executionExclusionReason,stage,phase,workstream,workstreamOwner,dependencyImpact};
  // An occurrence-specific date must not become an expired deadline for every future Activity.
  const daysBefore=scheduledAt?Math.round((Date.parse(event.date+'T12:00:00Z')-Date.parse(scheduledAt.slice(0,10)+'T12:00:00Z'))/86400000):row.daysBefore;
  const timing=scheduledAt?`Source occurrence timing: ${scheduledAt.replace('T',' ')} CDMX. Review each future occurrence deadline.`:'';
  return{...planning,sourceActionId:row.sourceActionId||row.id,status:'OPEN' as const,daysBefore,note:[row.note,timing].filter(Boolean).join('\n'),supportingDepartments:row.supportingDepartments?[...row.supportingDepartments]:undefined,dependencyIds:row.dependencyIds?[...row.dependencyIds]:undefined};
 });
 return{sourceEvent:{eventId:event.id,eventPlanId:plan.id,title:event.title,date:event.date},activityKey:event.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''),title:event.title,start:event.start,end:event.end,location:event.location,owner:event.owner,expectedAttendance:event.expectedAttendance,capacity:plan.performance?.capacity,ticketPrice:plan.performance?.ticketPrice,intention:plan.intention,guestPromise:plan.guestPromise,...activityBriefFields(plan),successMeasures:activityPlanningMeasures(plan).map(({humanAttribution:_actor,...measure})=>measure),dependencies:[...plan.dependencies],contingencies:[...plan.contingencies],contentCapture:[...plan.contentCapture],closeConditions:[...plan.closeConditions],departmentWork,notes:plan.notes};
}

export function activityDraftFromDefinition(definition:ActivityStandardDefinition):EventPlan{
 return{id:'plan-new',eventId:'',status:'DRAFT',intention:definition.intention,guestPromise:definition.guestPromise,...planBriefFields(definition),successMeasures:definition.successMeasures,dependencies:definition.dependencies,contingencies:definition.contingencies,contentCapture:definition.contentCapture,closeConditions:definition.closeConditions,departmentWork:definition.departmentWork,notes:definition.notes,performance:{capacity:definition.capacity,ticketPrice:definition.ticketPrice}};
}
