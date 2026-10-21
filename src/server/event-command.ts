import type {ToolsState} from "@/domain/tools";
import {getSharedDocument} from "@/server/house-store";
import {getRequirementQueue} from "@/server/requirement-engine";
import {listOperationalEvents} from "@/server/binding-store";
import {approvedEventActions} from "@/domain/event-action-readiness";
import {getEventNightBarRevenue} from '@/server/event-night-bar-revenue';

const toolsState=(value:unknown):Partial<ToolsState>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};

export async function getEventCommand(eventId:string){
  const doc=await getSharedDocument("tools");
  const tools=toolsState(doc?.state);
  const event=(tools.calendarEvents||[]).find(row=>row.id===eventId);
  if(!event)return null;
  const plan=(tools.eventPlans||[]).find(row=>row.eventId===eventId)||null;
  const nightBarRevenuePromise=getEventNightBarRevenue(event);
  // A failed requirements source must not hide the independently persisted event plan.
  // Null preserves unavailable truth; it must not become a successful empty queue.
  const allRequirements=await getRequirementQueue().catch(()=>null);
  const requirements=allRequirements?.filter(row=>row.eventId===eventId||(row.subjectType==="EVENT"&&row.subjectId===eventId))??null;
  const history=await listOperationalEvents({entityType:"EVENT",entityId:eventId,limit:250});
  const marketing=(tools.marketingItems||[]).filter(row=>row.eventId===eventId);
  const approvedActions=plan?approvedEventActions({standards:tools.standards||[]},plan):[];
  return{
    revision:doc!.revision,
    event,
    plan,
    nightBarRevenue:await nightBarRevenuePromise,
    people:tools.people||[],
    approvedActions,
    requirements,
    requirementsState:requirements===null?"UNAVAILABLE" as const:"AVAILABLE" as const,
    marketing,
    history,
    planPublished:plan?.status==="PUBLISHED",
    requirementCounts:requirements===null?null:{open:requirements.length,critical:requirements.filter(row=>row.priority==="CRITICAL").length,high:requirements.filter(row=>row.priority==="HIGH").length,waitingVerification:requirements.filter(row=>row.status==="WAITING_VERIFICATION").length},
  };
}
