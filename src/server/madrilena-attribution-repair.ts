import {currentHumanAttribution} from './human-attribution-context';
import {commitMadrilenaAttributionRepair,getSharedDocumentRaw,type StoredUser} from './house-store';
import {listOperationalEvents,type OperationalEvent} from './binding-store';
import {MADRILENA_REPAIR as r,prepareMadrilenaAttributionRepair,repairStateHash} from './madrilena-attribution-repair-proof';
import {canEditBarInventoryThresholds} from './bar-inventory-standard';
import type {AccessProfile} from '@/config/access/permissions';

type Principal={user:StoredUser;profile:AccessProfile;propertyId:string};
export function mayRestoreMadrilena(p:Principal){return p.propertyId===r.propertyId&&canEditBarInventoryThresholds(p.profile,p.propertyId,p.user);}
async function receipt(){
 const rows=await listOperationalEvents({entityType:r.entityType,entityId:r.caseId,limit:2});
 if(rows.length===0)return null;
 const e=rows[0],p=e.payload;
 if(rows.length!==1||e.id!==r.id||e.propertyId!==r.propertyId||e.eventType!==r.eventType||e.source!=='HOUSE_OS'||e.correlationId!==r.id||p.caseId!==r.caseId||p.requestId!==r.id||p.scope!==r.scope||p.expectedRevision!==135||p.committedRevision!==136||p.fieldCount!==27||p.confirmationAt!==r.confirmedAt||!Array.isArray(p.paths)||p.paths.length!==27||!/^[a-f0-9]{64}$/.test(String(p.beforeHash))||!/^[a-f0-9]{64}$/.test(String(p.afterHash))||!p.actor||typeof p.actor!=='object'||(p.actor as {actorRole?:unknown}).actorRole!=='Owner'||!(p.actor as {actorUserId?:unknown}).actorUserId)throw Error('The fixed repair receipt is inconsistent. Stop for review.');
 return e;
}
async function confirmed(e:OperationalEvent){
 const d=await getSharedDocumentRaw(r.scope);
 return Boolean(d&&d.revision===136&&repairStateHash(d.state)===e.payload.afterHash&&d.updatedBy===e.actor);
}
const result=(status:number,message:string,extra:Record<string,unknown>={})=>({status,message,requestId:r.id,...extra});
/** Saved-only review/receipt. No provider, mutation or normalization of history. */
export async function reviewMadrilenaRestoration(p:Principal,receiptOnly=false){
 if(!mayRestoreMadrilena(p))return result(403,'Only an active authenticated Owner with property and Bar standards access can review this repair.');
 const e=await receipt();if(e){const matches=await confirmed(e);return result(matches?200:503,matches?'The original repair is committed and its exact state is independently confirmed.':'The repair receipt is committed, but current saved state differs. Stop; do not repeat it.',{committed:true,actor:e.actor,occurredAt:e.occurredAt});}
 if(receiptOnly)return result(503,'No committed receipt was found. An earlier submission may still have an unknown outcome. Stop; do not repeat it.',{outcome:'UNKNOWN'});
 const d=await getSharedDocumentRaw(r.scope);if(!d)return result(409,'The incident document is unavailable. Stop for review.');
 const hash=repairStateHash(d.state);
 try{const proof=prepareMadrilenaAttributionRepair(d,hash);return result(200,'Restore 27 attribution fields in one old historical record and one unused draft. The bottle confirmation, prices, quantities and orders remain unchanged.',{reviewedHash:hash,revision:d.revision,fieldCount:proof.paths.length,actorUserId:p.user.id});}
 catch{return result(409,'The fixed incident revision or saved records changed. Stop for review; nothing was written.');}
}
export async function restoreMadrilenaAttribution(p:Principal,command:Record<string,unknown>){
 if(!mayRestoreMadrilena(p))return result(403,'Authenticated Owner authority is required.');
 if(Object.keys(command).sort().join(',')!=='action,actorUserId,requestId,reviewedHash'||command.action!=='RESTORE_CAPTURED_ATTRIBUTION'||command.requestId!==r.id||command.actorUserId!==p.user.id||typeof command.reviewedHash!=='string'||!/^[a-f0-9]{64}$/.test(command.reviewedHash))return result(400,'Use the exact original reviewed repair command.');
 const actor=await currentHumanAttribution();if(!actor||actor.actorUserId!==p.user.id||actor.actorRole!=='Owner'||!actor.actorPersonId)return result(503,'The actual Owner attribution could not be established. Nothing was written.');
 // Receipt precedes obsolete revision/postimage checks: a committed command is
 // never rejected as a fresh request or applied twice after its CAS advances.
 const recover=async()=>{const e=await receipt();if(!e)return null;if(e.payload.beforeHash!==command.reviewedHash||(e.payload.actor as {actorUserId?:unknown}).actorUserId!==actor.actorUserId)return result(409,'This fixed repair already belongs to a different original command. Do not submit a new one.',{committed:true});const matches=await confirmed(e);return result(matches?200:503,matches?'Repair committed; the original receipt and exact saved state are independently confirmed.':'Repair committed, but saved-state readback differs. Stop; do not repeat it.',{committed:true,actor:e.actor,occurredAt:e.occurredAt});};
 const previous=await recover();if(previous)return previous;
 const d=await getSharedDocumentRaw(r.scope);try{if(!d)throw Error();prepareMadrilenaAttributionRepair(d,command.reviewedHash);}catch{return result(409,'The reviewed revision, fingerprint or incident postimage changed. Nothing was written.');}
 try{const saved=await commitMadrilenaAttributionRepair(command.reviewedHash);if(!saved.ok)return result(409,'A concurrent change prevented the repair. Nothing was overwritten.');}
 catch{/* Ambiguous write: one independent original-ID read, never a write retry. */
  try{const found=await recover();if(found)return found;}catch{/* Receipt unavailable is UNKNOWN, not evidence of no commit. */}
  return result(503,'Repair outcome is unconfirmed. Check the original request receipt; do not submit again.',{outcome:'UNKNOWN'});
 }
 try{return await recover()??result(503,'The write returned, but the original receipt is unavailable. Stop and check that receipt.',{outcome:'UNKNOWN'});}catch{return result(503,'Independent receipt/readback is unavailable. Stop and check the original request receipt.',{outcome:'UNKNOWN'});}
}
