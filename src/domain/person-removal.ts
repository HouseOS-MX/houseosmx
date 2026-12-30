import type {ToolsState} from "@/domain/tools";

export type PersonRemovalMode="DELETE"|"DEACTIVATE";

export function personHasOperationalHistory(state:Pick<ToolsState,"people"|"scheduleAssignments"|"trainingProgress"|"maintenanceTickets"|"calendarEvents"|"marketingItems"|"exportHistory">,personId:string){
 const person=state.people.find(row=>row.id===personId);if(!person)return false;
 const name=person.name.trim();
 return state.scheduleAssignments.some(row=>row.personId===personId||(!row.personId&&row.person===name))
  ||state.trainingProgress.some(row=>row.personId===personId||row.verifiedBy===name)
  ||state.maintenanceTickets.some(row=>row.assignedPersonId===personId||row.assignedPersonName===name||row.owner===name||row.workSteps?.steps.some(step=>step.personId===personId)||row.workSteps?.history.some(receipt=>receipt.before?.personId===personId||receipt.after.personId===personId||receipt.actorPersonId===personId))
  ||state.calendarEvents.some(row=>row.eventLeadPersonId===personId||row.owner?.trim().toLowerCase()===name.toLowerCase())
  ||state.marketingItems.some(row=>row.owner===name)
  ||state.exportHistory.some(row=>row.generatedBy===name);
}

export function personRemovalMode(state:Parameters<typeof personHasOperationalHistory>[0],personId:string):PersonRemovalMode{
 return state.people.find(person=>person.id===personId)?.authUserId||personHasOperationalHistory(state,personId)?"DEACTIVATE":"DELETE";
}
