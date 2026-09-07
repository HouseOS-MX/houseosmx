import {randomUUID} from "node:crypto";
import {getSharedDocument,saveSharedDocuments,type SharedDocument,type StoredUser} from "@/server/house-store";
import {changedTopLevelKeys,type SystemAuditEntry} from "@/server/audit-ledger";
import type {ToolsState} from "@/domain/tools";
import {maintenanceCommandRequirements} from "@/server/maintenance-command-requirements";

/** The Tools mutation, audit receipt and permanent operating event commit together. */
export async function commitToolsCommand(before:SharedDocument|null,next:unknown,actor:Pick<StoredUser,"id"|"displayName">,action:string,target:string,payload:Record<string,unknown>={}){
 const audit=await getSharedDocument("audit-ledger");
 const entries=(audit?.state as {entries?:SystemAuditEntry[]}|null)?.entries||[];
 const entry:SystemAuditEntry={id:randomUUID(),occurredAt:new Date().toISOString(),actor:actor.displayName,action,scope:"tools",target,changedKeys:changedTopLevelKeys(before?.state,next),source:"HOUSE_OS",beforeRevision:before?.revision||0,afterRevision:(before?.revision||0)+1};
 const prior=(before?.state||{}) as Partial<ToolsState>,updated=next as Partial<ToolsState>;
 const requirements=await maintenanceCommandRequirements(prior,updated);
 const eventIds=new Set<string>();
 for(const row of updated.calendarEvents||[])if(JSON.stringify(row)!==JSON.stringify(prior.calendarEvents?.find(old=>old.id===row.id)))eventIds.add(row.id);
 for(const row of updated.eventPlans||[])if(JSON.stringify(row)!==JSON.stringify(prior.eventPlans?.find(old=>old.id===row.id)))eventIds.add(row.eventId);
 const eventHistory=[...eventIds].map(eventId=>({propertyId:process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192",eventType:action==="UPDATE_SHARED_STATE"?"EVENT_PLAN_SAVED":action,source:"HOUSE_OS",entityType:"EVENT",entityId:eventId,actor:actor.displayName,payload:{actorId:actor.id,...payload,planStatus:updated.eventPlans?.find(row=>row.eventId===eventId)?.status||null,calendarStatus:updated.calendarEvents?.find(row=>row.id===eventId)?.status||null}}));
 const result=await saveSharedDocuments([
  {scope:"tools",state:next,expectedRevision:before?.revision||0},
  {scope:"audit-ledger",state:{entries:[entry,...entries].slice(0,2000)},expectedRevision:audit?.revision||0},
 ],actor.displayName,[{propertyId:process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192",eventType:action,source:"HOUSE_OS",entityType:"TOOLS",entityId:target,actor:actor.displayName,payload:{...payload,actorId:actor.id,changedKeys:entry.changedKeys,beforeRevision:entry.beforeRevision,afterRevision:entry.afterRevision}},...eventHistory,...requirements.map(write=>({propertyId:write.state!.propertyId,eventType:"MAINTENANCE_REQUIREMENT_UPDATED",source:"HOUSE_OS",entityType:"MAINTENANCE",entityId:write.state!.maintenanceId!,requirementId:write.state!.id,actor:actor.displayName,payload:{actorId:actor.id,status:write.state!.status,previousStatus:write.expected?.status||null,verification:write.state!.verification||null}}))],requirements);
 if(!result.ok)return{ok:false as const,current:await getSharedDocument("tools")};
 return{ok:true as const,document:result.documents.find(document=>document.scope==="tools")!};
}
