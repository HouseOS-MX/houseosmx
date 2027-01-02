import {measureActionPhase} from "@/server/action-timing";
import {DatabaseSync} from "node:sqlite";
import {randomUUID} from "node:crypto";
import {existsSync,mkdirSync,copyFileSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import type {Requirement} from "@/domain/requirement";
import {withRetry} from "@/server/retry";
import {attributedOperationalEvent,humanVerificationAttribution,isSystemAuthor} from './human-attribution-context';
import {C503,type C503Row} from '@/domain/c503-reconciliation';

export interface OperationalEvent{
  id:string;
  occurredAt:string;
  propertyId:string;
  eventType:string;
  source:string;
  sourceRef?:string;
  entityType:string;
  entityId:string;
  requirementId?:string;
  personId?:string;
  actor:string;
  correlationId?:string;
  payload:Record<string,unknown>;
}

// Read only the fields needed for the saved inspections report. A truncated
// history must never be published as a complete daily count.
export async function readBedInspectionEvents(from:string,until:string){
 const property='8335835769864192';
 const fields=['workId','roomID','houseRoomId','verifiedAt','verifier','acceptanceCriteria','acceptanceStandard','status'];
 const limit=500,rows:Record<string,unknown>[]=[];
 if(remoteConfig()){
  const select=fields.map(key=>key+':payload_json->'+key).join(',');
  for(let page=0;page<10;page++){
   const q=new URLSearchParams({select,property_id:'eq.'+property,event_type:'eq.TURNOVER_VERIFIED_READY',order:'occurred_at.asc,id.asc',limit:String(limit),offset:String(rows.length)});
   q.append('occurred_at','gte.'+from);
   q.append('occurred_at','lt.'+until);
   const batch=await remoteRequest<Record<string,unknown>[]>('houseos_operational_events?'+q);
   if(!Array.isArray(batch))throw Error('Inspection history unavailable');
   rows.push(...batch);
   if(batch.length<limit)return rows;
  }
  throw Error('Inspection history exceeds report limit');
 }
 const saved=localDb().prepare("SELECT payload_json FROM houseos_operational_events WHERE property_id=? AND event_type='TURNOVER_VERIFIED_READY' AND occurred_at>=? AND occurred_at<? ORDER BY occurred_at,id LIMIT 5000").all(property,from,until);
 if(saved.length===5000)throw Error('Inspection history exceeds report limit');
 return saved.map(row=>JSON.parse(String(row.payload_json)) as Record<string,unknown>);
}

// The learning report compares recorded rejections with later passes. Keep
// free text, reservation and actor fields out of this bounded projection.
export type InspectionDecision={at:string;kind:string;workId:string;unitId:string};
export async function readInspectionDecisions(from:string,until:string){
 const property='8335835769864192',limit=500;
 if(remoteConfig()){
  const rows:InspectionDecision[]=[];
  const select='at:occurred_at,kind:event_type,workId:payload_json->>workId,unitId:payload_json->>roomID';
  for(let page=0;page<10;page++){
   const q=new URLSearchParams({select,property_id:'eq.'+property,
    event_type:'in.(TURNOVER_VERIFICATION_REJECTED,TURNOVER_VERIFIED_READY)',
    order:'occurred_at.asc,id.asc',limit:String(limit),offset:String(rows.length)});
   q.append('occurred_at','gte.'+from);
   q.append('occurred_at','lt.'+until);
   const batch=await remoteRequest<InspectionDecision[]>('houseos_operational_events?'+q);
   if(!Array.isArray(batch))throw Error('Inspection decisions unavailable');
   rows.push(...batch);
   if(batch.length<limit)return rows;
  }
  throw Error('Inspection decisions exceed report limit');
 }
 const rows=localDb().prepare(`SELECT occurred_at AS at,event_type AS kind,
  json_extract(payload_json,'$.workId') AS workId,json_extract(payload_json,'$.roomID') AS unitId
  FROM houseos_operational_events WHERE property_id=?
  AND event_type IN ('TURNOVER_VERIFICATION_REJECTED','TURNOVER_VERIFIED_READY')
  AND occurred_at>=? AND occurred_at<? ORDER BY occurred_at,id LIMIT 5000`).all(property,from,until);
 if(rows.length===5000)throw Error('Inspection decisions exceed report limit');
 return rows as unknown as InspectionDecision[];
}

export async function firstPhysicalInspectionAt(propertyId:string):Promise<string|null>{
 if(propertyId!=='8335835769864192')throw Error('Invalid map property.');
 if(remoteConfig()){
  const rows=await remoteRequest<{occurred_at:string}[]>(`houseos_operational_events?select=occurred_at&property_id=eq.${propertyId}&event_type=eq.TURNOVER_VERIFIED_READY&order=occurred_at.asc&limit=1`);
  return rows[0]?.occurred_at??null;
 }
 const row=localDb().prepare("SELECT min(occurred_at) AS at FROM houseos_operational_events WHERE property_id=? AND event_type='TURNOVER_VERIFIED_READY'").get(propertyId) as {at:string|null};
 return row.at;
}

/** Latest physical decision for each candidate; a rejection supersedes an older pass. */
export async function latestMapInspectionReceipts(propertyId:string,unitIds:string[]){
 if(propertyId!=='8335835769864192'||unitIds.length>160||unitIds.some(id=>!(/^[a-zA-Z0-9_-]+$/).test(id)))throw Error('Invalid map history selection.');
 type Row=import('@/domain/house-inventory-map').MapInspectionProof&{kind:string};
 const pending=new Set(unitIds),passed:Row[]=[];
 while(pending.size){
  const ids=[...pending];
  let rows:Row[];
  if(remoteConfig()){
   const select='kind:event_type,propertyId:property_id,sourceRef:source_ref,workId:payload_json->>workId,unitId:payload_json->>roomID,reservationId:payload_json->>reservationID,requirementId:payload_json->>requirementId,verifiedAt:payload_json->>verifiedAt,roomMoveId:payload_json->>roomMoveId';
   rows=await remoteRequest<Row[]>(`houseos_operational_events?select=${encodeURIComponent(select)}&property_id=eq.${propertyId}&event_type=in.(TURNOVER_VERIFIED_READY,TURNOVER_VERIFICATION_REJECTED)&payload_json->>roomID=in.(${ids.join(',')})&order=occurred_at.desc,event_type.asc,id.desc&limit=160`);
  }else{
   const slots=ids.map(()=>'?').join(',');
   rows=localDb().prepare(`SELECT event_type AS kind,property_id AS propertyId,source_ref AS sourceRef,json_extract(payload_json,'$.workId') AS workId,json_extract(payload_json,'$.roomID') AS unitId,json_extract(payload_json,'$.reservationID') AS reservationId,json_extract(payload_json,'$.requirementId') AS requirementId,json_extract(payload_json,'$.verifiedAt') AS verifiedAt,json_extract(payload_json,'$.roomMoveId') AS roomMoveId FROM houseos_operational_events WHERE property_id=? AND event_type IN ('TURNOVER_VERIFIED_READY','TURNOVER_VERIFICATION_REJECTED') AND json_extract(payload_json,'$.roomID') IN (${slots}) ORDER BY occurred_at DESC,event_type ASC,id DESC LIMIT 160`).all(propertyId,...ids) as Row[];
  }
  for(const row of rows)if(pending.delete(row.unitId)&&row.kind==='TURNOVER_VERIFIED_READY')passed.push(row);
  if(rows.length<160)break;
  if(pending.size===ids.length)throw Error('Incomplete map history.');
 }
 return passed;
}

/** Fixed map-only audit projection. No actor, guest name, free text or whole payload. */
export async function readMapInspectionProofs(propertyId:string,date:string,workIds:string[]):Promise<import('@/domain/house-inventory-map').MapInspectionProof[]>{
 if(propertyId!=='8335835769864192'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date).toISOString().slice(0,10)!==date)throw Error('Invalid map proof scope.');
 const ids=[...new Set(workIds)];if(ids.length>160||ids.some(id=>!id.startsWith('turnover-'+date+'-')||!/^[a-zA-Z0-9_-]+$/.test(id)))throw Error('Invalid map proof selection.');
 if(!ids.length)return[];
 type Row={propertyId:string;workId:string;unitId:string;reservationId:string;sourceRef:string;requirementId:string;verifiedAt:string;roomMoveId:string|null};
 let rows:Row[];
 if(remoteConfig()){
  const select='propertyId:property_id,sourceRef:source_ref,workId:payload_json->>workId,unitId:payload_json->>roomID,reservationId:payload_json->>reservationID,requirementId:payload_json->>requirementId,verifiedAt:payload_json->>verifiedAt,roomMoveId:payload_json->>roomMoveId';
  rows=await remoteRequest<Row[]>(`houseos_operational_events?select=${encodeURIComponent(select)}&property_id=eq.${propertyId}&event_type=eq.TURNOVER_VERIFIED_READY&occurred_at=gte.${date}T00:00:00Z&payload_json->>workId=in.(${ids.map(id=>encodeURIComponent(id)).join(',')})&order=occurred_at.desc&limit=501`);
 }else{
  const placeholders=ids.map(()=>'?').join(',');
  rows=localDb().prepare(`SELECT property_id as propertyId,source_ref as sourceRef,json_extract(payload_json,'$.workId') as workId,json_extract(payload_json,'$.roomID') as unitId,json_extract(payload_json,'$.reservationID') as reservationId,json_extract(payload_json,'$.requirementId') as requirementId,json_extract(payload_json,'$.verifiedAt') as verifiedAt,json_extract(payload_json,'$.roomMoveId') as roomMoveId FROM houseos_operational_events WHERE property_id=? AND event_type='TURNOVER_VERIFIED_READY' AND occurred_at>=? AND json_extract(payload_json,'$.workId') IN (${placeholders}) ORDER BY occurred_at DESC LIMIT 501`).all(propertyId,date+'T00:00:00Z',...ids) as Row[];
 }
 if(!Array.isArray(rows)||rows.length>500)throw Error('Map inspection proof coverage incomplete.');
 return rows.filter(r=>r&&r.propertyId===propertyId&&ids.includes(r.workId)&&[r.unitId,r.reservationId,r.sourceRef,r.requirementId,r.verifiedAt].every(x=>typeof x==='string'&&x.length>0)&&Number.isFinite(Date.parse(r.verifiedAt))&&(r.roomMoveId===null||typeof r.roomMoveId==='string'));
}

type RequirementRow={
  id:string;requirement_key:string;property_id:string;source:string;source_ref:string;subject_type:string;subject_id:string;observation:string;required_outcome:string;priority:string;status:string;owner_function:string;assigned_person_id:string|null;deadline:string|null;room_id:string|null;guest_case_id:string|null;event_id:string|null;maintenance_id:string|null;related_requirement_ids:unknown;policy_json:unknown;evidence_ids:unknown;verification_json:unknown;created_at:string;updated_at:string;satisfied_at:string|null;
};
type EventRow={id:string;occurred_at:string;property_id:string;event_type:string;source:string;source_ref:string|null;entity_type:string;entity_id:string;requirement_id:string|null;person_id:string|null;actor:string;correlation_id:string|null;payload_json:unknown};

const globalBinding=globalThis as typeof globalThis&{__houseOsBindingDb?:DatabaseSync};
function localPath(){const configured=process.env.HOUSEOS_DB_PATH?.trim();if(configured)return configured;const dir=path.join(os.homedir(),".houseos");mkdirSync(dir,{recursive:true});const target=path.join(dir,"houseos.sqlite");const legacy=path.join(process.cwd(),"data","houseos.sqlite");if(!existsSync(target)&&existsSync(legacy)){for(const suffix of ["","-wal","-shm"]){const source=`${legacy}${suffix}`;if(existsSync(source))copyFileSync(source,`${target}${suffix}`);}}return target;}
function localDb(){if(globalBinding.__houseOsBindingDb)return globalBinding.__houseOsBindingDb;const db=new DatabaseSync(localPath());db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");db.exec(`
CREATE TABLE IF NOT EXISTS houseos_requirements(
 id TEXT PRIMARY KEY,requirement_key TEXT NOT NULL UNIQUE,property_id TEXT NOT NULL,source TEXT NOT NULL,source_ref TEXT NOT NULL,subject_type TEXT NOT NULL,subject_id TEXT NOT NULL,observation TEXT NOT NULL,required_outcome TEXT NOT NULL,priority TEXT NOT NULL,status TEXT NOT NULL,owner_function TEXT NOT NULL,assigned_person_id TEXT,deadline TEXT,room_id TEXT,guest_case_id TEXT,event_id TEXT,maintenance_id TEXT,related_requirement_ids TEXT NOT NULL DEFAULT '[]',policy_json TEXT NOT NULL,evidence_ids TEXT NOT NULL,verification_json TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,satisfied_at TEXT
);
CREATE TABLE IF NOT EXISTS houseos_operational_events(
 id TEXT PRIMARY KEY,occurred_at TEXT NOT NULL,property_id TEXT NOT NULL,event_type TEXT NOT NULL,source TEXT NOT NULL,source_ref TEXT,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL,requirement_id TEXT,person_id TEXT,actor TEXT NOT NULL,correlation_id TEXT,payload_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS houseos_requirements_property_status_idx ON houseos_requirements(property_id,status,updated_at DESC);
CREATE INDEX IF NOT EXISTS houseos_requirements_subject_idx ON houseos_requirements(subject_type,subject_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS houseos_operational_events_time_idx ON houseos_operational_events(occurred_at DESC);
CREATE INDEX IF NOT EXISTS houseos_operational_events_entity_idx ON houseos_operational_events(entity_type,entity_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS houseos_operational_events_requirement_idx ON houseos_operational_events(requirement_id,occurred_at DESC);
`);const columns=db.prepare("PRAGMA table_info(houseos_requirements)").all() as unknown as Array<{name:string}>;if(!columns.some(column=>column.name==="related_requirement_ids"))db.exec("ALTER TABLE houseos_requirements ADD COLUMN related_requirement_ids TEXT NOT NULL DEFAULT '[]'");globalBinding.__houseOsBindingDb=db;return db;}

function remoteConfig(){const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();const requireManaged=process.env.HOUSEOS_REQUIRE_MANAGED_DB==="true"||Boolean(process.env.VERCEL);if(Boolean(url)!==Boolean(key))throw new Error("Supabase production storage is partially configured.");if(!url&&!key&&requireManaged)throw new Error("Managed Supabase storage is required on this hosted House OS deployment.");return url&&key?{url,key,opaque:key.startsWith("sb_secret_")}:null;}
async function remoteRequest<T>(resource:string,init:RequestInit={}){const config=remoteConfig();if(!config)throw new Error("Managed database is not configured.");const headers:Record<string,string>={apikey:config.key,"content-type":"application/json"};if(!config.opaque)headers.Authorization=`Bearer ${config.key}`;const method=(init.method||"GET").toUpperCase();const run=async()=>{const response=await fetch(`${config.url}/rest/v1/${resource}`,{...init,cache:"no-store",headers:{...headers,...(init.headers||{})}});const text=await response.text();let data:unknown=null;try{data=text?JSON.parse(text):null}catch{data=text}if(!response.ok){const row=data&&typeof data==="object"&&!Array.isArray(data)?data as Record<string,unknown>:null;const detail=typeof row?.message==="string"?row.message:`Binding-store request failed (${response.status}).`;throw new Error(`${detail} Apply the latest database migrations on managed deployments.`);}return data as T;};return measureActionPhase(method==="GET"?"database_read":"database_write",()=>method==="GET"?withRetry(run,{attempts:3,baseDelayMs:120,maxDelayMs:900}):run());}

const json=<T>(value:unknown,fallback:T):T=>{if(value===null||value===undefined)return fallback;if(typeof value==="string"){try{return JSON.parse(value) as T}catch{return fallback}}return value as T;};

/** Server-only, managed contract. No SQLite reset fallback and no write retries. */
export async function previewCommissioningReset(actorId:string,propertyId:string,receiptId?:string){
 const q=new URLSearchParams({p_actor:actorId,p_property:propertyId,...(receiptId?{p_receipt:receiptId}:{})});
 return remoteRequest<import('@/domain/commissioning-reset').ResetPreview>(`rpc/houseos_preview_commissioning_reset?${q}`);
}
export async function commitCommissioningReset(actorId:string,propertyId:string,command:import('@/domain/commissioning-reset').ResetCommand){
 return remoteRequest<import('@/domain/commissioning-reset').ResetReceipt|{conflict:true;error:string}>('rpc/houseos_reset_commissioning_backlog',{method:'POST',body:JSON.stringify({p_actor:actorId,p_property:propertyId,p_request:command.requestId,p_token:command.previewToken,p_reason:command.reason})});
}
export async function previewCommissioningHistory(actorId:string,propertyId:string,receiptId?:string){
 const q=new URLSearchParams({p_actor:actorId,p_property:propertyId,...(receiptId?{p_receipt:receiptId}:{})});
 return remoteRequest<import('@/domain/commissioning-history').CommissioningHistoryPreview>(`rpc/houseos_preview_commissioning_history?${q}`,{signal:AbortSignal.timeout(15_000)});
}
export async function recordCommissioningHistory(actorId:string,propertyId:string,command:import('@/domain/commissioning-reset').ResetCommand){
 return remoteRequest<import('@/domain/commissioning-history').CommissioningHistoryReceipt|{conflict:true;error:string}>('rpc/houseos_record_commissioning_history',{method:'POST',signal:AbortSignal.timeout(15_000),body:JSON.stringify({p_actor:actorId,p_property:propertyId,p_request:command.requestId,p_token:command.previewToken,p_reason:command.reason})});
}

/** Selected-history preview is a read-only POST (bounded manifest, no URL IDs).
 * Commits are never automatically retried; recovery reads the original receipt. */
export async function previewSelectedAttention(actorId:string,propertyId:string,selection:import('@/domain/requirement-attention-history').AttentionSelection){
 return remoteRequest<import('@/domain/requirement-attention-history').AttentionHistoryPreview>('rpc/houseos_preview_selected_attention',{method:'POST',signal:AbortSignal.timeout(15_000),body:JSON.stringify({p_actor:actorId,p_property:propertyId,p_selection:selection})});
}
export async function recordSelectedAttention(actorId:string,propertyId:string,command:import('@/domain/requirement-attention-history').AttentionHistoryCommand){
 return remoteRequest<import('@/domain/requirement-attention-history').AttentionHistoryReceipt|{conflict:true;error:string}>('rpc/houseos_record_selected_attention',{method:'POST',signal:AbortSignal.timeout(15_000),body:JSON.stringify({p_actor:actorId,p_property:propertyId,p_selection:command.selection,p_request:command.requestId,p_token:command.previewToken,p_reason:command.reason})});
}
export async function readSelectedAttentionReceipt(actorId:string,propertyId:string,requestId:string){
 const q=new URLSearchParams({p_actor:actorId,p_property:propertyId,p_request:requestId});
 return remoteRequest<{receipt:import('@/domain/requirement-attention-history').AttentionHistoryReceipt|null}>(`rpc/houseos_read_selected_attention_receipt?${q}`,{signal:AbortSignal.timeout(15_000)});
}

/** Explicit Owner review only. Never called while Overview opens; POSTs have no
 * automatic replay. Request recovery reads the original immutable receipt. */
export async function readOwnerAttentionVersions(actorId:string,propertyId:string,ids:string[]){
 return remoteRequest<import('./owner-attention-review').OwnerAttentionSnapshot>('rpc/houseos_owner_attention_versions',{method:'POST',signal:AbortSignal.timeout(15_000),body:JSON.stringify({p_actor:actorId,p_property:propertyId,p_ids:ids})});
}
export async function previewOwnerAttention(actorId:string,propertyId:string,versions:import('@/domain/owner-attention-review').OwnerAttentionVersion[],reason:string){
 return remoteRequest<import('@/domain/owner-attention-review').OwnerAttentionPreview>('rpc/houseos_preview_owner_attention',{method:'POST',signal:AbortSignal.timeout(15_000),body:JSON.stringify({p_actor:actorId,p_property:propertyId,p_versions:versions,p_reason:reason})});
}
export async function recordOwnerAttention(actorId:string,propertyId:string,command:import('@/domain/owner-attention-review').OwnerAttentionCommand){
 return remoteRequest<import('@/domain/owner-attention-review').OwnerAttentionReceipt|{conflict:true;notCommitted:true;requestId:string;error:string}>('rpc/houseos_record_owner_attention',{method:'POST',signal:AbortSignal.timeout(15_000),body:JSON.stringify({p_actor:actorId,p_property:propertyId,p_versions:command.versions,p_request:command.requestId,p_token:command.previewToken,p_reason:command.reason})});
}
export async function readOwnerAttentionReceipt(actorId:string,propertyId:string,requestId:string){
 const q=new URLSearchParams({p_actor:actorId,p_property:propertyId,p_request:requestId});
 return remoteRequest<{receipt:import('@/domain/owner-attention-review').OwnerAttentionReceipt|null}>(`rpc/houseos_read_owner_attention_receipt?${q}`,{signal:AbortSignal.timeout(15_000)});
}
type CommissioningBaselineProof={schemaVersion:1;propertyId:string;proofs:Array<{id:string;updatedAt:string;controlUpdatedAt:string|null}>};
let inFlightBaselineProof:Promise<CommissioningBaselineProof>|undefined;
/** Same fixed property/backend as the existing reader. Share only overlapping
 * work, including its existing retries. Every later read goes back to storage;
 * each consumer still validates its own Requirement/control timestamps. */
export async function readCommissioningBaselineProof(){
 const request=inFlightBaselineProof??remoteRequest<CommissioningBaselineProof>(`rpc/houseos_current_commissioning_baseline?p_property=${encodeURIComponent('8335835769864192')}`);
 inFlightBaselineProof=request;
 try{return structuredClone(await request)}finally{if(inFlightBaselineProof===request)inFlightBaselineProof=undefined;}
}
function requirementFromRow(row:RequirementRow):Requirement{return{id:row.id,key:row.requirement_key,propertyId:row.property_id,source:row.source as Requirement["source"],sourceRef:row.source_ref,subjectType:row.subject_type as Requirement["subjectType"],subjectId:row.subject_id,observation:row.observation,requiredOutcome:row.required_outcome,priority:row.priority as Requirement["priority"],status:row.status as Requirement["status"],ownerFunction:row.owner_function,assignedPersonId:row.assigned_person_id||undefined,deadline:row.deadline||undefined,roomId:row.room_id||undefined,guestCaseId:row.guest_case_id||undefined,eventId:row.event_id||undefined,maintenanceId:row.maintenance_id||undefined,relatedRequirementIds:json(row.related_requirement_ids,[]),policy:json(row.policy_json,{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"NONE",escalationPolicy:[]}),evidenceIds:json(row.evidence_ids,[]),verification:json(row.verification_json,undefined),createdAt:row.created_at,updatedAt:row.updated_at,satisfiedAt:row.satisfied_at||undefined};}
function requirementRow(r:Requirement){return{id:r.id,requirement_key:r.key,property_id:r.propertyId,source:r.source,source_ref:r.sourceRef,subject_type:r.subjectType,subject_id:r.subjectId,observation:r.observation,required_outcome:r.requiredOutcome,priority:r.priority,status:r.status,owner_function:r.ownerFunction,assigned_person_id:r.assignedPersonId||null,deadline:r.deadline||null,room_id:r.roomId||null,guest_case_id:r.guestCaseId||null,event_id:r.eventId||null,maintenance_id:r.maintenanceId||null,related_requirement_ids:r.relatedRequirementIds||[],policy_json:r.policy,evidence_ids:r.evidenceIds,verification_json:r.verification||null,created_at:r.createdAt,updated_at:r.updatedAt,satisfied_at:r.satisfiedAt||null};}

export async function getRequirementByKey(key:string){const remote=remoteConfig();if(remote){const rows=await remoteRequest<RequirementRow[]>(`houseos_requirements?select=*&requirement_key=eq.${encodeURIComponent(key)}&limit=1`);return rows[0]?requirementFromRow(rows[0]):null;}const row=localDb().prepare("SELECT * FROM houseos_requirements WHERE requirement_key=? LIMIT 1").get(key) as RequirementRow|undefined;return row?requirementFromRow(row):null;}
export async function getRequirementById(id:string){const remote=remoteConfig();if(remote){const rows=await remoteRequest<RequirementRow[]>(`houseos_requirements?select=*&id=eq.${encodeURIComponent(id)}&limit=1`);return rows[0]?requirementFromRow(rows[0]):null;}const row=localDb().prepare("SELECT * FROM houseos_requirements WHERE id=? LIMIT 1").get(id) as RequirementRow|undefined;return row?requirementFromRow(row):null;}

/** Complete raw row preserves all retained/graph columns in the fixed CAS. */
export async function readC503OriginalRequirementRow(){
 if(!remoteConfig())throw new Error('Managed C503 transaction required.');
 const rows=await remoteRequest<C503Row[]>(`houseos_requirements?select=*&id=eq.${C503.requirementId}&property_id=eq.${C503.propertyId}&limit=1`);
 return rows[0]||null;
}
export async function commitC503OriginalRequirement(input:{expected:C503Row;actor:Record<string,unknown>;reason:string;evidence:Record<string,unknown>}){
 if(!remoteConfig())throw new Error('Managed C503 transaction required.');
 return remoteRequest<{alreadyApplied:boolean;requirement:C503Row;receiptId:string}>('rpc/houseos_reconcile_c503_original',{method:'POST',body:JSON.stringify({p_expected:input.expected,p_actor:input.actor,p_reason:input.reason,p_source:input.evidence})});
}

/** Establish backing without updating a row another reconciler/operator owns. */
export async function createRequirementIfAbsent(requirement:Requirement){
 if(requirement.currentDemand)throw new Error("Current-demand projections cannot be persisted as retained Requirement truth.");
 const row=requirementRow(requirement);let created=false;
 if(remoteConfig()){
  const rows=await remoteRequest<RequirementRow[]>("houseos_requirements?on_conflict=requirement_key",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=representation"},body:JSON.stringify(row)});
  if(rows[0])return{requirement:requirementFromRow(rows[0]),created:true};
 }else{
  const columns=Object.keys(row),values=Object.values(row).map(value=>value!==null&&typeof value==='object'?JSON.stringify(value):value);
  created=localDb().prepare(`INSERT INTO houseos_requirements(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')}) ON CONFLICT(requirement_key) DO NOTHING`).run(...values).changes>0;
 }
 const canonical=await getRequirementByKey(requirement.key);
 if(!canonical)throw new Error("Canonical Requirement creation could not be confirmed.");
 return{requirement:canonical,created};
}

// Guest-case projections carry the canonical lifecycle version. Conditional writes
// prevent a slower reconciler from restoring an older resolved classification.
async function upsertGuestRequirement(requirement:Requirement,row:RequirementRow){
 const path=`houseos_requirements?requirement_key=eq.${encodeURIComponent(requirement.key)}`;
 for(let attempt=0;attempt<5;attempt++){
  const rows=await remoteRequest<RequirementRow[]>(`${path}&select=*`),existing=rows[0];
  if(!existing){const inserted=await remoteRequest<RequirementRow[]>("houseos_requirements?on_conflict=requirement_key",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=representation"},body:JSON.stringify(row)});if(inserted[0])return requirementFromRow(inserted[0]);continue;}
  const policy=json<Requirement["policy"]>(existing.policy_json,requirement.policy);
  if((policy.guestCaseVersion??0)>(requirement.policy.guestCaseVersion??0))return requirementFromRow(existing);
  const updated=await remoteRequest<RequirementRow[]>(`${path}&updated_at=eq.${encodeURIComponent(existing.updated_at)}&policy_json=eq.${encodeURIComponent(JSON.stringify(policy))}`,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({...row,id:existing.id,created_at:existing.created_at})});
  if(updated[0])return requirementFromRow(updated[0]);
 }
 throw new Error("Guest Requirement changed during reconciliation. Refresh to confirm current truth.");
}
export async function upsertRequirement(requirement:Requirement){if(requirement.currentDemand)throw new Error("Current-demand projections cannot be persisted as retained Requirement truth.");const row=requirementRow(requirement);if(remoteConfig()){
 if(requirement.source==="GUEST"&&requirement.subjectType==="GUEST_CASE")return upsertGuestRequirement(requirement,row);const rows=await remoteRequest<RequirementRow[]>("houseos_requirements?on_conflict=requirement_key",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify(row)});return requirementFromRow(rows[0]);}const db=localDb();db.prepare(`INSERT INTO houseos_requirements(id,requirement_key,property_id,source,source_ref,subject_type,subject_id,observation,required_outcome,priority,status,owner_function,assigned_person_id,deadline,room_id,guest_case_id,event_id,maintenance_id,related_requirement_ids,policy_json,evidence_ids,verification_json,created_at,updated_at,satisfied_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(requirement_key) DO UPDATE SET observation=excluded.observation,required_outcome=excluded.required_outcome,priority=excluded.priority,status=excluded.status,owner_function=excluded.owner_function,assigned_person_id=excluded.assigned_person_id,deadline=excluded.deadline,room_id=excluded.room_id,guest_case_id=excluded.guest_case_id,event_id=excluded.event_id,maintenance_id=excluded.maintenance_id,related_requirement_ids=excluded.related_requirement_ids,policy_json=excluded.policy_json,evidence_ids=excluded.evidence_ids,verification_json=excluded.verification_json,updated_at=excluded.updated_at,satisfied_at=excluded.satisfied_at WHERE excluded.source!='GUEST' OR excluded.subject_type!='GUEST_CASE' OR COALESCE(json_extract(excluded.policy_json,'$.guestCaseVersion'),0)>=COALESCE(json_extract(houseos_requirements.policy_json,'$.guestCaseVersion'),0)`).run(row.id,row.requirement_key,row.property_id,row.source,row.source_ref,row.subject_type,row.subject_id,row.observation,row.required_outcome,row.priority,row.status,row.owner_function,row.assigned_person_id,row.deadline,row.room_id,row.guest_case_id,row.event_id,row.maintenance_id,JSON.stringify(row.related_requirement_ids),JSON.stringify(row.policy_json),JSON.stringify(row.evidence_ids),row.verification_json?JSON.stringify(row.verification_json):null,row.created_at,row.updated_at,row.satisfied_at);return (await getRequirementByKey(requirement.key))!;}

export async function listRequirements(input:{propertyId?:string;eventId?:string;activeOnly?:boolean;limit?:number}={}){const limit=Math.max(1,Math.min(1000,input.limit??500));if(remoteConfig()){const filters=["select=*",input.propertyId?`property_id=eq.${encodeURIComponent(input.propertyId)}`:"",input.eventId?`event_id=eq.${encodeURIComponent(input.eventId)}`:"",input.activeOnly?"status=not.in.(VERIFIED,CANCELLED,SUPERSEDED)":"","order=updated_at.desc",`limit=${limit}`].filter(Boolean).join("&");return (await remoteRequest<RequirementRow[]>(`houseos_requirements?${filters}`)).map(requirementFromRow);}const where:string[]=[];const args:string[]=[];if(input.propertyId){where.push("property_id=?");args.push(input.propertyId)}if(input.eventId){where.push("event_id=?");args.push(input.eventId)}if(input.activeOnly)where.push("status NOT IN ('VERIFIED','CANCELLED','SUPERSEDED')");const sql=`SELECT * FROM houseos_requirements${where.length?` WHERE ${where.join(" AND ")}`:""} ORDER BY updated_at DESC LIMIT ${limit}`;return (localDb().prepare(sql).all(...args) as unknown as RequirementRow[]).map(requirementFromRow);}

export class RequirementPopulationIncompleteError extends Error{
 constructor(public readonly loadedCount:number,public readonly failedPage:number,message="Canonical Requirement population is incomplete."){super(message);this.name="RequirementPopulationIncompleteError";}
}

type CompleteRequirementInput={propertyId?:string;eventId?:string;activeOnly?:boolean;source?:Requirement['source'];operationalOnly?:boolean;sourceRefs?:string[];linkedGuestCaseId?:string;linkedGuestCaseIds?:string[];fresh?:boolean};
export type DashboardCandidates={rows:Requirement[];routine:[string,string,string|null,string][];day:string;operational:boolean};
const DASHBOARD_PROPERTY='8335835769864192';
/** A single database snapshot instead of paging through previous service days.
 * Never use this projection as an actionable list or write before-image. */
const pendingDashboards=new Map<string,Promise<DashboardCandidates|Requirement[]>>();
export async function readDashboardCandidates(day:string,operational:boolean){
 const key=JSON.stringify([DASHBOARD_PROPERTY,day,operational]);
 const pending=pendingDashboards.get(key);
 if(pending)return pending;
 const read=loadDashboardCandidates(day,operational);
 pendingDashboards.set(key,read);
 try{return await read}finally{pendingDashboards.delete(key)}
}
async function loadDashboardCandidates(day:string,operational:boolean):Promise<DashboardCandidates|Requirement[]>{
 const complete=()=>listAllRequirements({propertyId:DASHBOARD_PROPERTY,activeOnly:true,operationalOnly:operational});
 if(!remoteConfig())return complete();
 const result=await remoteRequest<{version:number;day:string;operational:boolean;total:number;rows:RequirementRow[];routine:DashboardCandidates['routine']}>(
  'rpc/houseos_dashboard_requirements_v1?'+new URLSearchParams({p_day:day,p_operational:String(operational)})
 ).catch(()=>null);
 // Old preview databases can still use the original complete paginated read.
 if(!result||result.version!==1||result.day!==day||result.operational!==operational||!Array.isArray(result.rows)
  ||!Array.isArray(result.routine)||result.rows.length+result.routine.length!==result.total)return complete();
 const seen=new Set<string>();
 for(const row of result.rows){
  if(!row?.id||row.property_id!==DASHBOARD_PROPERTY||seen.has(row.id))return complete();
  seen.add(row.id);
 }
 for(const item of result.routine){
  if(!Array.isArray(item)||item.length!==4||typeof item[0]!=='string'||!item[0]||seen.has(item[0])||typeof item[1]!=='string'
   ||item[2]!==null&&typeof item[2]!=='string'||typeof item[3]!=='string'||!Number.isFinite(Date.parse(item[3])))return complete();
  seen.add(item[0]);
 }
 return {rows:result.rows.map(requirementFromRow),routine:result.routine,day,operational};
}

const operationalSources=['CLOUDBEDS','HOUSEKEEPING','MAINTENANCE','EVENT','GUEST'] as const;
const completeRequirementReads=new Map<string,Promise<Requirement[]>>();
const COMPLETE_REQUIREMENT_PAGE_SIZE=500;
const COMPLETE_REQUIREMENT_MAX_PAGES=200;

/** Complete canonical read for counts, reconciliation, lifecycle and policy decisions.
 * Uses an immutable unique cursor so updates cannot move rows between pages. */
export async function listAllRequirements(input:CompleteRequirementInput={}){
 const refs=input.sourceRefs?[...new Set(input.sourceRefs)].sort():undefined;
 const caseIds=input.linkedGuestCaseIds?[...new Set(input.linkedGuestCaseIds)].sort():undefined;
 if(refs?.length===0||caseIds?.length===0)return[];
 if(caseIds&&(caseIds.length>30||input.linkedGuestCaseId!==undefined))throw new RequirementPopulationIncompleteError(0,1,'Scoped guest-case lookup is ambiguous or exceeds its batch bound.');
 if(refs&&refs.length>80)throw new RequirementPopulationIncompleteError(0,1,'Scoped Requirement read exceeds its source-reference bound.');
 const key=JSON.stringify({propertyId:input.propertyId||"",eventId:input.eventId||"",activeOnly:Boolean(input.activeOnly),source:input.source||'',operationalOnly:Boolean(input.operationalOnly),sourceRefs:refs,linkedGuestCaseId:input.linkedGuestCaseId,caseIds}),pending=completeRequirementReads.get(key);
 if(pending&&!input.fresh)return pending;
 const read=(async()=>{
  if(remoteConfig()){
   const literal=JSON.stringify(input.linkedGuestCaseId);
   const set=caseIds?.map(value=>JSON.stringify(value)).join(',');
   const linked=set?'or='+encodeURIComponent('(source_ref.in.('+set+'),guest_case_id.in.('+set+'))'):input.linkedGuestCaseId!==undefined?'or='+encodeURIComponent('(source_ref.eq.'+literal+',guest_case_id.eq.'+literal+')'):'';
   const rows:Requirement[]=[],seen=new Set<string>();let cursor="";
   for(let pageNumber=1;pageNumber<=COMPLETE_REQUIREMENT_MAX_PAGES;pageNumber++){
    const filters=["select=*",input.propertyId?`property_id=eq.${encodeURIComponent(input.propertyId)}`:"",input.eventId?`event_id=eq.${encodeURIComponent(input.eventId)}`:"",input.activeOnly?"status=not.in.(VERIFIED,CANCELLED,SUPERSEDED)":"",input.source?`source=eq.${encodeURIComponent(input.source)}`:'',refs?`source_ref=in.${encodeURIComponent('('+refs.map(ref=>JSON.stringify(ref)).join(',')+')')}`:'',linked,cursor?`id=gt.${encodeURIComponent(cursor)}`:"","order=id.asc",`limit=${COMPLETE_REQUIREMENT_PAGE_SIZE}`].filter(Boolean).join("&");
    let page:Requirement[];
    const scope=input.operationalOnly?'&source=in.('+operationalSources.join(',')+')':'';
    try{page=(await remoteRequest<RequirementRow[]>(`houseos_requirements?${filters}${scope}`)).map(requirementFromRow);}
    catch(error){throw new RequirementPopulationIncompleteError(rows.length,pageNumber,error instanceof Error?`Canonical Requirement population is incomplete: ${error.message}`:"Canonical Requirement population is incomplete.");}
    for(const requirement of page){if(seen.has(requirement.id)||cursor&&requirement.id<=cursor)throw new RequirementPopulationIncompleteError(rows.length,pageNumber,"Canonical Requirement pagination returned a duplicate or unstable cursor.");seen.add(requirement.id);rows.push(requirement);}
    if(page.length<COMPLETE_REQUIREMENT_PAGE_SIZE)return rows;
    cursor=page.at(-1)?.id||"";if(!cursor)throw new RequirementPopulationIncompleteError(rows.length,pageNumber,"Canonical Requirement pagination did not advance.");
   }
   throw new RequirementPopulationIncompleteError(rows.length,COMPLETE_REQUIREMENT_MAX_PAGES+1,"Canonical Requirement population exceeded the pagination safety maximum.");
  }
  const where:string[]=[];const args:string[]=[];
  if(input.operationalOnly){where.push('source IN ('+operationalSources.map(()=>'?').join(',')+')');args.push(...operationalSources)}
  if(input.propertyId){where.push("property_id=?");args.push(input.propertyId)}if(input.eventId){where.push("event_id=?");args.push(input.eventId)}if(input.activeOnly)where.push("status NOT IN ('VERIFIED','CANCELLED','SUPERSEDED')");if(input.source){where.push('source=?');args.push(input.source)}if(refs){where.push(`source_ref IN (${refs.map(()=>'?').join(',')})`);args.push(...refs)}if(input.linkedGuestCaseId!==undefined){where.push('(source_ref=? OR guest_case_id=?)');args.push(input.linkedGuestCaseId,input.linkedGuestCaseId)}if(caseIds){const slots=caseIds.map(()=>'?').join(',');where.push(`(source_ref IN (${slots}) OR guest_case_id IN (${slots}))`);args.push(...caseIds,...caseIds)}return(localDb().prepare(`SELECT * FROM houseos_requirements${where.length?` WHERE ${where.join(" AND ")}`:""} ORDER BY id ASC`).all(...args) as unknown as RequirementRow[]).map(requirementFromRow);
 })();
 if(input.fresh)return read;
 completeRequirementReads.set(key,read);try{return await read}finally{if(completeRequirementReads.get(key)===read)completeRequirementReads.delete(key)}
}

/** Complete, bounded batches; never return a partial population after a failed batch. */
export async function listRequirementsBySourceRefs(input:CompleteRequirementInput&{sourceRefs:string[]}){
 const refs=[...new Set(input.sourceRefs)].sort(),rows:Requirement[]=[],seen=new Set<string>();
 for(let offset=0;offset<refs.length;offset+=80){
  const batch=await listAllRequirements({...input,sourceRefs:refs.slice(offset,offset+80)});
  for(const row of batch){if(seen.has(row.id))throw new RequirementPopulationIncompleteError(rows.length,offset/80+1,"Canonical Requirement batches returned a duplicate identity.");seen.add(row.id);rows.push(row);}
 }
 return rows;
}

export async function appendOperationalEvent(input:Parameters<typeof appendOperationalEventUntimed>[0]){return measureActionPhase("event_audit",async()=>appendOperationalEventUntimed(await attributedOperationalEvent(input)));}
/** Immutable event ID makes a creation follow-up safe after a lost response. */
export async function appendOperationalEventOnce(input:Parameters<typeof appendOperationalEventUntimed>[0]&{id:string},identity:'creation'|'new-operation'|'replayed-operation'='creation'){
 const event=await attributedOperationalEvent(input);
 const existing=async()=>{
  let row:EventRow|undefined;
  if(identity!=='creation'){
   row=remoteConfig()?(await remoteRequest<EventRow[]>(`houseos_operational_events?select=*&id=eq.${encodeURIComponent(event.id)}&limit=1`))[0]
    :localDb().prepare('SELECT * FROM houseos_operational_events WHERE id=?').get(event.id) as EventRow|undefined;
  }else{
   row=remoteConfig()?(await remoteRequest<EventRow[]>(`houseos_operational_events?select=*&property_id=eq.${encodeURIComponent(event.propertyId)}&event_type=eq.${encodeURIComponent(event.eventType)}&entity_type=eq.${encodeURIComponent(event.entityType)}&entity_id=eq.${encodeURIComponent(event.entityId)}&source=eq.${encodeURIComponent(event.source)}&limit=1`))[0]:localDb().prepare('SELECT * FROM houseos_operational_events WHERE property_id=? AND event_type=? AND entity_type=? AND entity_id=? AND source=? LIMIT 1').get(event.propertyId,event.eventType,event.entityType,event.entityId,event.source) as EventRow|undefined;
  }
  if(!row)return null;
  const saved=eventFromRow(row);
  if(identity!=='creation'&&(saved.id!==event.id||saved.personId!==event.personId||saved.payload.operationId!==event.payload.operationId))throw new Error('Audit operation conflicts with the saved case action.');
  if(row.property_id!==event.propertyId||row.event_type!==event.eventType||row.entity_type!==event.entityType||row.entity_id!==event.entityId||row.source!==event.source)throw new Error('Creation audit identity conflicts with the saved case.');
  return saved;
 };
 if(identity!=='new-operation'){const prior=await existing();if(prior)return prior;}
 try{return await appendOperationalEventUntimed(event)}catch(error){const committed=await existing();if(committed)return committed;throw error;}
}
async function appendOperationalEventUntimed(input:Omit<OperationalEvent,"id"|"occurredAt">&{id?:string;occurredAt?:string}){const event:OperationalEvent={id:input.id||randomUUID(),occurredAt:input.occurredAt||new Date().toISOString(),propertyId:input.propertyId,eventType:input.eventType,source:input.source,sourceRef:input.sourceRef,entityType:input.entityType,entityId:input.entityId,requirementId:input.requirementId,personId:input.personId,actor:input.actor,correlationId:input.correlationId,payload:input.payload};const row={id:event.id,occurred_at:event.occurredAt,property_id:event.propertyId,event_type:event.eventType,source:event.source,source_ref:event.sourceRef||null,entity_type:event.entityType,entity_id:event.entityId,requirement_id:event.requirementId||null,person_id:event.personId||null,actor:event.actor,correlation_id:event.correlationId||null,payload_json:event.payload};if(remoteConfig()){await remoteRequest("houseos_operational_events",{method:"POST",body:JSON.stringify(row)});return event;}localDb().prepare("INSERT INTO houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,person_id,actor,correlation_id,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run(row.id,row.occurred_at,row.property_id,row.event_type,row.source,row.source_ref,row.entity_type,row.entity_id,row.requirement_id,row.person_id,row.actor,row.correlation_id,JSON.stringify(row.payload_json));return event;}

export async function terminalizeRequirements(requirements:Requirement[],input:{closedAt:string;verifiedBy:string;reason:string}){
 if(!requirements.length)return[] as Requirement[];
 const verification={result:"VERIFIED" as const,verifiedAt:input.closedAt,verifiedBy:input.verifiedBy,reason:input.reason,...(isSystemAuthor(input.verifiedBy)?{}:await humanVerificationAttribution())};
 if(remoteConfig()){
  const updated:Requirement[]=[];
  for(let index=0;index<requirements.length;index+=100){
   const batch=requirements.slice(index,index+100),ids=batch.map(row=>row.id).join(",");
   const rows=await remoteRequest<RequirementRow[]>(`houseos_requirements?id=in.(${ids})&status=not.in.(VERIFIED,CANCELLED,SUPERSEDED)`,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({status:"VERIFIED",verification_json:verification,updated_at:input.closedAt,satisfied_at:input.closedAt})});
   updated.push(...rows.map(requirementFromRow));
  }
  return updated;
 }
 const db=localDb(),update=db.prepare("UPDATE houseos_requirements SET status='VERIFIED',verification_json=?,updated_at=?,satisfied_at=? WHERE id=? AND status NOT IN ('VERIFIED','CANCELLED','SUPERSEDED')");
 db.exec("BEGIN IMMEDIATE");try{for(const row of requirements)update.run(JSON.stringify(verification),input.closedAt,input.closedAt,row.id);db.exec("COMMIT")}catch(error){db.exec("ROLLBACK");throw error}
 return requirements.map(row=>({...row,status:"VERIFIED" as const,verification,updatedAt:input.closedAt,satisfiedAt:input.closedAt}));
}


/** Retire only the unchanged room-move row; concurrent verification/evidence wins. */
export async function supersedeRoomMoveRequirementIfUnchanged(expected:Requirement,relatedRequirementIds:string[]){
 if(expected.source!=="CLOUDBEDS"||["VERIFIED","CANCELLED","SUPERSEDED"].includes(expected.status))return null;
 const updatedAt=new Date().toISOString();
 if(remoteConfig()){
  const filters="id=eq."+encodeURIComponent(expected.id)+"&property_id=eq."+encodeURIComponent(expected.propertyId)+"&status=eq."+expected.status+"&updated_at=eq."+encodeURIComponent(expected.updatedAt);
  const rows=await remoteRequest<RequirementRow[]>("houseos_requirements?"+filters,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({status:"SUPERSEDED",related_requirement_ids:relatedRequirementIds,updated_at:updatedAt})});
  return rows[0]?requirementFromRow(rows[0]):null;
 }
 const changed=localDb().prepare("UPDATE houseos_requirements SET status='SUPERSEDED',related_requirement_ids=?,updated_at=? WHERE id=? AND property_id=? AND status=? AND updated_at=?").run(JSON.stringify(relatedRequirementIds),updatedAt,expected.id,expected.propertyId,expected.status,expected.updatedAt).changes;
 return changed?getRequirementById(expected.id):null;
}

export async function supersedeRequirements(requirements:Requirement[],input:{terminalizedAt:string}){
 if(!requirements.length)return[] as Requirement[];
 if(remoteConfig()){
  const updated:Requirement[]=[];
  for(let index=0;index<requirements.length;index+=100){
   const batch=requirements.slice(index,index+100),ids=batch.map(row=>row.id).join(",");
   const rows=await remoteRequest<RequirementRow[]>(`houseos_requirements?id=in.(${ids})&status=not.in.(VERIFIED,CANCELLED,SUPERSEDED)`,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({status:"SUPERSEDED",updated_at:input.terminalizedAt})});
   updated.push(...rows.map(requirementFromRow));
  }
  return updated;
 }
 const db=localDb(),update=db.prepare("UPDATE houseos_requirements SET status='SUPERSEDED',updated_at=? WHERE id=? AND status NOT IN ('VERIFIED','CANCELLED','SUPERSEDED')");
 db.exec("BEGIN IMMEDIATE");try{for(const row of requirements)update.run(input.terminalizedAt,row.id);db.exec("COMMIT")}catch(error){db.exec("ROLLBACK");throw error}
 return requirements.map(row=>({...row,status:"SUPERSEDED" as const,updatedAt:input.terminalizedAt}));
}

export async function appendOperationalEvents(inputs:Array<Omit<OperationalEvent,"id"|"occurredAt">&{id?:string;occurredAt?:string}>){
 inputs=await Promise.all(inputs.map(input=>attributedOperationalEvent(input)));
 const events=inputs.map(input=>({id:input.id||randomUUID(),occurredAt:input.occurredAt||new Date().toISOString(),propertyId:input.propertyId,eventType:input.eventType,source:input.source,sourceRef:input.sourceRef,entityType:input.entityType,entityId:input.entityId,requirementId:input.requirementId,personId:input.personId,actor:input.actor,correlationId:input.correlationId,payload:input.payload} satisfies OperationalEvent));
 if(!events.length)return events;
 const rows=events.map(event=>({id:event.id,occurred_at:event.occurredAt,property_id:event.propertyId,event_type:event.eventType,source:event.source,source_ref:event.sourceRef||null,entity_type:event.entityType,entity_id:event.entityId,requirement_id:event.requirementId||null,person_id:event.personId||null,actor:event.actor,correlation_id:event.correlationId||null,payload_json:event.payload}));
 if(remoteConfig()){for(let index=0;index<rows.length;index+=250)await remoteRequest("houseos_operational_events",{method:"POST",body:JSON.stringify(rows.slice(index,index+250))});return events;}
 const db=localDb(),insert=db.prepare("INSERT INTO houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,person_id,actor,correlation_id,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");db.exec("BEGIN IMMEDIATE");try{for(const row of rows)insert.run(row.id,row.occurred_at,row.property_id,row.event_type,row.source,row.source_ref,row.entity_type,row.entity_id,row.requirement_id,row.person_id,row.actor,row.correlation_id,JSON.stringify(row.payload_json));db.exec("COMMIT")}catch(error){db.exec("ROLLBACK");throw error}return events;
}

function eventFromRow(row:EventRow):OperationalEvent{return{id:row.id,occurredAt:row.occurred_at,propertyId:row.property_id,eventType:row.event_type,source:row.source,sourceRef:row.source_ref||undefined,entityType:row.entity_type,entityId:row.entity_id,requirementId:row.requirement_id||undefined,personId:row.person_id||undefined,actor:row.actor,correlationId:row.correlation_id||undefined,payload:json(row.payload_json,{})};}
export async function listOperationalEvents(input:{requirementId?:string;entityType?:string;entityId?:string;personId?:string;limit?:number}={}){const limit=Math.max(1,Math.min(1000,input.limit??250));if(remoteConfig()){const filters=["select=*",input.requirementId?`requirement_id=eq.${encodeURIComponent(input.requirementId)}`:"",input.entityType?`entity_type=eq.${encodeURIComponent(input.entityType)}`:"",input.entityId?`entity_id=eq.${encodeURIComponent(input.entityId)}`:"",input.personId?`person_id=eq.${encodeURIComponent(input.personId)}`:"","order=occurred_at.desc",`limit=${limit}`].filter(Boolean).join("&");return (await remoteRequest<EventRow[]>(`houseos_operational_events?${filters}`)).map(eventFromRow);}const where:string[]=[];const args:string[]=[];for(const [column,value] of [["requirement_id",input.requirementId],["entity_type",input.entityType],["entity_id",input.entityId],["person_id",input.personId]] as const){if(value){where.push(`${column}=?`);args.push(value)}}const rows=localDb().prepare(`SELECT * FROM houseos_operational_events${where.length?` WHERE ${where.join(" AND ")}`:""} ORDER BY occurred_at DESC LIMIT ${limit}`).all(...args) as unknown as EventRow[];return rows.map(eventFromRow);}
