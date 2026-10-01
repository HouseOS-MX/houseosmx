import {planCurrentRequirementDemand,requirementSourceEstablished,type RequirementCurrentContext} from '@/domain/requirement-current-demand';
import {cloudbedsRequirementSourceRef,type CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {stayoverConditionSources,stayoverContext} from '@/domain/stayover-condition';
import {isExecutablePublishedStandard,standardMatchesContext} from '@/domain/standard-execution';
import type {Requirement} from '@/domain/requirement';
import type {RequirementLifecycleControl} from '@/domain/requirement-lifecycle';
import type {RuntimeState} from '@/domain/types';
import type {ToolsState} from '@/domain/tools';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {CanonicalResult} from '@/server/canonical-data';
import {getCanonicalCloudbedsToday} from '@/server/cloudbeds-sync';
import {getCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {getSharedDocument} from '@/server/house-store';
import {listAllRequirements,getRequirementById} from '@/server/binding-store';
import {listRequirementLifecycleControls} from '@/server/requirement-lifecycle-store';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {currentOperationalCloudbedsSourceRefs} from '@/server/cloudbeds-requirement-lifecycle';

const PROPERTY_ID='8335835769864192';
export function requirementCurrentContextFromSources(input:{runtime:Partial<RuntimeState>;tools:Partial<ToolsState>;queue:CloudbedsWorkQueue|null;today:CanonicalResult<CloudbedsTodaySnapshot>|null;controls?:Record<string,RequirementLifecycleControl>;at?:string}):RequirementCurrentContext{
 const {runtime,tools,queue,today}=input,date=runtime.operatingDate||null;
 const coherent=Boolean(queue&&today&&queue.date===today.data.date&&queue.asOf===today.data.asOf&&today.data.property?.id===PROPERTY_ID);
 const standards=(tools.standards||[]).filter(row=>isExecutablePublishedStandard(row)&&row.execution?.trigger==='CLOUDBEDS_STAYOVER');
 const stayoverRefs=new Set(today?stayoverConditionSources(today.data.inHouse||[],today.data.housekeeping||[],today.data.date)
  .filter(source=>standards.some(standard=>standardMatchesContext(standard,stayoverContext(source)))).map(source=>source.sourceRef):[]);
 return{operatingDate:date,guestCases:runtime.guestCases||[],tasks:runtime.tasks||[],rooms:runtime.rooms||{},controls:input.controls,at:input.at,
  source:queue&&today?{propertyId:today.data.property?.id||'',operatingDate:date||'',serviceDate:today.data.date,refreshedAt:today.sync.syncedAt,
   freshness:queue.sourceFreshness==='LIVE'&&today.sync.freshness==='LIVE'?'LIVE':'UNAVAILABLE',authoritative:coherent,
   complete:coherent&&queue.housekeepingAvailable===true&&today.data.counts?.housekeepingAvailable===true,
   currentSourceRefs:new Set([...queue.turnover,...queue.arrivalReadiness].map(cloudbedsRequirementSourceRef)),currentStayoverRefs:stayoverRefs,
   requiredCanonicalSourceRefs:currentOperationalCloudbedsSourceRefs(queue),
   physicalUnits:Object.fromEntries((today.data.housekeeping||[]).map(unit=>{const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);return[unit.roomID,{houseRoomId:mapping.houseRoomId,mappingConfidence:mapping.confidence}];})),
   turnoverSuccessorRefs:new Set(queue.turnover.filter(item=>item.kind==='TURNOVER'&&item.workReleased!==false&&item.roomOccupied!==true&&['DEPARTURE','ROOM_MOVE'].includes(item.readinessReason||'')).map(cloudbedsRequirementSourceRef))}:null};
}

/** Normal current reads load non-terminal Requirements only. Source failure is
 * explicit uncertainty, never an empty current queue or permission to retire. */
export async function getCurrentRequirementPopulation(input:{requirements?:Requirement[]|Promise<Requirement[]>;runtime?:Partial<RuntimeState>;tools?:Partial<ToolsState>;queue?:CloudbedsWorkQueue|null;controls?:Record<string,RequirementLifecycleControl>}={}){
 const [requirements,house,tools,controls,sources]=await Promise.all([
  input.requirements??listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true}),
  input.runtime?Promise.resolve({state:input.runtime}):getSharedDocument('house'),
  input.tools?Promise.resolve({state:input.tools}):getSharedDocument('tools'),
  input.controls??listRequirementLifecycleControls(),
  Promise.allSettled([input.queue===undefined?getCloudbedsOperationsQueue():Promise.resolve(input.queue),getCanonicalCloudbedsToday()]),
 ]);
 const queue=sources[0].status==='fulfilled'?sources[0].value:null,today=sources[1].status==='fulfilled'?sources[1].value:null;
 const context=requirementCurrentContextFromSources({runtime:(house?.state||{}) as Partial<RuntimeState>,tools:(tools?.state||{}) as Partial<ToolsState>,queue,today,controls});
 // Bounded linked-object reads allow a terminal consequence to be distinguished
 // from a missing one without scanning history in a normal current-work read.
 const present=new Set(requirements.map(row=>row.id));
 const missing=[...new Set(requirements.flatMap(row=>row.relatedRequirementIds||[]))].filter(id=>!present.has(id)).slice(0,100);
 const linked:Requirement[]=[];
 for(let i=0;i<missing.length;i+=8){const results=await Promise.allSettled(missing.slice(i,i+8).map(getRequirementById));for(const result of results)if(result.status==='fulfilled'&&result.value?.propertyId===PROPERTY_ID)linked.push(result.value);}
 context.linkedRequirements=linked;
 return{...planCurrentRequirementDemand(requirements,context),sourceEstablished:requirementSourceEstablished(context,PROPERTY_ID),context,queue,controls};
}
