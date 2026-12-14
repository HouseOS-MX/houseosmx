import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord} from "@/domain/cloudbeds-work";
import {planHousekeepingGovernanceMigration,type HousekeepingGovernanceMigrationEvidence} from "@/domain/housekeeping-governance-migration";
import type {ToolsState} from "@/domain/tools";
import {activeRequirement,type Requirement} from "@/domain/requirement";
import {stayoverConditionSources} from "@/domain/stayover-condition";
import {appendOperationalEvents,listAllRequirements,supersedeRequirements,terminalizeRequirements,upsertRequirement} from "@/server/binding-store";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getSharedDocument} from "@/server/house-store";
import {cloudbedsCandidates,stayoverRequirementCandidates} from "@/server/requirement-engine";
import {effectiveCloudbedsWorkState} from "@/domain/cloudbeds-readiness";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export type HousekeepingGovernanceMigrationMode="DRY_RUN"|"APPLY";
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const operatingDate=(value:unknown)=>{const date=record(value).operatingDate;return typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)?date:null};

export function housekeepingGovernanceSourceIssues(input:{turnoverRows:Requirement[];stayoverRows:Requirement[];requirements:Requirement[]}){
 const activeLegacyBySource=new Set(input.requirements.filter(row=>activeRequirement(row)&&row.policy.source==="LEGACY_UNBOUND").map(row=>row.sourceRef));
 return[
  ...input.turnoverRows.filter(row=>row.policy.source==="LEGACY_UNBOUND"&&activeLegacyBySource.has(row.sourceRef)).map(row=>`${row.sourceRef} has no exact executable turnover successor.`),
  ...input.stayoverRows.filter(row=>row.policy.source!=="PUBLISHED_STANDARD").map(row=>`${row.sourceRef} cannot map to an exact physical unit.`),
 ];
}

async function currentPlan(){
 const [queue,today,house,tools,requirements]=await Promise.all([getCloudbedsOperationsQueue(true),getCanonicalCloudbedsToday(false),getSharedDocument("house"),getSharedDocument("tools"),listAllRequirements({propertyId:PROPERTY_ID})]);
 const houseDate=operatingDate(house?.state);if(!houseDate)throw new Error("House operating date is unavailable; governance migration was not changed.");
 const work=await getSharedDocument(cloudbedsWorkScope(queue.date)),states=normalizeCloudbedsWorkRecord(work?.state),toolsState=record(tools?.state) as Partial<ToolsState>;
 const turnoverRows=queue.turnover.flatMap(item=>cloudbedsCandidates(item,effectiveCloudbedsWorkState(item,states[item.id]||{status:"OPEN",evidence:[]}),toolsState,false)),turnoverCandidates=turnoverRows.filter(row=>row.policy.standardId==="std-cloudbeds-turnover");
 const stayoverRows=stayoverConditionSources(today.data.inHouse,today.data.housekeeping,today.data.date,today.data.property?.id).flatMap(source=>stayoverRequirementCandidates(source,toolsState)),stayoverCandidates=stayoverRows.filter(row=>row.policy.standardId==="std-stayover-clean"&&row.policy.standardVersion===2);
 const sourceIssues=housekeepingGovernanceSourceIssues({turnoverRows,stayoverRows,requirements});
 const evidence:HousekeepingGovernanceMigrationEvidence={source:"CLOUDBEDS_PMS",serviceDate:queue.date,operatingDate:houseDate,freshness:queue.sourceFreshness==="LIVE"?"LIVE":queue.sourceFreshness==="STALE"?"STALE":"UNAVAILABLE",authoritative:queue.sourceFreshness==="LIVE",complete:queue.housekeepingAvailable===true&&today.data.counts.housekeepingAvailable===true,refreshedAt:queue.asOf};
 return planHousekeepingGovernanceMigration({requirements,turnoverCandidates,stayoverCandidates,evidence,sourceIssues});
}

export async function migrateHousekeepingGovernance(mode:HousekeepingGovernanceMigrationMode,actor="SYSTEM · Housekeeping governance migration"){
 const plan=await currentPlan();if(mode==="DRY_RUN"||!plan.safe)return{mode,plan,applied:{created:0,superseded:0,terminalized:0}};
 const at=new Date().toISOString();
 const created=[];for(const candidate of plan.create)created.push(await upsertRequirement(candidate));
 const successorBySource=new Map(created.map(row=>[row.sourceRef,row]));
 for(const legacy of plan.supersede){const successor=successorBySource.get(legacy.sourceRef);if(!successor)continue;await upsertRequirement({...legacy,relatedRequirementIds:[...new Set([...(legacy.relatedRequirementIds||[]),successor.id])],updatedAt:at});await upsertRequirement({...successor,relatedRequirementIds:[...new Set([...(successor.relatedRequirementIds||[]),legacy.id])],updatedAt:at});}
 const superseded=await supersedeRequirements(plan.supersede,{terminalizedAt:at});
 const terminalized=await terminalizeRequirements(plan.terminalize,{closedAt:at,verifiedBy:actor,reason:"Executable daily stayover Standard v2 published and governance migration applied."});
 await appendOperationalEvents([...superseded,...terminalized].map(row=>({occurredAt:at,propertyId:row.propertyId,eventType:"REQUIREMENT_STATUS_CHANGED",source:row.source,sourceRef:row.sourceRef,entityType:row.subjectType,entityId:row.subjectId,requirementId:row.id,actor,correlationId:row.key,payload:{status:row.status,reason:"Housekeeping governance Standard migration",hardDeleted:false}})));
 return{mode,plan,applied:{created:created.length,superseded:superseded.length,terminalized:terminalized.length}};
}
