import {operatingDateFor} from '@/domain/operating-day';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import type {SharedDocument} from '@/server/house-store';

/** C-C503-01T section 4: draft only, fixed incident scope, not an admin override. */
export const C503={
 propertyId:'8335835769864192',requirementId:'0f290495-8192-4889-b6fd-223a00d43472',date:'2026-10-22',unitId:'45643344957592-12',roomId:'room-24',workId:'turnover-2026-10-22-45643344957592-12',
 sourceRef:'turnover-2026-10-22-45643344957592-12:move:room-move:2026-10-22:64CCJ2Z4PK:45588218425473-13|45643344957592-12>45588218425473-13|45643344957592-15',
 version:'2026-10-22T15:59:02.856Z',createdAt:'2026-10-22T15:53:27.075Z',correlationId:'C503:restore-original:0f290495-8192-4889-b6fd-223a00d43472',receiptId:'bde58f08-8534-48d3-989b-8bebf423aa8a',
 erroneousReceipts:['6005eb2a-670a-4dd5-88b8-f13b51bdaa74','15a87ce8-8bb4-4261-bb9b-6cdc2c12f92d'],
 blocks:['FD-AUTO-MOVE-64CCJ2Z4PK-45643344957592-12-2026-10-22','FD-AUTO-MOVE-5U8H4E58S9-45643344957592-12-2026-09-15'],
 scopes:['house','housekeeping-2026-10-22','cloudbeds-room-move-ledger-v1','frontdesk-late-checkout-2026-10-22','tools','access','requirement-lifecycle-v1'],
} as const;
export const C503_KEY=`${C503.propertyId}:CLOUDBEDS:${C503.sourceRef}:ROOM:${C503.roomId}:std-cloudbeds-turnover`;
export type C503Row=Record<string,unknown>;
export type C503Documents=Map<string,SharedDocument>;
const object=(value:unknown):Record<string,any>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,any>:{};
const fail=(message:string):never=>{throw new Error(message)};
const stamp=(value:unknown)=>typeof value==='string'?Date.parse(value):NaN;

/** Pure validation; never repairs source data, work, policies or blocks. */
export function c503ReconciliationEvidence(input:{row:C503Row;queue:CloudbedsWorkQueue&{property?:{id:string}};documents:C503Documents;at:Date}){
 const {row,queue,documents,at}=input;
 const house=object(documents.get('house')?.state),work=object(object(documents.get(`housekeeping-${C503.date}`)?.state)[C503.workId]);
 if(object(object(documents.get('requirement-lifecycle-v1')?.state).controls)[C503.requirementId]!=null)fail('A human lifecycle control exists; separate review required.');
 if(operatingDateFor(at)!==C503.date||house.operatingDate!==C503.date||queue.date!==C503.date)fail('The original operating cycle is obsolete or the date changed.');
 if(queue.property?.id!==C503.propertyId||queue.ok!==true||queue.sourceFreshness!=='LIVE'||queue.housekeepingAvailable!==true)fail('Fresh, complete authoritative Cloudbeds source required.');
 const age=at.getTime()-stamp(queue.asOf);
 if(!Number.isFinite(age)||age<0||age>30_000)fail('Authoritative source evidence is outside the 30-second execution window.');
 if(row.id!==C503.requirementId||row.property_id!==C503.propertyId||row.requirement_key!==C503_KEY||row.source!=='CLOUDBEDS'||row.source_ref!==C503.sourceRef||row.subject_type!=='ROOM'||row.subject_id!==C503.roomId||stamp(row.created_at)!==stamp(C503.createdAt))fail('Original immutable Requirement identity does not match.');
 // OPEN only permits the transaction to return its existing idempotent receipt.
 // The database rejects OPEN without that exact durable receipt.
 if(row.status!=='OPEN'&&(row.status!=='SUPERSEDED'||stamp(row.updated_at)!==stamp(C503.version)))fail('Original Requirement status/version changed.');
 const policy=object(row.policy_json);
 if(policy.source!=='PUBLISHED_STANDARD'||policy.standardId!=='std-cloudbeds-turnover'||policy.standardVersion!==1||policy.checklistId!=='cl-cloudbeds-turnover'||policy.verificationPolicy!=='INDEPENDENT'||policy.independentVerification!==true||policy.automaticAssignment!==false)fail('Published Requirement policy changed.');
 const standard=object(documents.get('tools')?.state).standards?.find((s:any)=>s.id==='std-cloudbeds-turnover'&&s.version===1&&s.status==='PUBLISHED');
 if(!standard||standard.execution?.independentVerification!==true||standard.execution?.automaticAssignment!==false||standard.execution?.checklistId!=='cl-cloudbeds-turnover')fail('Published turnover Standard is unavailable or changed.');
 if(!Array.isArray(row.evidence_ids)||row.evidence_ids.length||row.verification_json!=null||row.satisfied_at!=null)fail('Requirement has evidence, verification or satisfaction; correction refused.');
 if(work.status!=='OPEN'||!Array.isArray(work.evidence)||work.evidence.length||work.acceptance!=null||work.verifier!=null)fail('Physical work is no longer untouched OPEN work.');
 const units=queue.turnover.filter(item=>item.id===C503.workId&&item.roomID===C503.unitId);
 if(units.length!==1)fail('The exact current physical turnover must be unique.');
 const unit=units[0];
 if(unit.kind!=='TURNOVER'||unit.ownerFunction!=='Cleaning'||unit.requirementSourceRef!==C503.sourceRef||unit.assignmentChangedAt!==C503.createdAt||unit.houseRoomId!==C503.roomId||!['EXACT_ID','EXACT_LABEL'].includes(unit.mappingConfidence||'')||unit.roomOccupied!==false||unit.roomBlocked===true||unit.workReleased!==true||unit.releaseState!=='RELEASED')fail('Current source cycle, exact mapping, vacancy or release changed.');
 for(const id of C503.blocks){const entry=(house.guestCases||[]).filter((c:any)=>c.id===id);if(entry.length!==1||entry[0].status!=='OPEN'||!entry[0].blockedUnitIds?.includes(C503.unitId))fail('A protected physical-discrepancy block changed.');}
 return {propertyId:C503.propertyId,date:queue.date,unitId:C503.unitId,workId:C503.workId,sourceRef:C503.sourceRef,asOf:queue.asOf,checkedAt:at.toISOString(),sourceFreshness:'LIVE',housekeepingAvailable:true,occupied:false,released:true,releaseState:'RELEASED',mappingConfidence:unit.mappingConfidence,physicalBlocks:[...C503.blocks],guards:C503.scopes.map(scope=>({scope,revision:documents.get(scope)?.revision??0}))};
}
