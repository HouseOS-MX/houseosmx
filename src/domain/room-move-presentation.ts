import type {GuestCase} from './types';
import {automaticRoomMoveIdentity,roomMoveHumanProtection} from './commissioning-room-move';

const automaticDetail=/^Cloudbeds assignment moved from [^\r\n]+ to [^\r\n]+\. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover\/re-verification outcome\.$/;

/** Collapse only the exact, untouched producer shape. Unknown or human work stays visible. */
export function routineRoomMoveTurnover(row:GuestCase){
 return Boolean(automaticRoomMoveIdentity(row)&&!roomMoveHumanProtection(row)
  &&row.guestOwner==='Reception'&&row.opsOwner==='Cleaning'&&automaticDetail.test(row.detail)
  &&!row.roomMovePhysicalReconciliations?.length&&!row.roomMoveHoldClearances?.length
  &&!row.commissioningDisposition&&!row.conductResolution&&!row.operationalOutcomeBy&&!row.guestOutcomeBy);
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
