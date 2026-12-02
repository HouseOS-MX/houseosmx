import type {GuestCase} from './types';
import {automaticRoomMoveIdentity,commissioningRoomMoveHistory} from './commissioning-room-move';
import {cloudbedsRequirementSourceRef,type CloudbedsWorkItem,type CloudbedsWorkState} from './cloudbeds-work';
import {turnoverAcceptanceRecord} from './turnover-acceptance';

export type RoomMovePhysicalReconciliation={
 operationId:string;caseId:string;caseSafetyKey:string;originalRequirementId:string;
 propertyId:string;date:string;unitId:string;workId:string;sourceRef:string;requirementId:string;
 reconciledAt:string;actorId:string;actorName:string;note:string;sourceAt:string;sourceRevision:number;
};
export type PhysicalBlockContext={date:string;asOf:string;items:readonly CloudbedsWorkItem[];work:Record<string,CloudbedsWorkState>;propertyId?:string;sourceFreshness?:string;housekeepingAvailable?:boolean;destinations?:import('./cloudbeds-work').RoomMoveDestination[];unavailableWorkIds?:string[]};

/** Guest recovery changes are separate; changed physical/safety facts revoke this bridge. */
export function roomMoveCaseSafetyKey(row:GuestCase){return JSON.stringify([row.id,row.reservationID,row.roomId,row.category,row.immediateAction,row.blockedUnitIds,row.severity,Boolean(row.containment),Boolean(row.conduct),Boolean(row.noShow),Boolean(row.cleaningObstruction)]);}

export function roomMovePhysicalReconciled(row:GuestCase,context:PhysicalBlockContext){
 const id=automaticRoomMoveIdentity(row),proof=row.roomMovePhysicalReconciliations?.at(-1);
 const source=Date.parse(context.asOf),now=Date.now();
 if(!id||commissioningRoomMoveHistory(row)||!proof||!Number.isFinite(source)||source>now||now-source>5*60_000
  ||row.containment||row.conduct||row.noShow||row.cleaningObstruction||!['low','medium'].includes(row.severity)
  ||proof.caseId!==row.id||proof.caseSafetyKey!==roomMoveCaseSafetyKey(row)||proof.propertyId!=='8335835769864192'
  ||proof.date!==context.date||proof.unitId!==id.unitId||!proof.originalRequirementId||!proof.requirementId
  ||!proof.actorId||!proof.actorName||!proof.note||!proof.operationId||!Number.isSafeInteger(proof.sourceRevision)||proof.sourceRevision<1
  ||!Number.isFinite(Date.parse(proof.sourceAt))||Date.parse(proof.sourceAt)>source
  ||!Number.isFinite(Date.parse(proof.reconciledAt))||Date.parse(proof.reconciledAt)>now||Date.parse(proof.reconciledAt)<Date.parse(proof.sourceAt))return false;
 const item=context.items.find(item=>item.id===proof.workId&&cloudbedsRequirementSourceRef(item)===proof.sourceRef),work=context.work[proof.workId];
 if(context.items.filter(i=>i.id===proof.workId).length!==1||!item||!item.id.startsWith(`turnover-${context.date}-`)||item.kind!=='TURNOVER'||item.ownerFunction!=='Cleaning'||item.roomID!==id.unitId||item.houseRoomId!==row.roomId||item.roomOccupied!==false||item.roomBlocked!==false
  ||item.workReleased!==true||!['EXACT_ID','EXACT_LABEL'].includes(item.mappingConfidence||'')||!work||!Number.isFinite(Date.parse(work.updatedAt||''))
  ||Date.parse(work.updatedAt!)<Date.parse(proof.reconciledAt))return false;
 if(work.status==='VERIFIED'){
  const acceptance=turnoverAcceptanceRecord(work.acceptance);
  if(!acceptance||!work.verifier||acceptance.verifiedBy!==work.verifier||Date.parse(acceptance.verifiedAt)<=Date.parse(proof.reconciledAt))return false;
 }
 return true;
}
