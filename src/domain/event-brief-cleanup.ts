import type {CalendarEvent,EventBriefArchiveReason,EventPlan,ToolsState} from "@/domain/tools";

export const EVENT_BRIEF_ARCHIVE_REASONS:ReadonlyArray<{value:EventBriefArchiveReason;label:string}>=[
  {value:"DUPLICATE_CREATED_BY_MISTAKE",label:"Duplicate created by mistake"},
  {value:"CANCELLED",label:"Cancelled"},
  {value:"SUPERSEDED",label:"Superseded"},
  {value:"OTHER",label:"Other"},
];

export type EventBriefReferenceFacts={requirementCount?:number;operationalHistoryCount?:number};
export type EventBriefDeleteAssessment={allowed:boolean;reasons:string[];event:CalendarEvent|null;plan:EventPlan|null};

const text=(value:unknown)=>typeof value==="string"&&value.trim().length>0;
const hasDebrief=(plan:EventPlan|null)=>Boolean(plan?.debrief&&[
  plan.debrief.worked,plan.debrief.improve,plan.debrief.surprised,plan.debrief.nextChange,
  plan.debrief.improvementOwner,plan.debrief.improvementOwnerId,plan.debrief.standardRevision,plan.debrief.notes,
].some(text)||plan?.debrief?.standardRevisionNeeded);
const hasResults=(plan:EventPlan|null)=>Boolean(
  plan?.successMeasures?.some(row=>row.actual!==undefined||text(row.explanation))||
  plan?.performance&&[
    plan.performance.spotsSold,plan.performance.participants,plan.performance.eventRevenue,
    plan.performance.guestsInHouse,plan.performance.commissionAmount,plan.performance.recordedAt,
    plan.performance.notes,
  ].some(value=>value!==undefined&&value!==null&&value!=="")
);
const hasExecution=(plan:EventPlan|null)=>Boolean(plan?.departmentWork?.some(row=>
  row.status!=="OPEN"||text(row.evidence)
));

/** One canonical, deterministic answer shared by UI hints, tests and the server command. */
export function eventBriefDeleteAssessment(state:Pick<ToolsState,"calendarEvents"|"eventPlans"|"scheduleAssignments"|"marketingItems"|"activityRecurrenceSeries">&Partial<Pick<ToolsState,"standards">>,eventId:string,facts:EventBriefReferenceFacts={}):EventBriefDeleteAssessment{
  const event=state.calendarEvents.find(row=>row.id===eventId)||null;
  const plan=state.eventPlans.find(row=>row.eventId===eventId)||null;
  const reasons:string[]=[];
  if(!event)return{allowed:false,reasons:["Brief not found."],event:null,plan};
  if(event.status!=="DRAFT"||plan&&plan.status!=="DRAFT")reasons.push("Only a Draft that has never been published can be permanently deleted.");
  if(event.briefArchive)reasons.push("This brief is already archived and must remain in history.");
  if(event.recurrenceSeriesId||event.activityStandardId||plan?.activityStandardId)reasons.push("An Activity Standard or recurrence reference exists.");
  if((state.standards||[]).some(row=>row.activityDefinition?.sourceEvent?.eventId===eventId))reasons.push("An Activity Standard carries forward this source Event brief; preserve its history.");
  if((state.activityRecurrenceSeries||[]).some(row=>row.id===event.recurrenceSeriesId))reasons.push("A recurring Activity series references this brief.");
  if(state.scheduleAssignments.some(row=>row.activityId===eventId))reasons.push("A Schedule assignment references this brief.");
  if(state.marketingItems.some(row=>row.eventId===eventId))reasons.push("Downstream event work references this brief.");
  if(hasExecution(plan))reasons.push("Event Command execution history exists.");
  if(hasResults(plan))reasons.push("Results are recorded for this brief.");
  if(hasDebrief(plan))reasons.push("A Debrief is recorded for this brief.");
  if((facts.requirementCount||0)>0)reasons.push("An operational Requirement references this brief.");
  if((facts.operationalHistoryCount||0)>0)reasons.push("Canonical operational history references this brief.");
  return{allowed:reasons.length===0,reasons:[...new Set(reasons)],event,plan};
}

export function deleteUnusedEventBrief(state:ToolsState,eventId:string,facts:EventBriefReferenceFacts={}):ToolsState{
  const assessment=eventBriefDeleteAssessment(state,eventId,facts);
  if(!assessment.allowed)throw new Error(`${assessment.reasons.join(" ")} Archive the brief instead.`);
  return{...state,calendarEvents:state.calendarEvents.filter(row=>row.id!==eventId),eventPlans:state.eventPlans.filter(row=>row.eventId!==eventId)};
}

export function archiveEventBrief(state:ToolsState,eventId:string,input:{reason:EventBriefArchiveReason;otherReason?:string;archivedAt:string;archivedBy:string;archivedByName:string}):ToolsState{
  const event=state.calendarEvents.find(row=>row.id===eventId);
  if(!event)throw new Error("Brief not found.");
  if(!EVENT_BRIEF_ARCHIVE_REASONS.some(row=>row.value===input.reason))throw new Error("Select a valid archive reason.");
  const otherReason=input.otherReason?.trim();
  if(input.reason==="OTHER"&&!otherReason)throw new Error("Enter an archive reason when Other is selected.");
  if(event.briefArchive)throw new Error("This brief is already archived.");
  const archive={archivedAt:input.archivedAt,archivedBy:input.archivedBy,archivedByName:input.archivedByName,reason:input.reason,...(otherReason?{otherReason}: {})};
  return{...state,
    calendarEvents:state.calendarEvents.map(row=>row.id===eventId?{...row,status:"ARCHIVED",briefArchive:archive}:row),
    eventPlans:state.eventPlans.map(row=>row.eventId===eventId?{...row,status:"ARCHIVED"}:row),
  };
}
