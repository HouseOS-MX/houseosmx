import {createHash,randomUUID} from 'node:crypto';
import type {AccessProfile} from '@/config/access/permissions';
import {ClearanceDenied,clearanceResult,validateClearance,type ClearanceContext,type ClearanceDomain,type ClearanceEvidence,type HistoricalClearanceAttestation} from '@/domain/historical-clearance';
import {getSharedDocument,saveSharedDocument} from '@/server/house-store';

// Private server scope: not registered with generic /api/shared read or write.
const scope=(propertyId:string,sourceRef:string)=>'historical-clearance:'+createHash('sha256').update(JSON.stringify([propertyId,sourceRef])).digest('hex');
type Ledger={version:1;attestations:HistoricalClearanceAttestation[]};
function ledger(value:unknown):Ledger{
 if(value==null)return{version:1,attestations:[]};
 const state=value as Ledger;
 if(state.version!==1||!Array.isArray(state.attestations))throw new Error('Historical clearance ledger is invalid.');
 return state;
}
export async function readHistoricalClearances(propertyId:string,sourceRef:string){const doc=await getSharedDocument(scope(propertyId,sourceRef));return{revision:doc?.revision||0,attestations:ledger(doc?.state).attestations};}

/** Resolver is a trusted server adapter. HTTP input must contain references only.
 * A source-only case keeps requirementId=null; never manufacture a Requirement
 * (and therefore an unknown historical createdAt) to attach the audit record. */
export async function appendHistoricalClearance(input:{propertyId:string;sourceRef:string;domain:ClearanceDomain;actorId:string;profile:AccessProfile;requestId?:string;reason:string;expectedRevision:number;expectedSourceFingerprint:string;evidenceRefs:string[]},resolve:()=>Promise<{context:ClearanceContext;evidence:ClearanceEvidence[]}>){
 if(!input.actorId||!input.evidenceRefs.length||new Set(input.evidenceRefs).size!==input.evidenceRefs.length)throw new ClearanceDenied('Actor and distinct canonical evidence references are required.',400);
 const {context,evidence}=await resolve();
 if(context.propertyId!==input.propertyId||context.sourceRef!==input.sourceRef||context.sourceFingerprint!==input.expectedSourceFingerprint)throw new ClearanceDenied('Source changed. Refresh canonical state before attesting.');
 if(evidence.length!==input.evidenceRefs.length||evidence.some(e=>!input.evidenceRefs.includes(e.ref)))throw new ClearanceDenied('Every requested evidence reference must resolve authoritatively.');
 const capability=validateClearance(context,input.domain,input.profile,evidence,input.reason);
 const key=scope(context.propertyId,context.sourceRef),doc=await getSharedDocument(key),current=ledger(doc?.state);
 const prior=input.requestId&&current.attestations.find(row=>row.id===input.requestId);
 if(prior){
  if(prior.actorId!==input.actorId||prior.domain!==input.domain||prior.sourceFingerprint!==input.expectedSourceFingerprint||prior.reason!==input.reason.trim()||prior.evidence.length!==input.evidenceRefs.length||prior.evidence.some(e=>!input.evidenceRefs.includes(e.ref)))throw new ClearanceDenied('This submission already identifies a different attestation.');
  return {attestation:prior,revision:doc!.revision};
 }
 if((doc?.revision||0)!==input.expectedRevision)throw new ClearanceDenied('Clearance history changed. Refresh before attesting.');
 const attestation:HistoricalClearanceAttestation={id:input.requestId||randomUUID(),result:clearanceResult(input.domain),propertyId:context.propertyId,sourceRef:context.sourceRef,requirementId:context.requirementId,sourceFingerprint:context.sourceFingerprint,domain:input.domain,actorId:input.actorId,capability,at:new Date().toISOString(),reason:input.reason.trim(),evidence:evidence.map(e=>({...e})),activityEvidenceRef:context.activityEvidenceRef!,standardEvidenceRef:context.standardEvidenceRef!};
 // One CAS write contains the complete immutable audit event. No source,
 // Requirement, verification outcome or original history is updated.
 const saved=await saveSharedDocument(key,{version:1,attestations:[...current.attestations,attestation]},input.expectedRevision,input.actorId);
 if(!saved.ok)throw new ClearanceDenied('Clearance history changed concurrently; nothing was appended.');
 return{attestation,revision:saved.document.revision};
}

