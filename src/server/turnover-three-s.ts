import {createHash,randomUUID} from "node:crypto";
import {cloudbedsTurnoverStandardV1} from "@/config/operations/stayover-bathroom";
import {cloudbedsRequirementSourceRef,cloudbedsWorkScope,normalizeCloudbedsWorkRecord,type CloudbedsWorkItem,type CloudbedsWorkQueue,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import type {TurnoverGovernance} from "@/domain/turnover-governance";
import type {Requirement} from "@/domain/requirement";
import {listRequirementsBySourceRefs} from "@/server/binding-store";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {getSharedDocument} from "@/server/house-store";
import {syncCloudbedsHousekeepingCandidates} from "@/server/requirement-engine";
import type {ToolsState} from "@/domain/tools";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export const TURNOVER_STANDARD_KEY="std-cloudbeds-turnover";
export const TURNOVER_SIGNAL_KEY="turnover-readiness";
export const TURNOVER_OBSERVATION_TYPE="TURNOVER_READINESS";
const TURNOVER_DEVICE_CLIENT_ID="cloudbeds-turnover-readiness";

export type TurnoverReadinessState="CLEANING_REQUIRED"|"CLEANING_IN_PROGRESS"|"AWAITING_VERIFICATION"|"VERIFIED_READY"|"BLOCKED"|"UNKNOWN";
export type TurnoverAuditResult="COMPLIANT"|"NON_COMPLIANT"|"INCOMPLETE";
export type TurnoverFreshness="LIVE"|"STALE"|"UNAVAILABLE";
export interface TurnoverReadinessSubject{
  subjectKey:string;
  workId:string;
  sourceRef:string;
  reservationRef:string;
  unitRef:string;
  houseRoomId:string|null;
  state:TurnoverReadinessState;
  requirementId:string|null;
  workStatus:string;
  verifiedAt:string|null;
  verifiedBy:string|null;
  evidenceIds:string[];
  deadline:string|null;
  dueState:"OVERDUE"|"WITHIN_WINDOW"|"NO_DEADLINE";
  reason:string;
}
export interface TurnoverThreeSEvaluation{
  operatingDate:string;
  source:"CLOUDBEDS_PMS";
  sourceTimestamp:string;
  freshness:TurnoverFreshness;
  sourceComplete:boolean;
  eligibleTurnovers:number;
  cleaningRequired:number;
  cleaningInProgress:number;
  awaitingVerification:number;
  verifiedReady:number;
  blocked:number;
  unknown:number;
  readinessCoverage:number|null;
  excludedHeldOrOccupied:number;
  auditResult:TurnoverAuditResult;
  subjects:TurnoverReadinessSubject[];
  exceptionSubjects:TurnoverReadinessSubject[];
  calculatedAt:string;
  fingerprint:string;
}

type RemoteStandard={id:string;standard_key:string};
type RemoteDevice={id:string;client_id:string};
type RemoteObservation={id:string;text_value:string|null;payload_json:Record<string,unknown>};
type RemoteSignal={id:string;signal_key:string};
type RemoteEvent={id:string;payload_json:Record<string,unknown>};

function config(){const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();if(!url||!key)throw new Error("Managed Supabase Three-S store is not configured.");return{url,key,opaque:key.startsWith("sb_secret_")};}
function configured(){return Boolean((process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim()&&(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim())}
async function remote<T>(resource:string,init:RequestInit={}){const {url,key,opaque}=config(),headers:Record<string,string>={apikey:key,"content-type":"application/json",accept:"application/json"};if(!opaque)headers.Authorization=`Bearer ${key}`;const response=await fetch(`${url}/rest/v1/${resource}`,{...init,cache:"no-store",headers:{...headers,...(init.headers||{})}}),text=await response.text();let data:unknown=null;try{data=text?JSON.parse(text):null}catch{data=text}if(!response.ok){const row=data&&typeof data==="object"&&!Array.isArray(data)?data as Record<string,unknown>:null;throw new Error(typeof row?.message==="string"?row.message:`Three-S turnover persistence failed (${response.status}).`)}return data as T;}
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
function deterministicUuid(value:string){const bytes=Buffer.from(createHash("sha256").update(value).digest("hex").slice(0,32),"hex");bytes[6]=(bytes[6]&0x0f)|0x40;bytes[8]=(bytes[8]&0x3f)|0x80;const hex=bytes.toString("hex");return`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;}

export function governedRequirement(item:CloudbedsWorkItem,requirements:Requirement[]){const sourceRef=cloudbedsRequirementSourceRef(item);return requirements.find(row=>row.source==="CLOUDBEDS"&&row.sourceRef===sourceRef&&row.policy.standardId===TURNOVER_STANDARD_KEY&&row.policy.standardVersion===1&&row.status!=="CANCELLED"&&row.status!=="SUPERSEDED")||null;}
function eligibleTurnovers(queue:CloudbedsWorkQueue){return queue.turnover.filter(item=>item.kind==="TURNOVER"&&item.ownerFunction==="Cleaning"&&item.mappingConfidence!=="UNMAPPED"&&item.workReleased!==false&&item.roomOccupied!==true);}

export class TurnoverLinkageIncompleteError extends Error{
 constructor(readonly governance:TurnoverGovernance){super("Canonical governed turnover Requirement linkage is incomplete; Three-S activation was not applied.");this.name="TurnoverLinkageIncompleteError";}
}
export function incompleteTurnoverGovernance(queue:CloudbedsWorkQueue,requirements:Requirement[]):TurnoverGovernance{
 const eligible=eligibleTurnovers(queue),missing=eligible.filter(item=>!governedRequirement(item,requirements));
 return{status:"INCOMPLETE",reason:"INCOMPLETE_GOVERNED_LINKAGE",eligibleTurnovers:eligible.length,linkedTurnovers:eligible.length-missing.length,issues:missing.map(item=>{
  const rows=requirements.filter(row=>row.source==="CLOUDBEDS"&&row.sourceRef===cloudbedsRequirementSourceRef(item));
  const reason=rows.some(row=>!["VERIFIED","CANCELLED","SUPERSEDED"].includes(row.status)&&row.policy.source!=="PUBLISHED_STANDARD")?"LEGACY_POLICY" as const:rows.some(row=>["CANCELLED","SUPERSEDED"].includes(row.status))?"TERMINAL_REQUIREMENT" as const:"MISSING_GOVERNED_REQUIREMENT" as const;
  return{workId:item.id,sourceRef:cloudbedsRequirementSourceRef(item),reason,requirementIds:rows.map(row=>row.id)};
 })};
}
export function degradedTurnoverGovernance(queue:CloudbedsWorkQueue,error:unknown):TurnoverGovernance{
 if(error instanceof TurnoverLinkageIncompleteError)return error.governance;
 const eligible=eligibleTurnovers(queue);return{status:"UNAVAILABLE",reason:"SYNCHRONIZATION_FAILED",eligibleTurnovers:eligible.length,linkedTurnovers:null,issues:eligible.map(item=>({workId:item.id,sourceRef:cloudbedsRequirementSourceRef(item),reason:"SYNCHRONIZATION_FAILED",requirementIds:[]}))};
}

function dueState(deadline:string|undefined,operatingDate:string,calculatedAt:string):TurnoverReadinessSubject["dueState"]{if(!deadline)return"NO_DEADLINE";let due=Date.parse(deadline);if(!Number.isFinite(due)){const clock=deadline.match(/(?:T|^)(\d{1,2}):(\d{2})/);if(clock)due=Date.parse(`${operatingDate}T${clock[1].padStart(2,"0")}:${clock[2]}:00-06:00`)}return Number.isFinite(due)&&Date.parse(calculatedAt)>due?"OVERDUE":"WITHIN_WINDOW";}
function readinessState(item:CloudbedsWorkItem,state:CloudbedsWorkState,sourceComplete:boolean):Pick<TurnoverReadinessSubject,"state"|"reason">{
  if(!sourceComplete)return{state:"UNKNOWN",reason:"Authoritative turnover population is stale, unavailable or incomplete."};
  if(item.roomOccupied===true)return{state:"UNKNOWN",reason:"Checkout/release evidence conflicts with current physical occupancy."};
  if(item.workReleased===false)return{state:"UNKNOWN",reason:"The unit has not been released to Cleaning."};
  if(state.status==="VERIFIED")return state.acceptance?{state:"VERIFIED_READY",reason:"Independent physical verification completed."}:{state:"UNKNOWN",reason:"Legacy VERIFIED state lacks the required physical acceptance record."};
  if(state.status==="REJECTED")return{state:"BLOCKED",reason:state.rejectionReason||"Independent verification rejected the unit."};
  if(state.status==="SUBMITTED")return{state:"AWAITING_VERIFICATION",reason:"Cleaning submitted the unit for independent verification."};
  if(state.status==="IN_PROGRESS")return{state:"CLEANING_IN_PROGRESS",reason:"Cleaning work is in progress."};
  return{state:"CLEANING_REQUIRED",reason:"Cloudbeds confirms a released turnover; verified readiness is not yet established."};
}

export function evaluateTurnoverThreeS(input:{queue:CloudbedsWorkQueue;workState:Record<string,CloudbedsWorkState>;requirements:Requirement[];calculatedAt?:string}):TurnoverThreeSEvaluation{
  const calculatedAt=input.calculatedAt||new Date().toISOString();
  const freshness:TurnoverFreshness=input.queue.sourceFreshness==="LIVE"?"LIVE":input.queue.sourceFreshness==="STALE"?"STALE":"UNAVAILABLE";
  const sourceComplete=freshness==="LIVE"&&input.queue.housekeepingAvailable===true;
  const eligible=eligibleTurnovers(input.queue);
  const excludedHeldOrOccupied=input.queue.turnover.filter(item=>item.kind==="TURNOVER"&&item.ownerFunction==="Cleaning"&&(item.workReleased===false||item.roomOccupied===true)).length;
  const subjects=eligible.map(item=>{const work=input.workState[item.id]||{status:"OPEN",evidence:[]},requirement=governedRequirement(item,input.requirements),projection=requirement?readinessState(item,work,sourceComplete):{state:"UNKNOWN" as const,reason:"Current governed Requirement linkage is missing; readiness is unknown."};return{subjectKey:`turnover:${cloudbedsRequirementSourceRef(item)}`,workId:item.id,sourceRef:cloudbedsRequirementSourceRef(item),reservationRef:item.reservationID,unitRef:item.roomID||item.houseRoomId||item.id,houseRoomId:item.houseRoomId||null,state:projection.state,requirementId:requirement?.id||null,workStatus:work.status,verifiedAt:work.acceptance?.verifiedAt||null,verifiedBy:work.acceptance?.verifiedBy||work.verifier||null,evidenceIds:work.evidence.map(row=>row.id),deadline:requirement?.deadline||null,dueState:dueState(requirement?.deadline,input.queue.date,calculatedAt),reason:projection.reason};}).sort((a,b)=>a.subjectKey.localeCompare(b.subjectKey));
  const count=(state:TurnoverReadinessState)=>subjects.filter(row=>row.state===state).length;
  const cleaningRequired=count("CLEANING_REQUIRED"),cleaningInProgress=count("CLEANING_IN_PROGRESS"),awaitingVerification=count("AWAITING_VERIFICATION"),verifiedReady=count("VERIFIED_READY"),blocked=count("BLOCKED"),unknown=count("UNKNOWN");
  const missingRequirement=subjects.some(row=>!row.requirementId),overdueUnresolved=subjects.some(row=>row.state!=="VERIFIED_READY"&&row.state!=="UNKNOWN"&&row.dueState==="OVERDUE"),determinable=subjects.length-unknown,readinessCoverage=determinable?verifiedReady/determinable:null;
  const auditResult:TurnoverAuditResult=!sourceComplete||unknown>0||missingRequirement?"INCOMPLETE":subjects.length===verifiedReady?"COMPLIANT":blocked>0||overdueUnresolved?"NON_COMPLIANT":"INCOMPLETE";
  const core={operatingDate:input.queue.date,source:"CLOUDBEDS_PMS" as const,sourceTimestamp:input.queue.asOf,freshness,sourceComplete,eligibleTurnovers:subjects.length,cleaningRequired,cleaningInProgress,awaitingVerification,verifiedReady,blocked,unknown,readinessCoverage,excludedHeldOrOccupied,auditResult,subjects,exceptionSubjects:subjects.filter(row=>row.state!=="VERIFIED_READY")};
  const {sourceTimestamp:_sourceTimestamp,...stableCore}=core;
  return{...core,calculatedAt,fingerprint:hash(stableCore)};
}

// The queue defines the current physical population. Its canonical linkage also
// needs VERIFIED Requirements; an active-only read loses completed work in it.
export async function readCurrentTurnoverThreeS(force=false){const queue=await getCloudbedsOperationsQueue(force),[work,requirements]=await Promise.all([getSharedDocument(cloudbedsWorkScope(queue.date)),listRequirementsBySourceRefs({propertyId:PROPERTY_ID,source:"CLOUDBEDS",sourceRefs:eligibleTurnovers(queue).map(cloudbedsRequirementSourceRef),fresh:true})]);return{queue,evaluation:evaluateTurnoverThreeS({queue,workState:normalizeCloudbedsWorkRecord(work?.state),requirements})};}
async function currentStandard(){return(await remote<RemoteStandard[]>(`houseos_standards?select=id,standard_key&property_id=eq.${PROPERTY_ID}&standard_key=eq.${TURNOVER_STANDARD_KEY}&status=eq.ACTIVE&limit=1`))[0]||null;}
async function storedStandard(){return(await remote<RemoteStandard[]>(`houseos_standards?select=id,standard_key&property_id=eq.${PROPERTY_ID}&standard_key=eq.${TURNOVER_STANDARD_KEY}&limit=1`))[0]||null;}
export async function turnoverThreeSActivated(){return configured()&&Boolean(await currentStandard())}

async function ensureStandard(){let row=await storedStandard();const definition={version:1,trigger:"CLOUDBEDS_TURNOVER",eligiblePopulation:"AUTHORITATIVE_RELEASED_UNOCCUPIED_TURNOVER_UNITS",states:["CLEANING_REQUIRED","CLEANING_IN_PROGRESS","AWAITING_VERIFICATION","VERIFIED_READY","BLOCKED","UNKNOWN"],priority:"SOURCE",deadlinePolicy:"SOURCE",verificationPolicy:"INDEPENDENT",canonicalStandard:cloudbedsTurnoverStandardV1};const body={standard_key:TURNOVER_STANDARD_KEY,property_id:PROPERTY_ID,domain:"HOUSEKEEPING",title:cloudbedsTurnoverStandardV1.title,statement:cloudbedsTurnoverStandardV1.intent,standard_type:"QUALITATIVE",measurement_json:definition,verification_policy:cloudbedsTurnoverStandardV1.verifier,owner_function:cloudbedsTurnoverStandardV1.owner,status:"ACTIVE",updated_at:new Date().toISOString()};if(row){await remote(`houseos_standards?id=eq.${row.id}`,{method:"PATCH",body:JSON.stringify(body)});return row}return(await remote<RemoteStandard[]>("houseos_standards",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify({...body,id:randomUUID()})}))[0];}
async function ensureDevice(evaluation:TurnoverThreeSEvaluation){const body={client_id:TURNOVER_DEVICE_CLIENT_ID,property_id:PROPERTY_ID,zone:"Housekeeping",name:"Cloudbeds turnover readiness",sense_type:"turnover_readiness",status:"online",capabilities:{states:["CLEANING_REQUIRED","CLEANING_IN_PROGRESS","AWAITING_VERIFICATION","VERIFIED_READY","BLOCKED","UNKNOWN"],scope:"exact physical unit"},metadata:{source:"CLOUDBEDS_PMS",technicalTrigger:"CLOUDBEDS_TURNOVER",canonicalStandard:TURNOVER_STANDARD_KEY},last_heartbeat_at:evaluation.calculatedAt,last_observation_at:evaluation.calculatedAt,updated_at:evaluation.calculatedAt};const rows=await remote<RemoteDevice[]>(`houseos_sense_devices?select=id,client_id&client_id=eq.${TURNOVER_DEVICE_CLIENT_ID}&limit=1`);if(rows[0]){await remote(`houseos_sense_devices?id=eq.${rows[0].id}`,{method:"PATCH",body:JSON.stringify(body)});return rows[0]}return(await remote<RemoteDevice[]>("houseos_sense_devices",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify({...body,id:randomUUID()})}))[0];}
function sensePayload(row:TurnoverReadinessSubject,evaluation:TurnoverThreeSEvaluation){const projection={subjectKey:row.subjectKey,workId:row.workId,sourceRef:row.sourceRef,reservationRef:row.reservationRef,unitRef:row.unitRef,houseRoomId:row.houseRoomId,requirementId:row.requirementId,operatingDate:evaluation.operatingDate,state:row.state,workStatus:row.workStatus,verifiedAt:row.verifiedAt,verifiedBy:row.verifiedBy,evidenceIds:row.evidenceIds,deadline:row.deadline,dueState:row.dueState,reason:row.reason,sourceFreshness:evaluation.freshness,sourceComplete:evaluation.sourceComplete};return{...projection,projectionFingerprint:hash(projection),source:evaluation.source,sourceTimestamp:evaluation.sourceTimestamp,correlationRef:`${evaluation.operatingDate}:${row.sourceRef}`};}
async function writeSenseChanges(device:RemoteDevice,evaluation:TurnoverThreeSEvaluation){const previous=await remote<RemoteObservation[]>(`houseos_sense_observations?select=id,text_value,payload_json&device_id=eq.${device.id}&observation_type=eq.${TURNOVER_OBSERVATION_TYPE}&order=occurred_at.desc&limit=5000`),latest=new Map<string,RemoteObservation>();for(const row of previous){const key=String(row.payload_json?.subjectKey||"");if(key&&!latest.has(key))latest.set(key,row)}const writes=[] as Record<string,unknown>[];for(const subject of evaluation.subjects){const payload=sensePayload(subject,evaluation),prior=latest.get(subject.subjectKey);if(prior&&prior.text_value===subject.state&&prior.payload_json?.projectionFingerprint===payload.projectionFingerprint)continue;writes.push({id:deterministicUuid(`${subject.subjectKey}:${subject.state}:${prior?.id||"bootstrap"}:${payload.projectionFingerprint}`),device_id:device.id,property_id:PROPERTY_ID,occurred_at:evaluation.calculatedAt,observation_type:TURNOVER_OBSERVATION_TYPE,text_value:subject.state,confidence:null,payload_json:payload})}if(writes.length)await remote("houseos_sense_observations?on_conflict=id",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates"},body:JSON.stringify(writes)});return writes.length;}
async function upsertSignal(standard:RemoteStandard,evaluation:TurnoverThreeSEvaluation){const rows=await remote<RemoteSignal[]>(`houseos_signals?select=id,signal_key&property_id=eq.${PROPERTY_ID}&signal_key=eq.${TURNOVER_SIGNAL_KEY}&limit=1`),summary=`${evaluation.verifiedReady}/${evaluation.eligibleTurnovers} current turnover units are independently VERIFIED READY; ${evaluation.awaitingVerification} await verification; ${evaluation.blocked} blocked; ${evaluation.unknown} unknown.`,body={signal_key:TURNOVER_SIGNAL_KEY,property_id:PROPERTY_ID,detected_at:evaluation.calculatedAt,signal_type:evaluation.auditResult==="COMPLIANT"?"STANDARD_STRENGTH":"STANDARD_BREACH",polarity:evaluation.auditResult==="COMPLIANT"?"STRENGTH":evaluation.auditResult==="NON_COMPLIANT"?"RISK":"NEUTRAL",domain:"HOUSEKEEPING",title:"Turnover readiness",summary,severity:evaluation.blocked>0?"ATTENTION":evaluation.auditResult==="COMPLIANT"?"INFO":"WATCH",confidence:null,status:"ACTIVE",standard_id:standard.id,subject_type:"HOUSE",subject_id:`turnover:${evaluation.operatingDate}`,first_observed_at:evaluation.calculatedAt,last_observed_at:evaluation.calculatedAt,occurrence_count:1,evidence_json:evaluation.subjects.map(row=>({senseType:TURNOVER_OBSERVATION_TYPE,subjectKey:row.subjectKey,state:row.state,requirementId:row.requirementId})),source_json:[{source:evaluation.source,sourceTimestamp:evaluation.sourceTimestamp,freshness:evaluation.freshness,complete:evaluation.sourceComplete}],metrics_json:{operatingDate:evaluation.operatingDate,eligibleTurnovers:evaluation.eligibleTurnovers,cleaningRequired:evaluation.cleaningRequired,cleaningInProgress:evaluation.cleaningInProgress,awaitingVerification:evaluation.awaitingVerification,verifiedReady:evaluation.verifiedReady,blocked:evaluation.blocked,unknown:evaluation.unknown,readinessCoverage:evaluation.readinessCoverage,excludedHeldOrOccupied:evaluation.excludedHeldOrOccupied,completeness:evaluation.auditResult==="INCOMPLETE"?"INCOMPLETE":"COMPLETE",fingerprint:evaluation.fingerprint},resolution_json:{},resolved_at:null,updated_at:evaluation.calculatedAt};if(rows[0]){await remote(`houseos_signals?id=eq.${rows[0].id}`,{method:"PATCH",body:JSON.stringify({...body,first_observed_at:undefined})});return rows[0]}return(await remote<RemoteSignal[]>("houseos_signals",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify({...body,id:randomUUID()})}))[0];}
async function writeAudit(standard:RemoteStandard,signal:RemoteSignal,evaluation:TurnoverThreeSEvaluation){const prior=(await remote<RemoteEvent[]>(`houseos_operational_events?select=id,payload_json&property_id=eq.${PROPERTY_ID}&event_type=eq.STANDARD_AUDIT_RECORDED&entity_type=eq.STANDARD&entity_id=eq.${TURNOVER_STANDARD_KEY}&order=occurred_at.desc&limit=1`))[0];if(prior?.payload_json?.fingerprint===evaluation.fingerprint)return false;const payload={standardId:TURNOVER_STANDARD_KEY,standardVersion:1,standardStoreId:standard.id,signalId:signal.id,auditPopulation:evaluation.eligibleTurnovers,passedPopulation:evaluation.verifiedReady,failedPopulation:evaluation.eligibleTurnovers-evaluation.verifiedReady-evaluation.unknown,unknownPopulation:evaluation.unknown,result:evaluation.auditResult,source:evaluation.source,sourceTimestamp:evaluation.sourceTimestamp,freshness:evaluation.freshness,evidenceBasis:"CLOUDBEDS_TURNOVER_PLUS_HOUSE_OS_PHYSICAL_VERIFICATION",exceptionRequirementIds:evaluation.exceptionSubjects.map(row=>row.requirementId).filter(Boolean),exceptionSourceRefs:evaluation.exceptionSubjects.map(row=>row.sourceRef),exceptionUnitRefs:evaluation.exceptionSubjects.map(row=>row.unitRef),fingerprint:evaluation.fingerprint};await remote("houseos_operational_events?on_conflict=id",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates"},body:JSON.stringify({id:deterministicUuid(`turnover-audit-v1:${evaluation.fingerprint}`),occurred_at:evaluation.calculatedAt,property_id:PROPERTY_ID,event_type:"STANDARD_AUDIT_RECORDED",source:"SYSTEM",source_ref:`${TURNOVER_STANDARD_KEY}:v1`,entity_type:"STANDARD",entity_id:TURNOVER_STANDARD_KEY,actor:"SYSTEM · Turnover Three-S",correlation_id:evaluation.fingerprint,payload_json:payload})});return true;}
async function linkRequirements(standard:RemoteStandard,signal:RemoteSignal,evaluation:TurnoverThreeSEvaluation){let linked=0;for(const subject of evaluation.subjects){if(!subject.requirementId)continue;await remote(`houseos_requirements?id=eq.${subject.requirementId}`,{method:"PATCH",body:JSON.stringify({standard_id:standard.id,signal_id:signal.id})});linked++}return linked;}

export async function applyTurnoverThreeS(evaluation:TurnoverThreeSEvaluation){if(evaluation.subjects.some(row=>!row.requirementId))throw new Error("Canonical governed turnover Requirement linkage is incomplete; Three-S activation was not applied.");const standard=await ensureStandard(),device=await ensureDevice(evaluation),senseObservations=await writeSenseChanges(device,evaluation),signal=await upsertSignal(standard,evaluation),audit=await writeAudit(standard,signal,evaluation),requirementsLinked=await linkRequirements(standard,signal,evaluation);return{evaluation,standardId:standard.id,signalId:signal.id,requirementIds:evaluation.subjects.map(row=>row.requirementId).filter(Boolean),writes:{standard:1,device:1,senseObservations,signal:1,audit:audit?1:0,requirementsLinked}};}
export async function syncTurnoverThreeSIfActivated(queue?:CloudbedsWorkQueue){
 if(!await turnoverThreeSActivated())return null;
 const source=queue??await getCloudbedsOperationsQueue();
 const eligible=eligibleTurnovers(source),sourceRefs=eligible.map(cloudbedsRequirementSourceRef);
 const requirements=await listRequirementsBySourceRefs({propertyId:PROPERTY_ID,source:"CLOUDBEDS",sourceRefs,fresh:true});
 const missing=eligible.filter(item=>!governedRequirement(item,requirements));
 if(missing.length&&source.sourceFreshness==="LIVE"&&source.housekeepingAvailable===true){
  const [work,tools]=await Promise.all([getSharedDocument(cloudbedsWorkScope(source.date)),getSharedDocument("tools")]);
  await syncCloudbedsHousekeepingCandidates({items:missing,workState:normalizeCloudbedsWorkRecord(work?.state),tools:(tools?.state||{}) as Partial<ToolsState>,operatingDate:source.date,createMissingOnly:true,knownRequirements:requirements});
 }
 // Bypass a pre-creation coalesced read; physical verification may also have advanced.
 const [work,canonical]=await Promise.all([getSharedDocument(cloudbedsWorkScope(source.date)),listRequirementsBySourceRefs({propertyId:PROPERTY_ID,source:"CLOUDBEDS",sourceRefs,fresh:true})]);
 const governance=incompleteTurnoverGovernance(source,canonical);
 if(governance.issues.length)throw new TurnoverLinkageIncompleteError(governance);
 return applyTurnoverThreeS(evaluateTurnoverThreeS({queue:source,workState:normalizeCloudbedsWorkRecord(work?.state),requirements:canonical}));
}
export async function planTurnoverThreeS(force=false){const {evaluation}=await readCurrentTurnoverThreeS(force),standard=await currentStandard();return{mode:"DRY_RUN" as const,activated:Boolean(standard),safe:evaluation.sourceComplete&&!evaluation.subjects.some(row=>!row.requirementId),evaluation,proposed:{standard:standard?0:1,device:standard?0:1,senseObservations:evaluation.subjects.length,signal:1,audit:1,requirementsLinked:evaluation.subjects.filter(row=>row.requirementId).length},noAggregateRequirement:true,sourceTruthAxesRemainIndependent:true};}
