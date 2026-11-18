import type {GuestCase} from './types';
import {automaticRoomMoveIdentity,commissioningRoomMoveHistory} from './commissioning-room-move';

export const HOLD_CLEARANCE_PROPERTY='8335835769864192';
export const HOLD_CLEARANCE_MEANING='HISTORICAL_PHYSICAL_HOLD_ONLY_NOT_READY_OR_GUEST_RECOVERY';
export type RoomMoveHoldClearance={
 operationId:string;auditId:string;requestFingerprint:string;propertyId:string;caseId:string;unitId:string;
 sourceDate:string;originalBlockedUnitIds:string[];originalCaseFingerprint:string;
 recordedAt:string;actorId:string;actorName:string;note:string;ownerPhysicallyConfirmed:true;
 sourceAt:string;sourceRevision:number;meaning:typeof HOLD_CLEARANCE_MEANING;
};
/** Exact semantic snapshot, not a fuzzy name or a guest-recovery assertion. House CAS also fences every field. */
export function roomMoveHoldFingerprint(row:GuestCase){return JSON.stringify([row.id,row.reservationID,row.roomId,row.category,row.immediateAction,row.status,row.severity,row.blockedUnitIds,row.lifecycleVersion??0,row.guestOutcome??'UNKNOWN',row.operationalOutcome??'UNCONFIRMED',Boolean(row.containment),Boolean(row.conduct),Boolean(row.noShow),Boolean(row.cleaningObstruction),row.lifecycleHistory??[],row.roomMovePhysicalReconciliations??[],row.roomMoveHoldClearances??[]]);}
export function historicalRoomMoveHold(row:GuestCase,date:string){
 const id=automaticRoomMoveIdentity(row);
 return id&&id.sourceDate<date&&row.status!=='RESOLVED'&&!row.commissioningDisposition&&!commissioningRoomMoveHistory(row)&&!row.containment&&!row.conduct&&!row.noShow&&!row.cleaningObstruction&&['low','medium'].includes(row.severity)&&!row.roomMovePhysicalReconciliations?.length&&!row.roomMoveHoldClearances?.length?id:null;
}
