import {activeRequirement,type Requirement} from "@/domain/requirement";
import {cloudbedsRequirementSourceRef,type CloudbedsWorkItem,type CloudbedsWorkState} from "@/domain/cloudbeds-work";

export const HOUSEKEEPING_REBUILD_RESOLVED="HOUSEKEEPING_REBUILD_SOURCE_RESOLVED" as const;
export const HOUSEKEEPING_REBUILD_DUPLICATE="HOUSEKEEPING_REBUILD_DUPLICATE_SUPERSEDED" as const;

export type HousekeepingRebuildEvidence={source:"CLOUDBEDS_PMS";freshness:"LIVE"|"STALE"|"UNAVAILABLE";authoritative:boolean;complete:boolean;serviceDate:string;operatingDate:string;refreshedAt:string};
export type HousekeepingRebuildAmbiguity={sourceRef:string;roomID:string|null;reason:string;requirementIds:string[]};

const turnoverRequirement=(row:Requirement)=>row.source==="CLOUDBEDS"&&row.ownerFunction==="Cleaning"&&row.sourceRef.startsWith("turnover-")&&activeRequirement(row);
const explicitWork=(state:CloudbedsWorkState|undefined,item:CloudbedsWorkItem)=>Boolean(state?.updatedAt&&(!item.assignmentChangedAt||Date.parse(state.updatedAt)>=Date.parse(item.assignmentChangedAt)));

export function housekeepingTurnoverDisposition(item:CloudbedsWorkItem,state?:CloudbedsWorkState){
 if(item.kind!=="TURNOVER"||item.ownerFunction!=="Cleaning")return{kind:"EXCLUDED" as const,reason:"Not a canonical Cleaning turnover."};
 if(item.workReleased===false)return{kind:"RESOLVED" as const,reason:"The stay is continuing or the physical unit has not been released to Cleaning."};
 if(item.roomOccupied===true)return{kind:"AMBIGUOUS" as const,reason:"INCOMPLETE · checkout evidence conflicts with physical occupancy; preserve history and require human reconciliation."};
 if(state?.status==="VERIFIED")return{kind:"RESOLVED" as const,reason:"House OS has independently verified the current turnover READY."};
 if(item.readinessReason==="ROOM_MOVE"&&!explicitWork(state,item)&&item.housekeepingCondition?.toLowerCase()!=="dirty")return{kind:"AMBIGUOUS" as const,reason:"INCOMPLETE · a room move proves assignment chronology but does not prove the vacated unit DIRTY or READY."};
 return{kind:"CURRENT" as const,reason:item.readinessReason==="ROOM_MOVE"?"Current dirty or explicitly started room-move turnover.":"Confirmed checkout released the physical unit to Cleaning."};
}

export function planHousekeepingRebuild(input:{requirements:Requirement[];turnover:CloudbedsWorkItem[];workState:Record<string,CloudbedsWorkState>;evidence:HousekeepingRebuildEvidence;unitsEvaluated:number;blockedUnitIds:ReadonlySet<string>}){
 const safe=input.evidence.freshness==="LIVE"&&input.evidence.authoritative&&input.evidence.complete&&input.evidence.serviceDate===input.evidence.operatingDate;
 const reason=!input.evidence.authoritative?"Cloudbeds refresh was not authoritative.":!input.evidence.complete?"Cloudbeds housekeeping population was incomplete.":input.evidence.freshness!=="LIVE"?"Cloudbeds refresh was stale or unavailable.":input.evidence.serviceDate!==input.evidence.operatingDate?"Cloudbeds service date does not match the House operating date.":"Successful complete authoritative Cloudbeds housekeeping refresh.";
 const active=input.requirements.filter(turnoverRequirement),groups=new Map<string,Requirement[]>();
 for(const row of active){const rows=groups.get(row.sourceRef)??[];rows.push(row);groups.set(row.sourceRef,rows)}
 const currentItems:CloudbedsWorkItem[]=[],resolvedItems:CloudbedsWorkItem[]=[],ambiguous:HousekeepingRebuildAmbiguity[]=[];
 for(const item of input.turnover){const sourceRef=cloudbedsRequirementSourceRef(item),disposition=housekeepingTurnoverDisposition(item,input.workState[item.id]);if(disposition.kind==="CURRENT")currentItems.push(item);else if(disposition.kind==="RESOLVED")resolvedItems.push(item);else if(disposition.kind==="AMBIGUOUS")ambiguous.push({sourceRef,roomID:item.roomID,reason:disposition.reason,requirementIds:(groups.get(sourceRef)??[]).map(row=>row.id)});}
 const currentRefs=new Set(currentItems.map(cloudbedsRequirementSourceRef)),ambiguousRefs=new Set(ambiguous.map(row=>row.sourceRef));
 const duplicates:Requirement[]=[],duplicateIds=new Set<string>();
 for(const [sourceRef,rows] of groups){
  const byKey=new Map<string,Requirement[]>();for(const row of rows){const same=byKey.get(row.key)??[];same.push(row);byKey.set(row.key,same)}
  for(const same of byKey.values()){if(same.length<2)continue;const ordered=[...same].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));for(const row of ordered.slice(1)){duplicates.push(row);duplicateIds.add(row.id)}}
  const canonicalKeys=[...byKey.keys()];if(canonicalKeys.length<2)continue;ambiguousRefs.add(sourceRef);for(const row of rows)duplicateIds.add(row.id);ambiguous.push({sourceRef,roomID:rows[0].roomId||null,reason:"INCOMPLETE · multiple distinct active canonical Requirement keys represent the same turnover source; no automatic winner is safe.",requirementIds:rows.map(row=>row.id)});
 }
 const keep=active.filter(row=>currentRefs.has(row.sourceRef)&&!duplicateIds.has(row.id));
 const retire=safe?active.filter(row=>!currentRefs.has(row.sourceRef)&&!ambiguousRefs.has(row.sourceRef)&&!duplicateIds.has(row.id)):[];
 const create=safe?currentItems.filter(item=>!groups.has(cloudbedsRequirementSourceRef(item))&&!ambiguousRefs.has(cloudbedsRequirementSourceRef(item))):[];
 return{safe,reason,evidence:input.evidence,unitsEvaluated:input.unitsEvaluated,currentHousekeepingObligations:active.length,keep,retire,create,duplicates,ambiguous,resolvedItems,blockedUnitsPreserved:input.blockedUnitIds.size,excludedRequirements:input.requirements.filter(row=>!turnoverRequirement(row))};
}
