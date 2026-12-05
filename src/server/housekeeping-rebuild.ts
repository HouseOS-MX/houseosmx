import {routineArrivalOrDeparture,retiredDeskRecord} from '@/domain/automatic-desk-alerts';
import {openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {HOUSEKEEPING_REBUILD_DUPLICATE,HOUSEKEEPING_REBUILD_RESOLVED,planHousekeepingRebuild,type HousekeepingRebuildEvidence} from "@/domain/housekeeping-rebuild";
import {cloudbedsRequirementSourceRef,cloudbedsWorkScope,normalizeCloudbedsWorkRecord} from "@/domain/cloudbeds-work";
import type {RuntimeState} from "@/domain/types";
import type {ToolsState} from "@/domain/tools";
import {appendOperationalEvents,listAllRequirements,supersedeRequirements,terminalizeRequirements} from "@/server/binding-store";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getSharedDocument} from "@/server/house-store";
import {syncCloudbedsHousekeepingCandidates} from "@/server/requirement-engine";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export type HousekeepingRebuildMode="DRY_RUN"|"APPLY";
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const operatingDate=(value:unknown)=>{const date=record(value).operatingDate;return typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)?date:null};

async function currentPlan(){
 const queue=await getCloudbedsOperationsQueue(true),today=await getCanonicalCloudbedsToday(false);
 const [house,tools,work,requirements]=await Promise.all([getSharedDocument("house"),getSharedDocument("tools"),getSharedDocument(cloudbedsWorkScope(queue.date)),listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true})]);
 const houseDate=operatingDate(house?.state);if(!houseDate)throw new Error("House operating date is unavailable; housekeeping was not changed.");
 const runtime=record(house?.state) as Partial<RuntimeState>,toolsState=record(tools?.state) as Partial<ToolsState>;
 const blocked=new Set(today.data.housekeeping.filter(row=>row.roomBlocked).map(row=>row.roomID));for(const id of openBedBlockUnitIds(runtime.guestCases||[]))blocked.add(id);
 const unitIds=new Set(today.data.housekeeping.map(row=>row.roomID));for(const item of queue.turnover)if(item.roomID)unitIds.add(item.roomID);
 const evidence:HousekeepingRebuildEvidence={source:"CLOUDBEDS_PMS",freshness:queue.sourceFreshness==="LIVE"?"LIVE":queue.sourceFreshness==="STALE"?"STALE":"UNAVAILABLE",authoritative:queue.sourceFreshness==="LIVE",complete:queue.housekeepingAvailable===true&&today.data.counts.housekeepingAvailable===true,serviceDate:queue.date,operatingDate:houseDate,refreshedAt:queue.asOf};
 const workState=normalizeCloudbedsWorkRecord(work?.state),plan=planHousekeepingRebuild({requirements:requirements.filter(row=>!retiredDeskRecord(row)),turnover:queue.turnover.filter(item=>!routineArrivalOrDeparture(cloudbedsRequirementSourceRef(item))),workState,evidence,unitsEvaluated:unitIds.size,blockedUnitIds:blocked});
 return{toolsState,workState,plan};
}

export async function rebuildCurrentHousekeepingState(mode:HousekeepingRebuildMode,actor="SYSTEM · Housekeeping current-state rebuild"){
 const current=await currentPlan(),plan=current.plan;if(mode==="DRY_RUN"||!plan.safe)return{mode,applied:{retired:0,created:0,superseded:0},plan};
 const at=new Date().toISOString(),retired=await terminalizeRequirements(plan.retire,{closedAt:at,verifiedBy:actor,reason:`${HOUSEKEEPING_REBUILD_RESOLVED} · absent or resolved after complete authoritative Cloudbeds refresh ${plan.evidence.refreshedAt}`});
 const superseded=await supersedeRequirements(plan.duplicates,{terminalizedAt:at});
 const created=await syncCloudbedsHousekeepingCandidates({items:plan.create,workState:current.workState,tools:current.toolsState,operatingDate:plan.evidence.operatingDate});
 await appendOperationalEvents([
  ...retired.map(row=>({occurredAt:at,propertyId:row.propertyId,eventType:"REQUIREMENT_STATUS_CHANGED",source:"CLOUDBEDS",sourceRef:row.sourceRef,entityType:row.subjectType,entityId:row.subjectId,requirementId:row.id,personId:row.assignedPersonId,actor,correlationId:row.key,payload:{previousStatus:plan.retire.find(candidate=>candidate.id===row.id)?.status||null,status:"VERIFIED",reason:HOUSEKEEPING_REBUILD_RESOLVED,sourceRefreshTimestamp:plan.evidence.refreshedAt,serviceDate:plan.evidence.serviceDate,hardDeleted:false}})),
  ...superseded.map(row=>({occurredAt:at,propertyId:row.propertyId,eventType:"REQUIREMENT_STATUS_CHANGED",source:"CLOUDBEDS",sourceRef:row.sourceRef,entityType:row.subjectType,entityId:row.subjectId,requirementId:row.id,personId:row.assignedPersonId,actor,correlationId:row.key,payload:{previousStatus:plan.duplicates.find(candidate=>candidate.id===row.id)?.status||null,status:"SUPERSEDED",reason:HOUSEKEEPING_REBUILD_DUPLICATE,sourceRefreshTimestamp:plan.evidence.refreshedAt,serviceDate:plan.evidence.serviceDate,hardDeleted:false}})),
 ]);
 return{mode,applied:{retired:retired.length,created:created.length,superseded:superseded.length},plan,retiredRequirementIds:retired.map(row=>row.id),createdRequirementIds:created.map(row=>row.id),supersededRequirementIds:superseded.map(row=>row.id)};
}
