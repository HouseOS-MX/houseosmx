import type {Permission,Position} from '@/config/access/permissions';
import type {AtlasContextPacket,AtlasInvestigationType,ContextFreshness,ContextTruth} from '@/domain/atlas-context';
import type {PhysicsRegistryState} from '@/domain/house-physics-registry';

export const ATLAS_TOOL_NAMES=['get_event_context','get_house_state','get_bar_state','get_relevant_physics','get_physics_evidence','get_applicable_standards','get_comparables','get_missing_evidence','get_authority_context'] as const;
export type AtlasToolName=typeof ATLAS_TOOL_NAMES[number];
export type AtlasToolErrorCode='UNAUTHORIZED'|'FORBIDDEN'|'INVALID_INPUT'|'CONTEXT_NOT_FOUND'|'SOURCE_UNAVAILABLE'|'SOURCE_INCOMPLETE'|'RESULT_TRUNCATED'|'UNSUPPORTED_INVESTIGATION_TYPE';
export type AtlasToolInput={propertyId:string;occurrenceId:string;investigationType:AtlasInvestigationType;asOf?:string;propositionId?:string;propositionVersion?:number;limit?:number;requiredVariable?:string};
export type JsonSchema={type:'object';additionalProperties:false;required:string[];properties:Record<string,{type:string;enum?:readonly string[];minimum?:number;maximum?:number;description?:string}>};
export type AtlasToolDefinition={name:AtlasToolName;version:1;purpose:string;readOnly:true;requiredPermissions:Permission[];investigationFamilies:AtlasInvestigationType[];sourceAuthority:string[];maxResultSize:number;truncation:'EXPLICIT';inputSchema:JsonSchema;outputSchema:JsonSchema;errors:AtlasToolErrorCode[]};
export type AtlasToolMeta={toolName:AtlasToolName;version:1;readOnly:true;sourceAuthority:string[];generatedAt:string;truthStates:ContextTruth[];freshnessStates:ContextFreshness[];limit:number;returned:number;truncated:boolean;warnings:string[]};
export type AtlasToolResult={ok:true;data:unknown;meta:AtlasToolMeta}|{ok:false;error:{code:AtlasToolErrorCode;message:string;details?:string[]};meta:Omit<AtlasToolMeta,'returned'|'truncated'>&{returned:0;truncated:false}};

const commonInput:JsonSchema={type:'object',additionalProperties:false,required:['propertyId','occurrenceId','investigationType'],properties:{propertyId:{type:'string'},occurrenceId:{type:'string'},investigationType:{type:'string',enum:['EVENT_SOCIAL_PERFORMANCE']},asOf:{type:'string',description:'ISO-8601 evaluation time.'},propositionId:{type:'string'},propositionVersion:{type:'integer',minimum:1},limit:{type:'integer',minimum:1,maximum:50},requiredVariable:{type:'string'}}};
const output=(description:string):JsonSchema=>({type:'object',additionalProperties:false,required:['data','meta'],properties:{data:{type:'object',description},meta:{type:'object',description:'Read-only provenance, truth, freshness, bounds and truncation metadata.'}}});
const errors:AtlasToolErrorCode[]=['UNAUTHORIZED','FORBIDDEN','INVALID_INPUT','CONTEXT_NOT_FOUND','SOURCE_UNAVAILABLE','SOURCE_INCOMPLETE','RESULT_TRUNCATED','UNSUPPORTED_INVESTIGATION_TYPE'];
const definition=(name:AtlasToolName,purpose:string,permissions:Permission[],sources:string[],maxResultSize:number,description:string):AtlasToolDefinition=>({name,version:1,purpose,readOnly:true,requiredPermissions:permissions,investigationFamilies:['EVENT_SOCIAL_PERFORMANCE'],sourceAuthority:sources,maxResultSize,truncation:'EXPLICIT',inputSchema:commonInput,outputSchema:output(description),errors});

export const ATLAS_TOOL_REGISTRY:AtlasToolDefinition[]=[
 definition('get_event_context','Return the bounded canonical Phase 4 context packet.',['EVENTS_VIEW','PHYSICS_VIEW'],['EventPlan','House Evidence Engine','Physics Registry','canonical financial read models'],1,'One bounded AtlasContextPacket.'),
 definition('get_house_state','Return only House-level facts needed for the investigation.',['HOUSE_STATE_VIEW','PHYSICS_VIEW'],['House Evidence Engine'],20,'Canonical House facts without guest records.'),
 definition('get_bar_state','Return bounded Bar facts without guest attribution or causal claims.',['BAR_VIEW','PHYSICS_VIEW'],['canonical Bar reporting','House Evidence Engine'],12,'Bar facts, source state, timestamps and limitations.'),
 definition('get_relevant_physics','Return only active proposition versions selected by the investigation dependencies.',['PHYSICS_VIEW'],['Physics Registry','Atlas Context Builder'],12,'Relevant proposition versions and deterministic inclusion reasons.'),
 definition('get_physics_evidence','Return bounded human classifications for one proposition version.',['PHYSICS_EVIDENCE_CLASSIFY'],['Physics Registry','House Evidence Engine'],20,'Evidence links with classifier, rationale, provenance and version association.'),
 definition('get_applicable_standards','Return the occurrence-pinned Standard context.',['STANDARDS_VIEW','EVENTS_VIEW'],['EventPlan','Activity Standards'],8,'Pinned Standards and occurrence decision rules.'),
 definition('get_comparables','Return conservatively selected prior occurrences.',['EVENTS_VIEW','PHYSICS_VIEW'],['EventPlan','Atlas Context Builder'],5,'Bounded comparables with selection basis and limitations.'),
 definition('get_missing_evidence','Return due, future, snoozed, unknown and unavailable evidence states distinctly.',['EVENTS_VIEW','PHYSICS_VIEW'],['House Evidence Engine','Atlas Context Builder'],50,'Evidence gaps without collapsing truth states.'),
 definition('get_authority_context','Describe this authenticated actor’s Atlas read authority.',['PHYSICS_VIEW'],['House OS access control'],9,'Available read tools and denied tool names; never grants authority.'),
];

const truthStates:ContextTruth[]=['OBSERVED','DERIVED','MANUAL','ESTIMATED','MISSING','UNKNOWN'];
const freshnessStates:ContextFreshness[]=['CURRENT','PROVISIONAL','LAST_CONFIRMED','CLOSED','INCOMPLETE','UNAVAILABLE','MISSING','UNKNOWN'];
export function validateAtlasToolInput(value:unknown):{ok:true;input:AtlasToolInput}|{ok:false;message:string}{
 if(!value||typeof value!=='object'||Array.isArray(value))return{ok:false,message:'Input must be an object.'};
 const row=value as Record<string,unknown>,allowed=new Set(Object.keys(commonInput.properties)),unknown=Object.keys(row).filter(key=>!allowed.has(key));
 if(unknown.length)return{ok:false,message:`Unsupported input field(s): ${unknown.join(', ')}.`};
 if(typeof row.propertyId!=='string'||!row.propertyId.trim()||typeof row.occurrenceId!=='string'||!row.occurrenceId.trim())return{ok:false,message:'propertyId and occurrenceId are required strings.'};
 if(row.investigationType!=='EVENT_SOCIAL_PERFORMANCE')return{ok:false,message:'Unsupported investigation type.'};
 if(row.asOf!==undefined&&(typeof row.asOf!=='string'||!Number.isFinite(Date.parse(row.asOf))))return{ok:false,message:'asOf must be a valid ISO-8601 timestamp.'};
 if(row.propositionId!==undefined&&typeof row.propositionId!=='string')return{ok:false,message:'propositionId must be a string.'};
 if(row.propositionVersion!==undefined&&(!Number.isInteger(row.propositionVersion)||Number(row.propositionVersion)<1))return{ok:false,message:'propositionVersion must be a positive integer.'};
 if(row.limit!==undefined&&(!Number.isInteger(row.limit)||Number(row.limit)<1||Number(row.limit)>50))return{ok:false,message:'limit must be an integer from 1 to 50.'};
 if(row.requiredVariable!==undefined&&typeof row.requiredVariable!=='string')return{ok:false,message:'requiredVariable must be a string.'};
 return{ok:true,input:row as AtlasToolInput};
}

export function projectAtlasTool(name:AtlasToolName,input:AtlasToolInput,packet:AtlasContextPacket,registry:PhysicsRegistryState|undefined,role:Position,availableTools?:AtlasToolName[]):AtlasToolResult{
 const definition=ATLAS_TOOL_REGISTRY.find(row=>row.name===name)!;
 const limit=Math.min(input.limit||definition.maxResultSize,definition.maxResultSize),warnings:string[]=[];
 const meta=(returned:number,truncated:boolean):AtlasToolMeta=>({toolName:name,version:1,readOnly:true,sourceAuthority:definition.sourceAuthority,generatedAt:packet.generatedAt,truthStates,freshnessStates,limit,returned,truncated,warnings:[...warnings,...(truncated?['RESULT_TRUNCATED: request a narrower context or lower-level identifier.']:[])]});
 const bounded=<T>(rows:T[])=>({rows:rows.slice(0,limit),truncated:rows.length>limit});
 const failure=(code:AtlasToolErrorCode,message:string,details:string[]=[]):AtlasToolResult=>({ok:false,error:{code,message,details},meta:{...meta(0,false),returned:0,truncated:false}});
 if(name==='get_event_context'){
  const evidenceAllowed=availableTools?availableTools.includes('get_physics_evidence'):role!=='Reception';
  const data=!evidenceAllowed||role==='Reception'?{...packet,physics:packet.physics.map(row=>({...row,evidence:[]})),authority:{...packet.authority,actionClasses:role==='Reception'?packet.authority.actionClasses.filter(row=>row.available&&row.actionClass==='VIEW_CONTEXT'):packet.authority.actionClasses,limitations:[...packet.authority.limitations,'Governance evidence outside the authenticated actor’s scope is withheld.']}}:packet;
  return{ok:true,data,meta:meta(1,packet.bounds.truncatedSections.length>0)};
 }
 if(name==='get_house_state'){const value=bounded(packet.houseState.facts);if(!value.rows.length)return failure('SOURCE_INCOMPLETE','No canonical House facts were available for this occurrence.',['No zero or empty-success substitute was returned.']);return{ok:true,data:{propertyId:packet.property.id,serviceDate:packet.serviceDate,timeZone:packet.timeZone,facts:value.rows},meta:meta(value.rows.length,value.truncated)};}
 if(name==='get_bar_state'){const value=bounded(packet.barState.facts);if(packet.barState.overallFreshness==='UNAVAILABLE'&&!value.rows.length)return failure('SOURCE_UNAVAILABLE','The Bar source did not provide usable facts.',['No zero or empty-success substitute was returned.']);return{ok:true,data:{propertyId:packet.property.id,serviceDate:packet.serviceDate,occurrenceId:packet.investigation.occurrenceId,sourceState:packet.barState.overallFreshness,facts:value.rows,limitations:['No guest identity, attendee purchase, repeat-purchase or causal event attribution is inferred.']},meta:meta(value.rows.length,value.truncated)};}
 if(name==='get_relevant_physics'){let rows=packet.physics;if(input.requiredVariable)rows=rows.filter(row=>row.observables.some(item=>item.id===input.requiredVariable));const value=bounded(rows.map(row=>role==='Reception'?{propositionId:row.propositionId,code:row.code,version:row.version,statement:row.statement,propertyScope:row.propertyScope,conditions:row.conditions,observables:row.observables,expectedRelationship:row.expectedRelationship,failureSignature:row.failureSignature,confounders:row.confounders,status:row.status,confidence:row.confidence,inclusion:row.inclusion}:{...row,evidence:undefined}));return{ok:true,data:{propositions:value.rows},meta:meta(value.rows.length,value.truncated)};}
 if(name==='get_physics_evidence'){
  if(!input.propositionId||!input.propositionVersion)return{ok:false,error:{code:'INVALID_INPUT',message:'propositionId and propositionVersion are required.'},meta:{...meta(0,false),returned:0,truncated:false}};
  if(!registry)return failure('SOURCE_UNAVAILABLE','The governed Physics Registry was unavailable.');
  const rows=registry.evidenceClassifications.filter(row=>row.propositionId===input.propositionId&&row.propositionVersion===input.propositionVersion).sort((a,b)=>a.classifiedAt.localeCompare(b.classifiedAt)||a.id.localeCompare(b.id));
  const value=bounded(rows.map(row=>({
   classificationId:row.id,propositionId:row.propositionId,propositionVersion:row.propositionVersion,evidenceId:row.evidenceId,relation:row.relation,rationale:row.rationale,classifier:row.classifiedBy,classifiedAt:row.classifiedAt,supersedesClassificationId:row.supersedesClassificationId,
   provenance:{occurrenceId:row.evidence.occurrenceId,checkpoint:row.evidence.checkpoint,observedAt:row.evidence.observedAt,scheduledAt:row.evidence.scheduledCheckpointAt,truth:row.evidence.truth,freshness:row.evidence.freshness,source:row.evidence.source,sourceRef:row.evidence.sourceRef,standardId:row.evidence.standardId,standardVersion:row.evidence.standardVersion}
  })));
  return{ok:true,data:{evidence:value.rows},meta:meta(value.rows.length,value.truncated)};
 }
 if(name==='get_applicable_standards'){const value=bounded(packet.standards);return{ok:true,data:{occurrenceId:packet.investigation.occurrenceId,pinnedStandardId:packet.eventState.plan.activityStandardId,pinnedStandardVersion:packet.eventState.plan.activityStandardVersion,standards:value.rows,decisionRules:packet.eventState.plan.decisionRules,provenance:packet.eventState.inclusion},meta:meta(value.rows.length,value.truncated)};}
 if(name==='get_comparables'){const value=bounded(packet.comparables);return{ok:true,data:{comparables:value.rows,limitations:['Comparables are descriptive prior occurrences, not causal controls.','Historical social similarity is not inferred without historical social evidence.']},meta:meta(value.rows.length,value.truncated)};}
 if(name==='get_missing_evidence'){
  const checkpointState=new Map(packet.temporal.checkpoints.map(row=>[row.checkpoint,row.state]));const rows=packet.missingEvidence.map(row=>({...row,temporalState:checkpointState.get(row.checkpoint)}));
  for(const row of packet.temporal.checkpoints)if(row.state==='FUTURE'||row.state==='SNOOZED')rows.push({variableId:'CHECKPOINT_CONTEXT',checkpoint:row.checkpoint,status:row.state==='FUTURE'?'MISSING':'UNKNOWN',propositionId:'TIMELINE',propositionVersion:1,reason:row.state==='FUTURE'?'The checkpoint is not due; absence is future, not a current gap.':'The checkpoint is explicitly SNOOZED and is not represented as an observation.',temporalState:row.state});
  const value=bounded(rows);return{ok:true,data:{missingEvidence:value.rows},meta:meta(value.rows.length,value.truncated)};
 }
 const allowed=new Set(availableTools||(role==='Owner'||role==='General Manager'?ATLAS_TOOL_NAMES:ATLAS_TOOL_NAMES.filter(row=>!['get_physics_evidence','get_applicable_standards'].includes(row))));const toolAccess=ATLAS_TOOL_REGISTRY.map(row=>({toolName:row.name,available:allowed.has(row.name)}));return{ok:true,data:{role,propertyId:packet.property.id,tools:toolAccess,limitations:['Authority is reported from the authenticated House OS session and does not grant access.']},meta:meta(toolAccess.length,false)};
}
