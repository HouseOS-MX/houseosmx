import {isDeepStrictEqual} from "node:util";
import {mergeRequirement} from "@/domain/requirement";
import type {ToolsState} from "@/domain/tools";
import {getRequirementByKey,upsertRequirement} from "@/server/binding-store";
import {maintenanceCandidates} from "@/server/requirement-engine";
import {operationContext,type RequirementWrite} from "@/server/operation-context";

/** Retained reports must observe the same commit as the ticket and its inspection. */
export async function maintenanceCommandRequirements(before:Partial<ToolsState>,next:Partial<ToolsState>){
 const writes:RequirementWrite[]=[];
 for(const ticket of next.maintenanceTickets||[]){
  if(isDeepStrictEqual(ticket,before.maintenanceTickets?.find(row=>row.id===ticket.id)))continue;
  for(const candidate of maintenanceCandidates(ticket,next)){
   const expected=await getRequirementByKey(candidate.key);
   if(expected?.status==="CANCELLED"||expected?.status==="SUPERSEDED")continue;
   const state={...mergeRequirement(expected||undefined,candidate),status:candidate.status,assignedPersonId:candidate.assignedPersonId,verification:candidate.verification,satisfiedAt:candidate.satisfiedAt};
   if(state.policy.source!=="PUBLISHED_STANDARD"){state.requiredOutcome=candidate.requiredOutcome;state.deadline=candidate.deadline;}
   writes.push({key:candidate.key,expected,state});
   // Nested commands join the outer operation's compare-and-save write set.
   if(operationContext.getStore())await upsertRequirement(state);
  }
 }
 return writes;
}
