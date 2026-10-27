import {createHash} from 'node:crypto';
import {ManualSignalError,SIGNAL_PROPERTY,type ReviewSource} from '@/domain/manual-signals';

export const SOURCE_METADATA_CORRECTION='MANUAL_SIGNAL_SOURCE_METADATA_CORRECTED';
// Only this independently authorized, append-only ledger receipt is recognized.
export const APPROVED_SOURCE_CORRECTION_ID='2ec8fb94-d682-4d7b-a079-66d1a5f25103';
const command='A-GUEST-SIGNALS-02-CORRECT-RELEASE';
const executor='Codex via authenticated Supabase administration MCP / database role postgres';
export type SourceMetadataCorrection={id:string;occurredAt:string;command:string;reason:string;originalValue:null;correctedValue:string;sourceTextSha256:string;evidenceReference:string;executor:string;authorizedBy:string};
export type EffectiveSourceMetadata={stayMonth:string;correction:SourceMetadataCorrection};
export type SourceEnvelope={id:string;occurred_at:string;event_type?:string;property_id?:string;entity_type?:string;entity_id?:string;payload_json:{source:ReviewSource};effectiveMetadata?:EffectiveSourceMetadata};
export type CorrectionEvent={id:string;occurred_at:string;event_type:string;property_id:string;entity_type:string;entity_id:string;source_ref:string;source:string;actor:string;signal_id:string;standard_id:string;payload_json:Record<string,unknown>};
type SourceLink={id:string;standard_id:string|null;metrics_json:{manual:{sourceId:string}}};
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const unavailable=()=>new ManualSignalError('Source metadata correction could not be verified. Original evidence is preserved; contact management.',503);

/** Read projection only. The source payload and registration history are never rewritten. */
export function projectSourceMetadata<T extends SourceEnvelope>(original:T,events:CorrectionEvent[],links:SourceLink[]):T{
 if(!events.length)return original;
 if(events.length!==1)throw unavailable();
 const event=events[0],payload=object(event.payload_json),authorization=object(payload.authorization),actor=object(payload.executor),evidence=object(payload.evidenceReference);
 const link=links.find(row=>row.id===payload.signalId&&row.metrics_json.manual.sourceId===original.id);
 const source=original.payload_json.source,hash=createHash('sha256').update(source.text,'utf8').digest('hex');
 const occurred=Date.parse(event.occurred_at),executed=typeof payload.executedAt==='string'?Date.parse(payload.executedAt):NaN;
 if(event.id!==APPROVED_SOURCE_CORRECTION_ID||event.event_type!==SOURCE_METADATA_CORRECTION||event.property_id!==SIGNAL_PROPERTY
 ||event.entity_type!=='MANUAL_SIGNAL_SOURCE'||event.entity_id!==original.id||event.source_ref!==original.id||event.source!=='HOUSE_OS_CONTROL'||event.actor!==executor
 ||original.event_type!=='MANUAL_SIGNAL_SOURCE_RECORDED'||original.property_id!==SIGNAL_PROPERTY||original.entity_type!=='MANUAL_SIGNAL_SOURCE'||original.entity_id!==original.id
 ||payload.schemaVersion!==1||payload.sourceId!==original.id||!link||payload.standardId!==link.standard_id||event.signal_id!==link.id||event.standard_id!==link.standard_id
 ||payload.field!=='stayMonth'||payload.originalValue!==null||source.stayMonth!==null||payload.correctedValue!=='2026-10'
 ||payload.sourceTextSha256!==hash||typeof payload.sourceEventSha256!=='string'||!/^[a-f0-9]{64}$/.test(payload.sourceEventSha256)
 ||payload.command!==command||payload.reason!=='Verified omission during initial manual registration.'||!Number.isFinite(occurred)||occurred!==executed
 ||authorization.authorizedBy!=='HOUSE OS CONTROL'||authorization.reference!==command
 ||actor.kind!=='AUTOMATED_AGENT'||actor.name!=='Codex'||actor.connection!=='authenticated Supabase administration MCP'||actor.databaseRole!=='postgres'||actor.sessionRole!=='postgres'
 ||evidence.kind!=='RETAINED_REVIEW_SOURCE'||evidence.sourceId!==original.id||evidence.verifiedStayMonth!=='2026-10'||evidence.artifact!=='A-GUEST-SIGNALS-02R/review-source-verification.json')throw unavailable();
 return {...original,effectiveMetadata:{stayMonth:'2026-10',correction:{id:event.id,occurredAt:event.occurred_at,command,reason:payload.reason,originalValue:null,correctedValue:'2026-10',sourceTextSha256:hash,evidenceReference:evidence.artifact,executor,authorizedBy:'HOUSE OS CONTROL'}}};
}
