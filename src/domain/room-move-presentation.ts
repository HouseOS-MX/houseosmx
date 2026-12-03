import type {GuestCase} from './types';
import {automaticRoomMoveIdentity,commissioningRoomMoveHistory,roomMoveHumanProtection} from './commissioning-room-move';
import {HOLD_CLEARANCE_MEANING,roomMoveHoldFingerprint} from './room-move-hold-clearance';

export const automaticRoomMoveDetail=/^Cloudbeds assignment moved from [^\r\n]+ to [^\r\n]+\. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover\/re-verification outcome\.$/;

/** Collapse only the exact, untouched producer shape. Unknown or human work stays visible. */
export function routineRoomMoveTurnover(row:GuestCase){
 return Boolean(automaticRoomMoveIdentity(row)&&!roomMoveHumanProtection(row)
  &&row.guestOwner==='Reception'&&row.opsOwner==='Cleaning'&&automaticRoomMoveDetail.test(row.detail)
  &&!row.roomMovePhysicalReconciliations?.length&&!row.roomMoveHoldClearances?.length
  &&!row.commissioningDisposition&&!row.conductResolution&&!row.operationalOutcomeBy&&!row.guestOutcomeBy);
}

/** Display-only history classification. Administrative history stays historical
 * even though its original OPEN status was deliberately retained. */
export function clearedRoutineRoomMoveHistory(row:GuestCase){
 const receipts=row.roomMoveHoldClearances,receipt=receipts?.[0],updated=row.humanAttribution?.updated;
 if(receipts?.length!==1||!receipt||row.blockedUnitIds?.length!==0||receipt.meaning!==HOLD_CLEARANCE_MEANING
  ||receipt.propertyId!=='8335835769864192'||receipt.caseId!==row.id||receipt.ownerPhysicallyConfirmed!==true
  ||!receipt.operationId||!receipt.auditId||!receipt.actorId||!receipt.actorName||!receipt.note||!receipt.requestFingerprint
  ||!Number.isSafeInteger(receipt.sourceRevision)||receipt.sourceRevision<1
  ||!Number.isFinite(Date.parse(receipt.sourceAt))||!Number.isFinite(Date.parse(receipt.recordedAt))||Date.parse(receipt.recordedAt)<Date.parse(receipt.sourceAt)||Date.parse(receipt.recordedAt)>Date.now()
  ||Object.keys(row.humanAttribution??{}).some(key=>key!=='updated')
  ||updated&&(updated.actorUserId!==receipt.actorId||updated.actorName!==receipt.actorName))return false;
 const original={...row,blockedUnitIds:receipt.originalBlockedUnitIds,roomMoveHoldClearances:undefined,humanAttribution:undefined};
 const identity=automaticRoomMoveIdentity(original);
 return Boolean(identity&&identity.unitId===receipt.unitId&&identity.sourceDate===receipt.sourceDate
  &&roomMoveHoldFingerprint(original)===receipt.originalCaseFingerprint&&routineRoomMoveTurnover(original));
}
export function roomMoveGuestHistory(row:GuestCase){return Boolean(commissioningRoomMoveHistory(row)||routineRoomMoveTurnover(row)||clearedRoutineRoomMoveHistory(row));}

export function partitionGuestCare(rows:readonly GuestCase[]){
 const history:GuestCase[]=[],actionable:GuestCase[]=[];
 for(const row of rows)(roomMoveGuestHistory(row)?history:actionable).push(row);
 return{history,actionable};
}

export type RoomMoveDisplayGroup={key:string;label:string;exactBed:boolean;rows:GuestCase[]};
/** A source unit and canonical room must agree with the explicit bed label.
 * Equal labels alone never merge different source units; uncertain records stand alone. */
export function roomMoveDisplayGroups(rows:GuestCase[]):RoomMoveDisplayGroup[]{
 const candidates=rows.map(row=>{
  const identity=automaticRoomMoveIdentity(row),label=/^Room (\d{2}) · Bed ([1-9]\d*)$/.exec(row.location||'');
  const exact=Boolean(identity&&label&&`room-${Number(label[1])}`===row.roomId);
  return{row,identity,label,exact};
 });
 const unitLabels=new Map<string,Set<string>>();
 for(const {row,identity,exact} of candidates){
  if(!identity)continue;
  const labels=unitLabels.get(identity.unitId)||new Set<string>();
  labels.add(exact?`${row.roomId}:${row.location}`:`unverified:${row.id}`);
  unitLabels.set(identity.unitId,labels);
  labels.add(exact?`${row.roomId}:${row.location}`:'UNVERIFIED');unitLabels.set(identity.unitId,labels);
 }
 const groups=new Map<string,RoomMoveDisplayGroup>();
 for(const {row,identity,label,exact} of candidates){
  const consistent=exact&&unitLabels.get(identity!.unitId)?.size===1;
  const key=consistent?`bed:${row.roomId}:${identity!.unitId}`:`case:${row.id}`;
  const group=groups.get(key);
  if(group)group.rows.push(row);
  else groups.set(key,{key,label:consistent?`Room ${label![1]} · Bed ${label![2]}`:row.location||row.roomId||'Unbound room-move record',exactBed:Boolean(consistent),rows:[row]});
 }
 return [...groups.values()];
}
