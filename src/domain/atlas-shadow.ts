import type {AtlasAuthority,AtlasContextPacket,ContextFact} from '@/domain/atlas-context';
import {deriveAtlasInterventionPolicy,type AtlasInterventionPolicy} from '@/domain/atlas-intervention-policy';
import type {AtlasToolName,AtlasToolResult} from '@/domain/atlas-tool-layer';
import type {Position} from '@/config/access/permissions';

export const ATLAS_SHADOW_SCHEMA_VERSION=1 as const;
export type AtlasShadowIntent='BAR_PERFORMANCE'|'HOUSE_HEALTH'|'EVIDENCE_GAP'|'PHYSICS'|'COMPARABLES'|'EVENT_PERFORMANCE'|'GENERAL';
export type AtlasShadowAssessment='SUPPORTED'|'DEGRADED'|'INSUFFICIENT';
export type AtlasShadowCertainty='KNOWN'|'PROBABLE_UNVERIFIED'|'CONFLICTING'|'STALE'|'INSUFFICIENT';
export type AtlasShadowProvenance={source:string;sourceRef?:string;observedAt?:string;truth?:string;freshness?:string};
export type AtlasShadowClaim={id:string;statement:string;certainty:AtlasShadowCertainty;provenance:AtlasShadowProvenance[]};
export type AtlasShadowToolTrace={toolName:AtlasToolName;ok:boolean;code?:string;generatedAt:string;returned:number;truncated:boolean;warnings:string[]};
export type AtlasShadowResponse={
 schemaVersion:typeof ATLAS_SHADOW_SCHEMA_VERSION;mode:'LIVE_SHADOW';readOnly:true;actionTaken:false;question:string;intent:AtlasShadowIntent;assessment:AtlasShadowAssessment;
 propertyId:string;occurrenceId:string;asOf:string;requestingRole:Position;facts:AtlasShadowClaim[];observations:AtlasShadowClaim[];
 housePhysics:AtlasShadowClaim[];comparables:AtlasShadowClaim[];missingEvidence:AtlasShadowClaim[];interpretation:AtlasShadowClaim[];
 recommendation:AtlasShadowClaim;interventionPolicy:AtlasInterventionPolicy;uncertainty:AtlasShadowClaim[];authority:AtlasAuthority;toolsUsed:AtlasShadowToolTrace[];limitations:string[];stabilityKey:string;answer:string;
};

const clean=(value:string)=>value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
const has=(value:string,terms:string[])=>terms.some(term=>value.includes(term));
export function classifyAtlasShadowQuestion(question:string):AtlasShadowIntent{
 const value=clean(question);
 if(has(value,['bar','sales','revenue','pace','orders','drinks','conversion']))return'BAR_PERFORMANCE';
 if(has(value,['missing','evidence','know','known','establish','incomplete','uncertain','before deciding']))return'EVIDENCE_GAP';
 if(has(value,['physics','relationship','principle','relevant']))return'PHYSICS';
 if(has(value,['comparable','historical','history','previous','similar','happened before']))return'COMPARABLES';
 if(has(value,['threat','health','risk','right now','matters now']))return'HOUSE_HEALTH';
 if(has(value,['event','birthday','social','attendance','participation','perform']))return'EVENT_PERFORMANCE';
 return'GENERAL';
}

const displayValue=(value:unknown)=>typeof value==='string'?value:JSON.stringify(value);
const factProvenance=(fact:ContextFact):AtlasShadowProvenance=>({source:fact.source,sourceRef:fact.sourceRef,observedAt:fact.observedAt,truth:fact.truth,freshness:fact.freshness});
const freshnessCertainty=(freshness?:string):AtlasShadowCertainty=>freshness==='CURRENT'||freshness==='CLOSED'?'KNOWN':freshness==='LAST_CONFIRMED'||freshness==='PROVISIONAL'?'STALE':freshness==='UNAVAILABLE'||freshness==='INCOMPLETE'||freshness==='MISSING'||freshness==='UNKNOWN'?'INSUFFICIENT':'KNOWN';
const hash=(value:string)=>{let result=2166136261;for(let index=0;index<value.length;index++){result^=value.charCodeAt(index);result=Math.imul(result,16777619)}return(result>>>0).toString(16).padStart(8,'0')};
const bullet=(items:AtlasShadowClaim[])=>items.length?items.map(item=>`- ${item.statement} [${item.certainty}]`).join('\n'):'- None available.';

function recommendationFor(packet:AtlasContextPacket,intent:AtlasShadowIntent,failedTools:AtlasShadowToolTrace[],question:string):{claim:AtlasShadowClaim;policy:AtlasInterventionPolicy}{
 const base={id:'recommendation',certainty:'PROBABLE_UNVERIFIED' as const,provenance:[{source:'ATLAS_DETERMINISTIC_REASONING',sourceRef:`${packet.investigation.occurrenceId}:${packet.generatedAt}`,truth:'DERIVED'}]};
 const blocked=packet.eventState.execution.items.filter(row=>row.status==='BLOCKED');
 const missed=packet.results.targets.filter(row=>row.state==='MISSED');
 const policy=deriveAtlasInterventionPolicy({question,failedTools:failedTools.map(row=>row.toolName),conflictVariables:packet.conflicts.map(row=>row.variableId),missingVariables:packet.missingEvidence.map(row=>`${row.checkpoint} ${row.variableId}`),barStateFreshness:intent==='BAR_PERFORMANCE'?packet.barState.overallFreshness:'CURRENT',blockedWork:blocked.map(row=>({task:row.task})),missedMeasures:missed.map(row=>row.name)});
 return{claim:{...base,statement:policy.statement,certainty:policy.certainty},policy};
}

export function buildAtlasShadowResponse(input:{question:string;packet:AtlasContextPacket;requestingRole:Position;toolResults:Array<{toolName:AtlasToolName;result:AtlasToolResult}>}):AtlasShadowResponse{
 const {question,packet,requestingRole}=input,intent=classifyAtlasShadowQuestion(question);
 const toolsUsed:AtlasShadowToolTrace[]=input.toolResults.map(({toolName,result})=>({toolName,ok:result.ok,code:result.ok?undefined:result.error.code,generatedAt:result.meta.generatedAt,returned:result.meta.returned,truncated:result.meta.truncated,warnings:result.meta.warnings}));
 const failedTools=toolsUsed.filter(row=>!row.ok);
 const facts:AtlasShadowClaim[]=[
  {id:'occurrence',statement:`The investigated occurrence is ${packet.eventState.occurrence.title} on ${packet.serviceDate}; its canonical status is ${packet.eventState.occurrence.status}.`,certainty:'KNOWN',provenance:[{source:'EventPlan',sourceRef:packet.eventState.inclusion.sourceRef,truth:'OBSERVED',freshness:'CURRENT'}]},
  {id:'execution',statement:`Recorded plan execution is ${packet.eventState.execution.complete} complete, ${packet.eventState.execution.open} open, and ${packet.eventState.execution.blocked} blocked.`,certainty:'KNOWN',provenance:[{source:'EventPlan',sourceRef:packet.eventState.plan.id,truth:'DERIVED',freshness:'CURRENT'}]},
  ...packet.houseState.facts.map(row=>({id:`house:${row.id}`,statement:`${row.label}: ${displayValue(row.value)}.`,certainty:freshnessCertainty(row.freshness),provenance:[factProvenance(row)]} as AtlasShadowClaim)),
  ...packet.barState.facts.map(row=>({id:`bar:${row.id}`,statement:`${row.label}: ${displayValue(row.value)}.`,certainty:freshnessCertainty(row.freshness),provenance:[factProvenance(row)]} as AtlasShadowClaim)),
  ...packet.results.targets.map(row=>({id:`result:${row.id}`,statement:`${row.name} is ${row.state}: target ${row.target??'UNKNOWN'}, actual ${row.actual??'UNKNOWN'}, variance ${row.variance??'UNKNOWN'} ${row.unit}.`,certainty:row.actual===null?'INSUFFICIENT':'KNOWN',provenance:[{source:'EventPlan result',sourceRef:row.inclusion.sourceRef,truth:row.truth,freshness:'CURRENT'}]} as AtlasShadowClaim)),
 ];
 const observations:AtlasShadowClaim[]=packet.observations.filter(row=>row.active).slice(-16).map(row=>({id:`observation:${row.id}`,statement:`${row.checkpoint||'UNASSIGNED'} ${row.variableId}: ${displayValue(row.value)}${row.late?' (recorded late)':''}.`,certainty:row.completeness==='UNKNOWN'?'INSUFFICIENT':freshnessCertainty(row.freshness),provenance:[{source:row.source,sourceRef:row.sourceRef||row.id,observedAt:row.observedAt,truth:row.truth,freshness:row.freshness}]}));
 const housePhysics:AtlasShadowClaim[]=packet.physics.map(row=>({id:`physics:${row.propositionId}:${row.version}`,statement:`${row.code} v${row.version} (${row.status}, ${row.confidence}): ${row.statement}`,certainty:row.status==='SUPPORTED'?'KNOWN':'PROBABLE_UNVERIFIED',provenance:[{source:'Physics Registry',sourceRef:`${row.propositionId}:v${row.version}`,truth:row.status,freshness:'CURRENT'}]}));
 const comparables:AtlasShadowClaim[]=packet.comparables.map(row=>({id:`comparable:${row.occurrenceId}`,statement:`${row.date} ${row.title} was selected because ${row.selectionBasis.join(', ')}; completeness: ${row.sourceCompleteness}.`,certainty:'PROBABLE_UNVERIFIED',provenance:[{source:'Atlas Context Builder',sourceRef:row.occurrenceId,truth:'DERIVED',freshness:'CLOSED'}]}));
 const missingEvidence:AtlasShadowClaim[]=packet.missingEvidence.map((row,index)=>({id:`missing:${index}:${row.variableId}:${row.checkpoint}`,statement:`${row.status}: ${row.variableId} at ${row.checkpoint}. ${row.reason}`,certainty:'INSUFFICIENT',provenance:[{source:'House Evidence Engine',sourceRef:`${row.propositionId}:v${row.propositionVersion}`,truth:row.status,freshness:'MISSING'}]}));
 const interpretation:AtlasShadowClaim[]=[];
 if(packet.eventState.execution.blocked>0)interpretation.push({id:'interpretation:blocked',statement:'Blocked planned work may be constraining execution, but the available context does not establish that it caused an outcome.',certainty:'PROBABLE_UNVERIFIED',provenance:[{source:'EventPlan',sourceRef:packet.eventState.plan.id,truth:'DERIVED',freshness:'CURRENT'}]});
 const missed=packet.results.targets.filter(row=>row.state==='MISSED');
 if(missed.length)interpretation.push({id:'interpretation:missed',statement:`The recorded result is behind ${missed.length} explicit occurrence target${missed.length>1?'s':''}; the evidence does not establish why.`,certainty:'KNOWN',provenance:missed.map(row=>({source:'EventPlan result',sourceRef:row.inclusion.sourceRef,truth:row.truth,freshness:'CURRENT'}))});
 if(intent==='BAR_PERFORMANCE'&&packet.barState.facts.length)interpretation.push({id:'interpretation:bar',statement:'Bar evidence describes date-level performance. It cannot by itself establish event conversion, guest engagement, or a causal link to the occurrence.',certainty:'INSUFFICIENT',provenance:packet.barState.facts.map(factProvenance)});
 if(!interpretation.length)interpretation.push({id:'interpretation:bounded',statement:'The current evidence supports describing execution and recorded state, but it does not establish a cause.',certainty:'INSUFFICIENT',provenance:[{source:'Atlas Context Builder',sourceRef:packet.investigation.occurrenceId,truth:'DERIVED',freshness:'CURRENT'}]});
 const uncertainty:AtlasShadowClaim[]=[
  ...packet.conflicts.map(row=>({id:`conflict:${row.id}`,statement:`Conflicting evidence remains for ${row.variableId}: ${row.detail}`,certainty:'CONFLICTING' as const,provenance:[{source:'House Evidence Engine',sourceRef:row.id,truth:'CONFLICTING',freshness:'CURRENT'}]})),
  ...packet.barState.facts.filter(row=>freshnessCertainty(row.freshness)==='STALE').map(row=>({id:`stale:${row.id}`,statement:`${row.label} is ${row.freshness}; it must not be presented as current.`,certainty:'STALE' as const,provenance:[factProvenance(row)]})),
  ...failedTools.map(row=>({id:`tool:${row.toolName}`,statement:`${row.toolName} failed closed with ${row.code||'UNKNOWN_ERROR'}; no substitute value was invented.`,certainty:'INSUFFICIENT' as const,provenance:[{source:'Typed Atlas Tool Layer',sourceRef:row.toolName,truth:'UNAVAILABLE',freshness:'UNAVAILABLE'}]})),
 ];
 if(!packet.comparables.length)uncertainty.push({id:'no-comparables',statement:'No valid comparable occurrence is available in the bounded context.',certainty:'INSUFFICIENT',provenance:[{source:'Atlas Context Builder',sourceRef:packet.investigation.occurrenceId,truth:'MISSING',freshness:'MISSING'}]});
 if(!packet.physics.length)uncertainty.push({id:'no-physics',statement:'No governed House Physics proposition is available for this context.',certainty:'INSUFFICIENT',provenance:[{source:'Physics Registry',truth:'MISSING',freshness:'MISSING'}]});
 const {claim:recommendation,policy:interventionPolicy}=recommendationFor(packet,intent,failedTools,question);
 const assessment:AtlasShadowAssessment=failedTools.length||packet.conflicts.length?'DEGRADED':facts.length&&observations.length?'SUPPORTED':'INSUFFICIENT';
 const stabilityMaterial=JSON.stringify({intent,occurrenceId:packet.investigation.occurrenceId,facts:facts.map(row=>[row.id,row.statement,row.certainty]),observations:observations.map(row=>[row.id,row.statement,row.certainty]),physics:housePhysics.map(row=>row.id),comparables:comparables.map(row=>row.id),missing:missingEvidence.map(row=>row.id),uncertainty:uncertainty.map(row=>row.id),recommendation:recommendation.statement,interventionDisposition:interventionPolicy.disposition,tools:toolsUsed.map(row=>[row.toolName,row.ok,row.code])});
 const limitations=[...packet.limitations,'Live Shadow Mode is recommendation-only. It performs no operational mutation.','Interpretation is deterministic and bounded to the supplied typed-tool context.'];
 const answer=[`Assessment: ${assessment}. No action was taken.`,`\nWhat we know\n${bullet(facts)}`,`\nRecorded observations\n${bullet(observations)}`,`\nRelevant House Physics\n${bullet(housePhysics)}`,`\nComparables\n${bullet(comparables)}`,`\nWhat we do not know\n${bullet([...missingEvidence,...uncertainty])}`,`\nInterpretation\n${bullet(interpretation)}`,`\nRecommended next management step\n- ${recommendation.statement} [${recommendation.certainty}]`].join('\n');
 return{schemaVersion:ATLAS_SHADOW_SCHEMA_VERSION,mode:'LIVE_SHADOW',readOnly:true,actionTaken:false,question,intent,assessment,propertyId:packet.property.id,occurrenceId:packet.investigation.occurrenceId,asOf:packet.generatedAt,requestingRole,facts,observations,housePhysics,comparables,missingEvidence,interpretation,recommendation,interventionPolicy,uncertainty,authority:structuredClone(packet.authority),toolsUsed,limitations,stabilityKey:`atlas-shadow-v1-${hash(stabilityMaterial)}`,answer};
}
