import {retiredDeskRecord,routineArrivalOrDeparture} from "@/domain/automatic-desk-alerts";
import {roomMoveBlockContext} from '@/domain/room-move-handoff';
import {readCurrentHouseFields,currentDemandHouseFields,currentDemandToolsFields,readToolsFields,type CurrentDemandDocuments} from './operational-read-projections';
import {priorRoutineWindow,baselineTurnoverExecution,planCurrentRequirementDemand,requirementSourceEstablished,type RequirementCurrentContext,type RequirementServiceWindowEvidence} from '@/domain/requirement-current-demand';
import {cloudbedsRequirementSourceRef,cloudbedsWorkScope,normalizeCloudbedsWorkRecord,type CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {effectiveCloudbedsWorkState} from '@/domain/cloudbeds-readiness';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {activeBlockingTurnoverDefects} from '@/domain/housekeeping-defects';
import {stayoverConditionSources,stayoverContext} from '@/domain/stayover-condition';
import {isExecutablePublishedStandard,standardMatchesContext} from '@/domain/standard-execution';
import type {Requirement} from '@/domain/requirement';
import type {RequirementLifecycleControl} from '@/domain/requirement-lifecycle';
import type {RuntimeState} from '@/domain/types';
import type {ToolsState} from '@/domain/tools';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import {readCanonicalData,type CanonicalResult} from '@/server/canonical-data';
import {getCanonicalCloudbedsToday} from '@/server/cloudbeds-sync';
import {getCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {getSharedDocument,type SharedDocument} from '@/server/house-store';
import {listAllRequirements,getRequirementById,type DashboardCandidates} from '@/server/binding-store';
import {listRequirementLifecycleControls} from '@/server/requirement-lifecycle-store';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {currentOperationalCloudbedsSourceRefs} from '@/server/cloudbeds-requirement-lifecycle';
import {measureActionPhase} from '@/server/action-timing';
import {commissioningBaselineRetiredIds} from './commissioning-baseline';
import {noShowSourceFromToday} from '@/domain/no-show-current';

const PROPERTY_ID='8335835769864192';
function retainedServiceWindow(today:CanonicalResult<CloudbedsTodaySnapshot>|null):RequirementServiceWindowEvidence|null{
 if(!today||today.sync.domain!=='pms-today'||today.sync.source!=='CLOUDBEDS_PMS'||today.sync.scope!==`canonical:${PROPERTY_ID}:pms-today`||today.data.ok!==true||today.data.property?.id!==PROPERTY_ID
  ||today.sync.serviceDate!==today.data.date||!Number.isFinite(Date.parse(today.data.asOf))||Date.parse(today.data.asOf)>Date.parse(today.sync.syncedAt))return null;
 return{purpose:'ENDED_ROUTINE_WINDOW_ONLY',propertyId:PROPERTY_ID,serviceDate:today.data.date,refreshedAt:today.sync.syncedAt,
  authoritative:true,complete:today.data.counts?.housekeepingAvailable===true&&Array.isArray(today.data.housekeeping)};
}
export function requirementCurrentContextFromSources(input:{runtime:Partial<RuntimeState>;tools:Partial<ToolsState>;queue:CloudbedsWorkQueue|null;today:CanonicalResult<CloudbedsTodaySnapshot>|null;controls?:Record<string,RequirementLifecycleControl>;workState?:unknown;at?:string}):RequirementCurrentContext{
 const {runtime,tools,queue,today}=input,date=runtime.operatingDate||null;
 const coherent=Boolean(queue&&today&&queue.date===today.data.date&&queue.asOf===today.data.asOf&&today.data.property?.id===PROPERTY_ID);
 const standards=(tools.standards||[]).filter(row=>isExecutablePublishedStandard(row)&&row.execution?.trigger==='CLOUDBEDS_STAYOVER');
 const stayoverRefs=new Set(today?stayoverConditionSources(today.data.inHouse||[],today.data.housekeeping||[],today.data.date,today.data.property?.id)
  .filter(source=>standards.some(standard=>standardMatchesContext(standard,stayoverContext(source)))).map(source=>source.sourceRef):[]);
 const work=input.workState===undefined?null:normalizeCloudbedsWorkRecord(input.workState),blocked=openBedBlockUnitIds(runtime.guestCases||[],queue&&work?roomMoveBlockContext(queue,work):undefined);
 const recordedWorkSourceRefs=input.workState&&typeof input.workState==='object'&&!Array.isArray(input.workState)?new Set(Object.keys(input.workState)):undefined;
 const currentTurnovers=work&&queue?Object.fromEntries(queue.turnover.filter(item=>item.kind==='TURNOVER'&&item.ownerFunction==='Cleaning'&&item.workReleased!==false&&item.roomOccupied!==true&&item.roomID&&item.houseRoomId&&item.mappingConfidence!=='UNMAPPED').map(item=>{
  const isBlocked=Boolean(item.roomBlocked||blocked.has(item.roomID!)||['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(runtime.rooms?.[item.houseRoomId!]||'')||activeBlockingTurnoverDefects(tools.maintenanceTickets||[],item.id).length),state=effectiveCloudbedsWorkState(item,work[item.id]||{status:'OPEN',evidence:[]},isBlocked);
  return[cloudbedsRequirementSourceRef(item),{unitId:item.roomID!,houseRoomId:item.houseRoomId!,workStatus:state.status,verifiedReady:state.status==='VERIFIED'&&Boolean(state.acceptance)&&!isBlocked,blocked:isBlocked}];
 })):undefined;
 return{operatingDate:date,guestCases:runtime.guestCases||[],tasks:runtime.tasks||[],rooms:runtime.rooms||{},controls:input.controls,at:input.at,recordedWorkSourceRefs,retainedServiceWindow:retainedServiceWindow(today),noShowSource:noShowSourceFromToday(today?{...today.data,sync:today.sync}:null,date,input.at),
  source:queue&&today?{propertyId:today.data.property?.id||'',operatingDate:date||'',serviceDate:today.data.date,refreshedAt:today.sync.syncedAt,
   freshness:queue.sourceFreshness==='LIVE'&&today.sync.freshness==='LIVE'?'LIVE':'UNAVAILABLE',authoritative:coherent,
   complete:coherent&&queue.housekeepingAvailable===true&&today.data.counts?.housekeepingAvailable===true,
   currentSourceRefs:new Set([...queue.turnover,...queue.arrivalReadiness].map(cloudbedsRequirementSourceRef)),currentStayoverRefs:stayoverRefs,
   requiredCanonicalSourceRefs:new Set([...currentOperationalCloudbedsSourceRefs(queue)].filter(ref=>!routineArrivalOrDeparture(ref))),
   currentTurnovers,
   physicalUnits:Object.fromEntries((today.data.housekeeping||[]).map(unit=>{const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);return[unit.roomID,{houseRoomId:mapping.houseRoomId,mappingConfidence:mapping.confidence}];})),
   turnoverSuccessorRefs:new Set(queue.turnover.filter(item=>item.kind==='TURNOVER'&&item.workReleased!==false&&item.roomOccupied!==true&&['DEPARTURE','ROOM_MOVE','PRIOR_RELEASE'].includes(item.readinessReason||'')).map(cloudbedsRequirementSourceRef))}:null};
}

/** Normal reads load active work plus only the exact current turnover references
 * needed to check retained terminal status against C2's physical work state.
 * Source failure is explicit uncertainty, never authoritative zero. No writes. */
export async function resolveDashboardCandidates(read:DashboardCandidates,context:RequirementCurrentContext){
 const full=()=>listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true,operationalOnly:read.operational,fresh:true});
 if(read.day!==context.operatingDate)return full();
 const linked=new Set(read.rows.flatMap(r=>r.relatedRequirementIds??[]));
 const protectedRows=read.routine.filter(([id,sourceRef,roomId])=>linked.has(id)||
  !priorRoutineWindow({id,sourceRef,propertyId:PROPERTY_ID,roomId:roomId??undefined},context));
 // Missing or inconsistent evidence restores the original complete read.
 if(protectedRows.length>8)return full();
 const extra=await Promise.all(protectedRows.map(([id])=>getRequirementById(id)));
 for(const [i,row] of extra.entries()){
  const [id,ref,,stamp]=protectedRows[i];
  if(!row||row.propertyId!==PROPERTY_ID||row.id!==id||row.sourceRef!==ref||row.updatedAt!==stamp)return full();
 }
 return [...read.rows,...extra.filter((r):r is Requirement=>!!r)].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}

export async function getCurrentRequirementPopulation(input:{requirements?:Requirement[]|Promise<Requirement[]|DashboardCandidates>;sourceRefs?:string[];currentTurnoverRows?:Promise<Requirement[]>;runtime?:Partial<RuntimeState>;tools?:Partial<ToolsState>;queue?:CloudbedsWorkQueue|null;controls?:Record<string,RequirementLifecycleControl>;today?:CanonicalResult<CloudbedsTodaySnapshot>|null;workDocument?:SharedDocument|null;documents?:CurrentDemandDocuments}={}){
 const [read,house,tools,controls,sources]=await Promise.all([
  measureActionPhase('overview_requirements_active',async()=>input.requirements??listAllRequirements(input.sourceRefs?{propertyId:PROPERTY_ID,source:'CLOUDBEDS',sourceRefs:input.sourceRefs}:{propertyId:PROPERTY_ID,activeOnly:true})),
  input.runtime?Promise.resolve({state:input.runtime}):input.documents?.house??readCurrentHouseFields(currentDemandHouseFields),
  input.tools?Promise.resolve({state:input.tools}):input.documents?.tools??readToolsFields(currentDemandToolsFields),
  measureActionPhase('overview_requirements_lifecycle',async()=>input.controls??listRequirementLifecycleControls()),
  Promise.allSettled([input.queue===undefined?getCloudbedsOperationsQueue():Promise.resolve(input.queue),input.today===undefined?getCanonicalCloudbedsToday():Promise.resolve(input.today)]),
 ]);
 const queue=sources[0].status==='fulfilled'?sources[0].value:null,today=sources[1].status==='fulfilled'?sources[1].value:null;
 const workResult=queue?await Promise.allSettled([input.workDocument===undefined?getSharedDocument(cloudbedsWorkScope(queue.date)):Promise.resolve(input.workDocument)]):[];
 const context=requirementCurrentContextFromSources({runtime:(house?.state||{}) as Partial<RuntimeState>,tools:(tools?.state||{}) as Partial<ToolsState>,queue,today,controls,workState:workResult[0]?.status==='fulfilled'?workResult[0].value?.state||{}:undefined});
 if(context.source&&workResult[0]?.status==='rejected')context.source.complete=false;
 const requirements=Array.isArray(read)?read:await resolveDashboardCandidates(read,context);
 // The live reader intentionally rejects expired evidence. Reuse its one saved
 // snapshot only as an ended-window witness; never restore current PMS truth,
 // execution authority, a fresh clock, or an empty/healthy source population.
 if(!today&&context.operatingDate&&requirements.some(row=>row.source==='CLOUDBEDS'&&row.policy.standardId==='std-stayover-clean'&&row.status==='OPEN'&&/^stayover:[^:]+:[^:]+:\d{4}-\d{2}-\d{2}$/.test(row.sourceRef)&&row.sourceRef.slice(-10)<context.operatingDate!)){
  try{context.retainedServiceWindow=retainedServiceWindow(await readCanonicalData<CloudbedsTodaySnapshot>('pms-today',PROPERTY_ID));}catch{context.retainedServiceWindow=null;}
 }
 // Selected actions use the same classifier on one complete exact-source read.
 // Normal current consumers still load the whole active + current-source population.
 const sourceRefs=input.sourceRefs?[]:Object.keys(context.source?.currentTurnovers||{}),currentSourceRows:Requirement[]=[];
 // The map's request already reads every turnover reference for this queue.
 // Select the identical current subset and retain terminal rows for governance.
 if(input.currentTurnoverRows&&sourceRefs.length){const refs=new Set(sourceRefs);currentSourceRows.push(...(await input.currentTurnoverRows).filter(r=>r.propertyId===PROPERTY_ID&&r.source==='CLOUDBEDS'&&refs.has(r.sourceRef??'')));}
 else for(let i=0;i<sourceRefs.length;i+=80)currentSourceRows.push(...await measureActionPhase('overview_requirements_current_refs',()=>listAllRequirements({propertyId:PROPERTY_ID,source:'CLOUDBEDS',sourceRefs:sourceRefs.slice(i,i+80)})));
 const population=[...new Map([...requirements,...currentSourceRows].map(row=>[row.id,row])).values()].filter(row=>!retiredDeskRecord(row));
 // Bounded linked-object reads allow a terminal consequence to be distinguished
 // from a missing one without scanning history in a normal current-work read.
 const present=new Set(population.map(row=>row.id));
 const missing=[...new Set(population.flatMap(row=>row.relatedRequirementIds||[]))].filter(id=>!present.has(id)).slice(0,100);
 const linked:Requirement[]=[];
 for(let i=0;i<missing.length;i+=8){const results=await measureActionPhase('overview_requirements_links',()=>Promise.allSettled(missing.slice(i,i+8).map(getRequirementById)));for(const result of results)if(result.status==='fulfilled'&&result.value?.propertyId===PROPERTY_ID)linked.push(result.value);}
 context.linkedRequirements=linked;
 context.commissioningBaselineRetiredIds=await measureActionPhase('overview_requirements_baseline',()=>commissioningBaselineRetiredIds(population,controls));
 const selectedTurnoverActions=(input.sourceRefs||[]).flatMap(ref=>{const row=baselineTurnoverExecution(population,context,ref);return row?[row]:[];});
 return{...planCurrentRequirementDemand(population,context),selectedTurnoverActions,sourceEstablished:requirementSourceEstablished(context,PROPERTY_ID),context,queue,controls,retainedRequirements:population};
}
