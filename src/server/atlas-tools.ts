import {scheduleTouchesDate} from "@/domain/schedule-roster";
import {planCurrentRequirementDemand} from "@/domain/requirement-current-demand";
import type {Requirement} from "@/domain/requirement";
import {apapacho} from "@/config/properties/apapacho";
import {getSharedDocument} from "@/server/house-store";
import {getRetainedControlQueue} from "@/server/control-engine";
import {getCurrentRequirementPopulation} from "@/server/current-requirement-demand";
import {getDeeperHouseReadModel} from "@/server/deeper-house";
import {getRevenueStrategyReadModel} from "@/server/revenue-strategy";
import {getRequirementById,listAllRequirements,listOperationalEvents} from "@/server/binding-store";
import {listAtlasMemories,saveAtlasMemory,type AtlasMemory} from "@/server/atlas-store";
import {getThreeSOverview} from "@/server/three-s-read";
import {parseReplayCutoff,projectAtlasPhysicsRegistry,type AtlasPhysicsMode} from "@/domain/atlas-physics-reasoning";
import {inspectLearningCandidateContext,proposePhysicsLearningCandidateFromAtlas,type AtlasLearningCandidateContext} from "@/server/atlas-learning-candidates";
import {buildGovernedPhysicsSnapshot,governedPhysicsSelectorFromInspection} from "@/server/governed-physics-snapshot";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const object=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,any>:{};
const clean=(value:unknown)=>String(value||"").trim();
const capped=(value:unknown,limit=80)=>Array.isArray(value)?value.slice(0,limit):[];
function currentRelevance(requirement:Requirement,population:Awaited<ReturnType<typeof getCurrentRequirementPopulation>>){
 const decision=population.decisions.find(row=>row.requirement.id===requirement.id)||planCurrentRequirementDemand([...population.current,requirement],population.context).decisions.find(row=>row.requirement.id===requirement.id)!;
 return{disposition:decision.disposition,classification:decision.classification,category:decision.category,reasonCode:decision.reasonCode,reason:decision.reason,actionable:decision.actionable};
}

export const atlasToolDefinitions=[
  {type:"function",name:"get_accommodation_performance",description:"Read the same canonical Cloudbeds filtered report as Overview and Financial Reports for a current or completed YYYY-MM-DD date range. Distinguishes Dorm ABR, Dorm Occupancy, Private ADR and Private Occupancy. Private ADR uses nightly charges before adjustments per sold private room. Private RevPAR uses those charges per available private room. Keep net RevPAR separate. Never infer private pricing from net revenue. Blended property ADR is not Dorm ABR. Includes freshness and incomplete facts. Does not change forecasts or no-show treatment.",parameters:{type:"object",properties:{start_date:{type:"string"},end_date:{type:"string"}},required:["start_date","end_date"],additionalProperties:false},strict:true},
  {type:"function",name:"get_house_physics",description:"Read governed House Physics propositions, immutable published versions, and evidence-classification history. Supply as_of only for an explicit historical replay request and use an ISO 8601 timestamp with timezone.",parameters:{type:"object",properties:{query:{type:"string"},as_of:{type:["string","null"]}},required:["query","as_of"],additionalProperties:false},strict:true},
  {type:"function",name:"inspect_learning_candidate_context",description:"Read published governed Physics, canonical evidence classifications, and equivalent open Learning Candidates for one bounded hypothesis. This never creates a candidate or changes Physics.",parameters:{type:"object",properties:{query:{type:"string"},target_proposition_id:{type:["string","null"]},target_version_id:{type:["string","null"]}},required:["query","target_proposition_id","target_version_id"],additionalProperties:false},strict:true},
  {type:"function",name:"get_house_state",description:"Read the current canonical house state: operating date, room states, exceptions, guest cases, handovers and current runtime work. Use for questions about what is happening now.",parameters:{type:"object",properties:{},required:[],additionalProperties:false},strict:true},
  {type:"function",name:"get_deeper_house",description:"Read Deeper House interpretation: what House OS understands, what it is doing, recent changes, patterns and active required outcomes.",parameters:{type:"object",properties:{},required:[],additionalProperties:false},strict:true},
  {type:"function",name:"get_three_s",description:"Read the House OS Three S intelligence model: raw Senses, active Signals, enduring Standards, and Requirements linked to Signals. Use when explaining what the house perceives, what evidence currently matters, why it matters, or what expectation governs it.",parameters:{type:"object",properties:{},required:[],additionalProperties:false},strict:true},
  {type:"function",name:"get_active_requirements",description:"Read all currently active canonical Requirements and their policy, status, ownership, verification and escalation state.",parameters:{type:"object",properties:{},required:[],additionalProperties:false},strict:true},
  {type:"function",name:"get_requirement",description:"Read one Requirement plus its operational event history by Requirement ID.",parameters:{type:"object",properties:{id:{type:"string"}},required:["id"],additionalProperties:false},strict:true},
  {type:"function",name:"get_standard",description:"Find an enduring House OS Standard or configured operational Standard by ID or title text and return its exact policy/version.",parameters:{type:"object",properties:{query:{type:"string"}},required:["query"],additionalProperties:false},strict:true},
  {type:"function",name:"get_room",description:"Read one room's configured identity, current room state/control, active Requirements and recent room history.",parameters:{type:"object",properties:{room_id:{type:"string"}},required:["room_id"],additionalProperties:false},strict:true},
  {type:"function",name:"get_guest_case",description:"Read one guest case by ID plus linked Requirements and recent history.",parameters:{type:"object",properties:{id:{type:"string"}},required:["id"],additionalProperties:false},strict:true},
  {type:"function",name:"get_person",description:"Find a House OS person by ID or name and return work-facing profile plus published schedule assignments. Never returns PINs or secrets.",parameters:{type:"object",properties:{query:{type:"string"}},required:["query"],additionalProperties:false},strict:true},
  {type:"function",name:"get_event",description:"Find a calendar event or event readiness item by ID/title.",parameters:{type:"object",properties:{query:{type:"string"}},required:["query"],additionalProperties:false},strict:true},
  {type:"function",name:"get_schedule",description:"Read published schedule assignments for one ISO date YYYY-MM-DD.",parameters:{type:"object",properties:{date:{type:"string"}},required:["date"],additionalProperties:false},strict:true},
  {type:"function",name:"get_operational_history",description:"Read recent permanent Operational Events. Supply entity_type/entity_id when narrowing to a room, person, Requirement or other entity; use empty strings for no filter.",parameters:{type:"object",properties:{entity_type:{type:"string"},entity_id:{type:"string"},limit:{type:"integer","minimum":1,"maximum":100}},required:["entity_type","entity_id","limit"],additionalProperties:false},strict:true},
  {type:"function",name:"get_recent_changes",description:"Read the most recent permanent Operational Events across House OS.",parameters:{type:"object",properties:{limit:{type:"integer","minimum":1,"maximum":50}},required:["limit"],additionalProperties:false},strict:true},
  {type:"function",name:"get_learning_patterns",description:"Read the transparent repetition/pattern counts currently surfaced by Deeper House. These are observations, not invented thresholds.",parameters:{type:"object",properties:{},required:[],additionalProperties:false},strict:true},
  {type:"function",name:"get_revenue_opportunities",description:"Read the published Apapacho Revenue Standard, the forward Cloudbeds inventory scan, upgrade opportunities and special-event release checkpoints. This tool is read-only and never changes reservations, rates or inventory.",parameters:{type:"object",properties:{},required:[],additionalProperties:false},strict:true},
  {type:"function",name:"get_private_memories",description:"Read the owner's private Atlas notes, principles, decisions and watch items.",parameters:{type:"object",properties:{},required:[],additionalProperties:false},strict:true},
  {type:"function",name:"save_private_memory",description:"Save a private Atlas memory. Use ONLY when the owner explicitly asks Atlas to remember, save, note, track or watch something. This never changes canonical House OS state.",parameters:{type:"object",properties:{kind:{type:"string",enum:["NOTE","PRINCIPLE","DECISION","WATCH"]},content:{type:"string"}},required:["kind","content"],additionalProperties:false},strict:true},
] as const;

export const atlasLearningCandidatePersistenceToolDefinitions=[
 {type:"function",name:"propose_physics_learning_candidate",description:"Persist one governed Learning Candidate only after explicit user instruction and a completed context inspection. This creates review metadata only; it cannot draft, publish, revise, retire, reclassify evidence, establish causality, or mutate operations.",parameters:{type:"object",properties:{
  proposed_action:{type:"string",enum:["NEW","REVISE","CHALLENGE","RETIRE","NO_CHANGE"]},target_proposition_id:{type:["string","null"]},target_version_id:{type:["string","null"]},proposed_statement:{type:["string","null"]},proposed_conditions:{type:"object",additionalProperties:true},proposed_confidence:{type:["string","null"],enum:["UNESTABLISHED","EMERGING","SUPPORTED","STRONG",null]},proposed_status:{type:["string","null"],enum:["PROPOSED","TESTING","SUPPORTED","CONTESTED","RETIRED",null]},
  source_cutoff:{type:"string"},source_fingerprint:{type:"string"},observation_window:{type:"object",properties:{from:{type:"string"},to:{type:"string"}},required:["from","to"],additionalProperties:false},pattern_classification:{type:"string",enum:["ONE_EVENT","REPEATED_PATTERN","ROBUST_OPERATIONAL_RELATIONSHIP"]},
  supporting_evidence_classification_ids:{type:"array",items:{type:"string"}},contradicting_evidence_classification_ids:{type:"array",items:{type:"string"}},ambiguous_evidence_classification_ids:{type:"array",items:{type:"string"}},missing_evidence:{type:"array",items:{type:"string"}},
  contradiction_review:{type:"string"},ambiguity_review:{type:"string"},counterexample_review:{type:"string"},alternative_explanations:{type:"array",items:{type:"string"}},confounders:{type:"array",items:{type:"string"}},missing_variables:{type:"array",items:{type:"string"}},selection_bias_review:{type:"string"},survivorship_bias_review:{type:"string"},temporal_stability_review:{type:"string"},source_completeness_review:{type:"string"},independence_review:{type:"string"},
  causal_state:{type:"string",enum:["NON_CAUSAL","NOT_ESTABLISHED"]},proposal_reason:{type:"string"},atlas_analysis:{type:"string"},atlas_critique:{type:"string"},
 },required:["proposed_action","target_proposition_id","target_version_id","proposed_statement","proposed_conditions","proposed_confidence","proposed_status","source_cutoff","source_fingerprint","observation_window","pattern_classification","supporting_evidence_classification_ids","contradicting_evidence_classification_ids","ambiguous_evidence_classification_ids","missing_evidence","contradiction_review","ambiguity_review","counterexample_review","alternative_explanations","confounders","missing_variables","selection_bias_review","survivorship_bias_review","temporal_stability_review","source_completeness_review","independence_review","causal_state","proposal_reason","atlas_analysis","atlas_critique"],additionalProperties:false},strict:false},
] as const;

export function buildAtlasLearningCandidatePersistenceToolDefinitions(allowedCandidateActions:readonly string[]){
 if(!allowedCandidateActions.length)throw new Error("At least one eligible Learning Candidate action is required.");
 const tool=atlasLearningCandidatePersistenceToolDefinitions[0];
 return[{...tool,parameters:{...tool.parameters,properties:{...tool.parameters.properties,proposed_action:{...tool.parameters.properties.proposed_action,enum:[...allowedCandidateActions]}}}}];
}

export function hasExplicitPrivateMemoryIntent(message:string){
 const normalized=message.replace(/\s+/g," ").trim();
 if(/\b(?:learning candidate|physics|evidence)\b/i.test(normalized)&&!/\bprivate memory\b/i.test(normalized))return false;
 return /\b(?:remember|save|note|track|watch)\b[^.!?]{0,120}\b(?:for me|private memory|memory|for later|in the future)\b/i.test(normalized)
  ||/\b(?:private memory|memory)\b[^.!?]{0,120}\b(?:remember|save|note|track|watch)\b/i.test(normalized);
}

export const ATLAS_HOUSE_OS_TOOL_NAMES=atlasToolDefinitions.map(tool=>tool.name).filter(name=>name!=="save_private_memory");
export const atlasReplayToolDefinitions=atlasToolDefinitions.filter(tool=>tool.name==="get_house_physics");

export type AtlasToolExecutionContext={mode?:AtlasPhysicsMode;cutoff?:string|null;explicitPrivateMemoryIntent?:boolean;learningCandidate?:AtlasLearningCandidateContext&{frozenPackage?:import("@/server/atlas-learning-candidates").AtlasFrozenCandidatePackage|null}};

// Internal server retrieval, deliberately absent from the model's tool schema.
export async function reloadGovernedPhysicsSnapshot(inspection:Record<string,unknown>,userRequest:string){
 const selector=governedPhysicsSelectorFromInspection(inspection,PROPERTY_ID);
 const {listPhysicsRegistry}=await import("@/server/house-physics-store");
 return buildGovernedPhysicsSnapshot(await listPhysicsRegistry(selector.propertyId),selector,userRequest);
}

export async function executeAtlasTool(name:string,args:Record<string,unknown>,ownerUserId:string,context:AtlasToolExecutionContext={}){
  if(name==="get_accommodation_performance"){
    const {getAccommodationPerformance}=await import("@/server/accommodation-performance");
    return getAccommodationPerformance(clean(args.start_date),clean(args.end_date));
  }
  if(name==="get_house_physics"){
    const {listPhysicsRegistry}=await import("@/server/house-physics-store");
    const mode=context.mode||"CURRENT",requested=args.as_of;
    if(mode==="REPLAY"){
      const cutoff=parseReplayCutoff(context.cutoff);
      if(requested!==null&&requested!==undefined&&parseReplayCutoff(requested)!==cutoff)throw new Error("Replay tool cutoff does not match the explicit turn cutoff.");
      return{propertyId:PROPERTY_ID,...projectAtlasPhysicsRegistry(await listPhysicsRegistry(PROPERTY_ID),{mode,cutoff,query:clean(args.query)})};
    }
    if(requested!==null&&requested!==undefined&&clean(requested))throw new Error("Historical Physics reads require an explicit replay request in the user message.");
    return{propertyId:PROPERTY_ID,...projectAtlasPhysicsRegistry(await listPhysicsRegistry(PROPERTY_ID),{mode:"CURRENT",query:clean(args.query)})};
  }
  if(name==="inspect_learning_candidate_context")return inspectLearningCandidateContext(args);
  if(name==="propose_physics_learning_candidate"){
    if(!context.learningCandidate)throw new Error("Learning Candidate authority context is unavailable.");
    return proposePhysicsLearningCandidateFromAtlas(args,context.learningCandidate);
  }
  if(name==="get_house_state"){
    const runtime=object((await getSharedDocument("house"))?.state),population=await getCurrentRequirementPopulation({runtime}),currentIds=new Set(population.current.map(row=>row.id)),currentCaseIds=new Set(population.current.flatMap(row=>row.guestCaseId?[row.guestCaseId]:[]));const rooms=object(runtime.rooms);const roomCounts=Object.values(rooms).reduce<Record<string,number>>((acc,value)=>{const key=clean(value)||"UNKNOWN";acc[key]=(acc[key]||0)+1;return acc},{});
    return{property:{id:PROPERTY_ID,name:apapacho.name,bedCount:apapacho.bedCount,privateRoomCount:apapacho.privateRoomCount},operatingDate:runtime.operatingDate||null,roomCounts,exceptions:capped(runtime.exceptions).filter((row:any)=>row?.status!=="RESOLVED"),guestCases:capped((Array.isArray(runtime.guestCases)?runtime.guestCases:[]).filter((row:any)=>row?.status!=="RESOLVED"&&(!/^FD-AUTO-(NOSHOW|LATE|MOVE)-/.test(row.id)||currentCaseIds.has(row.id)))),handovers:capped(runtime.handovers,10),currentRelevance:{status:population.sourceEstablished?"ESTABLISHED":"INCOMPLETE",uncertain:population.uncertain.length},runtimeTasks:capped((Array.isArray(runtime.tasks)?runtime.tasks:[]).filter((row:any)=>(!row?.status||!["VERIFIED"].includes(row.status))&&(row?.source!=="REQUIREMENT"||currentIds.has(row.requirementId))))};
  }
  if(name==="get_deeper_house"){const model=await getDeeperHouseReadModel();return{asOf:model.asOf,currentRelevance:model.currentRelevance,metrics:model.metrics,understands:model.understands,doing:model.doing,changes:model.changes,patterns:model.patterns,requirements:model.requirements.slice(0,30)};}
  if(name==="get_three_s"){
    const model=await getThreeSOverview();
    return{senses:model.senses,signals:model.signals,standards:model.standards,signalRequirements:model.signalRequirements};
  }
  if(name==="get_active_requirements")return getRetainedControlQueue();
  if(name==="get_requirement"){
    const id=clean(args.id),retained=await getRequirementById(id);const population=retained?await getCurrentRequirementPopulation():null,requirement=population?.current.find(row=>row.id===id)||retained;return{requirement,retainedRequirement:retained,currentRelevance:requirement&&population?currentRelevance(requirement,population):null,events:requirement?await listOperationalEvents({requirementId:id,limit:60}):[]};
  }
  if(name==="get_standard"){
    const query=clean(args.query).toLowerCase();
    const intelligence=await getThreeSOverview();
    const enduring=intelligence.standards.filter(row=>row.id.toLowerCase()===query||row.standard_key.toLowerCase()===query||row.title.toLowerCase().includes(query));
    const tools=object((await getSharedDocument("tools"))?.state);const configured=capped(tools.standards,500).filter((row:any)=>clean(row?.id).toLowerCase()===query||clean(row?.title).toLowerCase().includes(query));
    return{enduringStandards:enduring.slice(0,20),configuredStandards:configured.slice(0,20)};
  }
  if(name==="get_room"){
    const raw=clean(args.room_id),roomId=raw.startsWith("room-")?raw:`room-${raw.replace(/^0+/,"")}`;const runtime=object((await getSharedDocument("house"))?.state);const config=apapacho.rooms.find(row=>row.id===roomId)||null;const requirements=(await getCurrentRequirementPopulation()).current.filter(row=>row.roomId===roomId||row.subjectId===roomId);return{roomId,config,state:object(runtime.rooms)[roomId]||"UNKNOWN",control:object(runtime.roomControls)[roomId]||null,requirements,events:await listOperationalEvents({entityType:"ROOM",entityId:roomId,limit:40})};
  }
  if(name==="get_guest_case"){
    const id=clean(args.id),runtime=object((await getSharedDocument("house"))?.state);const guestCase=capped(runtime.guestCases,500).find((row:any)=>row?.id===id)||null;const requirements=(await listAllRequirements({propertyId:PROPERTY_ID})).filter(row=>row.guestCaseId===id||row.subjectId===id);const population=await getCurrentRequirementPopulation({runtime});return{guestCase,requirements,requirementRelevance:requirements.map(row=>({id:row.id,...currentRelevance(row,population)})),events:await listOperationalEvents({entityId:id,limit:40})};
  }
  if(name==="get_person"){
    const query=clean(args.query).toLowerCase(),tools=object((await getSharedDocument("tools"))?.state);const people=capped(tools.people,500).filter((row:any)=>clean(row?.id).toLowerCase()===query||clean(row?.name||row?.displayName).toLowerCase().includes(query));const ids=new Set(people.map((row:any)=>row.id));const assignments=capped(tools.scheduleAssignments,2000).filter((row:any)=>ids.has(row?.personId)&&row?.status==="PUBLISHED");return{people:people.slice(0,20),publishedAssignments:assignments.slice(-80)};
  }
  if(name==="get_event"){
    const query=clean(args.query).toLowerCase(),tools=object((await getSharedDocument("tools"))?.state),runtime=object((await getSharedDocument("house"))?.state);const calendar=capped(tools.calendarEvents,500).filter((row:any)=>clean(row?.id).toLowerCase()===query||clean(row?.title).toLowerCase().includes(query));const readiness=capped(runtime.eventItems,500).filter((row:any)=>clean(row?.id).toLowerCase()===query||clean(row?.title).toLowerCase().includes(query));return{calendar:calendar.slice(0,20),readiness:readiness.slice(0,30)};
  }
  if(name==="get_schedule"){
    const date=clean(args.date),tools=object((await getSharedDocument("tools"))?.state);return capped(tools.scheduleAssignments,3000).filter((row:any)=>row?.status==="PUBLISHED"&&scheduleTouchesDate(row,date));
  }
  if(name==="get_operational_history"){
    const entityType=clean(args.entity_type),entityId=clean(args.entity_id),limit=Math.max(1,Math.min(Number(args.limit)||40,100));return listOperationalEvents({entityType:entityType||undefined,entityId:entityId||undefined,limit});
  }
  if(name==="get_recent_changes")return listOperationalEvents({limit:Math.max(1,Math.min(Number(args.limit)||20,50))});
  if(name==="get_learning_patterns"){const model=await getDeeperHouseReadModel();return model.patterns;}
  if(name==="get_revenue_opportunities")return getRevenueStrategyReadModel();
  if(name==="get_private_memories")return listAtlasMemories(ownerUserId,50);
  if(name==="save_private_memory"){
    if(context.explicitPrivateMemoryIntent!==true)throw new Error("Private memory persistence requires explicit user memory intent.");
    return saveAtlasMemory(ownerUserId,clean(args.kind) as AtlasMemory["kind"],clean(args.content));
  }
  throw new Error(`Atlas tool is not available: ${name}`);
}
