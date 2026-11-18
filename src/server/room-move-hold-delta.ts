import {isDeepStrictEqual} from 'node:util';
import type {RuntimeState} from '@/domain/types';
import type {HumanActorAttribution} from '@/domain/human-attribution';
import {HOLD_CLEARANCE_MEANING,HOLD_CLEARANCE_PROPERTY,roomMoveHoldFingerprint,type RoomMoveHoldClearance} from '@/domain/room-move-hold-clearance';
import type {OperationalEvent} from './binding-store';

/** The atomic writer cannot be repurposed for arbitrary House/Guest state. */
export function assertPhysicalHoldClearanceDelta(beforeValue:unknown,afterValue:unknown,audit:OperationalEvent,actor:HumanActorAttribution){
 const before=beforeValue as RuntimeState,after=afterValue as RuntimeState,receipts=audit.payload.receipts as RoomMoveHoldClearance[];
 const fail=()=>{throw Error('Physical-hold clearance may change only the selected hold arrays and append exact authenticated receipts.');};
 if(!before||!after||!Array.isArray(before.guestCases)||!Array.isArray(after.guestCases)||!Array.isArray(receipts)||receipts.length<1||receipts.length>5||new Set(receipts.map(r=>r.caseId)).size!==receipts.length||JSON.stringify(audit.payload.caseIds)!==JSON.stringify(receipts.map(r=>r.caseId)))return fail();
 if(!isDeepStrictEqual({...before,guestCases:null},{...after,guestCases:null})||before.guestCases.length!==after.guestCases.length)return fail();
 for(let i=0;i<before.guestCases.length;i++){
  const row=before.guestCases[i],next=after.guestCases[i],receipt=receipts.find(r=>r.caseId===row.id);
  if(!receipt){if(!isDeepStrictEqual(row,next))return fail();continue;}
  if(row.id!==next.id||receipt.auditId!==audit.id||receipt.operationId!==audit.entityId||receipt.propertyId!==HOLD_CLEARANCE_PROPERTY||receipt.actorId!==actor.actorUserId||receipt.actorName!==actor.actorName||receipt.recordedAt!==audit.occurredAt||receipt.ownerPhysicallyConfirmed!==true||receipt.meaning!==HOLD_CLEARANCE_MEANING||receipt.originalCaseFingerprint!==roomMoveHoldFingerprint(row)||row.blockedUnitIds?.length!==1||row.blockedUnitIds[0]!==receipt.unitId||!isDeepStrictEqual(row.blockedUnitIds,receipt.originalBlockedUnitIds)||!isDeepStrictEqual(next,{...row,blockedUnitIds:[],roomMoveHoldClearances:[...(row.roomMoveHoldClearances||[]),receipt]}))return fail();
 }
 if(receipts.some(r=>before.guestCases.filter(c=>c.id===r.caseId).length!==1))return fail();
}
