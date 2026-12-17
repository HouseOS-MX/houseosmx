import type {CloudbedsTodaySnapshot as Snapshot} from './cloudbeds';
import {latestMapInspectionReceipts} from './binding-store';
import {getCloudbedsRoomMoveLedger} from './room-move-store';
import {physicalInHouseRoomMove, type RoomMoveEvent} from '@/domain/room-move';
import {useTag} from './map-unit-use';
import {operatingDateFor} from '@/domain/operating-day';
import type {MapInspectionProof} from '@/domain/house-inventory-map-presentation';

export type PriorRelease={date:string;token:string};
export type UnfinishedReleases=Record<string,PriorRelease>;

// One physical release per unit. Never use an arrival, an unused booking or a
// generic requirement closure as evidence of either use or inspection.
export function priorReleases(today:Snapshot,moves:RoomMoveEvent[]){
 const history=today.mapUseHistory!;
 const releases:UnfinishedReleases={};
 for(const [id,use] of Object.entries(history.units)){
  if(!use.stay||!use.segment||use.date<history.from||use.date>history.through)continue;
  releases[id]={date:use.date,token:useTag(JSON.stringify([id,use.date,use.stay,use.segment]))};
 }
 const movedAt=new Map<string,number>();
 for(const move of moves.filter(physicalInHouseRoomMove)){
  if(move.operatingDate<history.from||move.operatingDate>history.through||!Number.isFinite(Date.parse(move.detectedAt)))continue;
  for(const {roomID:id} of move.removedUnits){
   if(history.units[id]?.date>move.operatingDate||Date.parse(move.detectedAt)<=(movedAt.get(id)??0))continue;
   movedAt.set(id,Date.parse(move.detectedAt));
   releases[id]={date:move.operatingDate,token:useTag(JSON.stringify([id,move.id,move.detectedAt]))};
  }
 }
 return {releases,movedAt};
}

export function unfinishedReleases(today:Snapshot,moves:RoomMoveEvent[],passes:MapInspectionProof[]){
 const history=today.mapUseHistory!;
 const {releases,movedAt}=priorReleases(today,moves);
 for(const proof of passes){
  const id=proof.unitId,release=releases[id],at=Date.parse(proof.verifiedAt);
  if(!release||proof.propertyId!==today.property.id||!Number.isFinite(at)||at>Date.parse(today.asOf))continue;
  const day=operatingDateFor(new Date(at));
  // Today's own checklist remains available to both the work and map readers.
  if(day>=today.date||day<release.date||at<(movedAt.get(id)??0)||Date.parse(today.lastOccupiedAt?.[id]??'')>=at)continue;
  if(!proof.reservationId||!proof.requirementId||!proof.sourceRef||!proof.workId)continue;
  if(proof.workId.endsWith('_prior')&&proof.reservationId!==release.token)continue;
  if(day===release.date&&!movedAt.has(id)&&useTag(proof.reservationId)!==history.units[id]?.stay)continue;
  delete releases[id];
 }
 return releases;
}

// Compute on the shared PMS refresh, never per browser. The set is fixed
// through the operating day. Today's activity is checked again on every read.
export async function withUnfinishedReleases(today:Snapshot,previous:Snapshot|null):Promise<Snapshot>{
 const history=today.mapUseHistory;
 if(!history||history.through!==new Date(Date.parse(today.date)-86400000).toISOString().slice(0,10))return today;
 if(previous?.property.id===today.property.id&&previous.date===today.date&&previous.unfinishedReleases&&
    previous.mapUseHistory?.through===history.through)return {...today,unfinishedReleases:previous.unfinishedReleases};
 try{
  const ids=[...new Set(today.housekeeping.map(u=>u.roomID))];
  const [ledger,passes]=await Promise.all([getCloudbedsRoomMoveLedger(),latestMapInspectionReceipts(today.property.id,ids)]);
  return {...today,unfinishedReleases:unfinishedReleases({...today,lastOccupiedAt:previous?.property.id===today.property.id?previous.lastOccupiedAt:undefined},ledger.moves,passes)};
 }catch{
  // Preserve ordinary PMS reads. Surface the gap on the sheet and retry next refresh.
  return {...today,unfinishedReleases:null};
 }
}
