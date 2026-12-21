import type {InventoryMap,InventoryMapUnit,MapInspectionProof} from '@/domain/house-inventory-map-presentation';
import {vacantDespiteAssignment} from '@/domain/house-inventory-map';
import type {GuestCase} from '@/domain/types';
import {automaticMoveObservation} from '@/domain/inspected-moves';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {bedEntryHold,exactUnitCounts} from '@/domain/room-physical-state';
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord,type CloudbedsWorkItem} from '@/domain/cloudbeds-work';
import {housekeepingCalendarDate} from '@/domain/housekeeping-day-view';
import {turnoverTrainingClock,TURNOVER_TRAINING_INSPECTION_MINUTE} from '@/domain/turnover-training';
import {TURNOVER_SHEET_MINUTE} from '@/domain/turnover-sheet-time';
import {operatingDateFor} from '@/domain/operating-day';
import {physicalInHouseRoomMove,type RoomMoveEvent} from '@/domain/room-move';
import type {MaintenanceTicket} from '@/domain/tools';
import {activeBlockingTurnoverDefects} from '@/domain/housekeeping-defects';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {latestMapInspectionReceipts,listRequirementsBySourceRefs} from './binding-store';
import {getSharedDocument,getSharedDocumentsRaw} from './house-store';
import {conditionToken} from './turnover-condition-checks';
import {priorReleases} from './unfinished-releases';
import {mergeUnitUses,useTag,type UnitUse} from './map-unit-use';
import {TURNOVER_STANDARD_KEY} from './turnover-three-s';

function workDate(proof:MapInspectionProof){
 const date=proof.workId?.slice('turnover-'.length,'turnover-'.length+10);
 return /^\d{4}-\d{2}-\d{2}$/.test(date)&&['','_prior'].some(suffix=>proof.workId===`turnover-${date}-${proof.unitId}${suffix}`)? date:null;
}

// An earlier move can own the day's work ID even after another guest checks out.
// Only the saved cleaning list proves an exact release between occupancy and sign-off.
// Partial sheets can omit other beds. Never infer release from absence or from a label.
function listedAfterUse(value:unknown,day:string,id:string,occupiedAt:number,verifiedAt:number,today:CloudbedsTodaySnapshot){
 const sheet=value as {date?:string;capturedAt?:string;unitIds?:string[];beds?:string[];review?:{unitId:string}[];condition?:{unitId:string}[]}|undefined;
 if(sheet?.date!==day||typeof sheet.capturedAt!=='string'||!Array.isArray(sheet.unitIds)||!Array.isArray(sheet.beds)||
    sheet.beds.length!==sheet.unitIds.length||sheet.unitIds.filter(key=>key===id).length!==1||
    !sheet.beds[sheet.unitIds.indexOf(id)]||![sheet.review,sheet.condition].every(rows=>Array.isArray(rows)&&rows.every(row=>row?.unitId&&row.unitId!==id)))return false;
 const captured=Date.parse(sheet.capturedAt),clock=turnoverTrainingClock(new Date(captured));
 if(!(occupiedAt<captured&&captured<verifiedAt)||clock?.date!==day||clock.minute<TURNOVER_SHEET_MINUTE||
    clock.minute>=TURNOVER_TRAINING_INSPECTION_MINUTE||operatingDateFor(new Date(occupiedAt))!==day||
    housekeepingCalendarDate(new Date(verifiedAt))!==day)return false;
 const [bed,duplicate]=today.housekeeping.filter(row=>row.roomID===id);
 return !!bed&&!duplicate&&bed.roomOccupied===false&&bed.occupancyState==='VACANT'&&bed.sourceRoomOccupied!==true&&
   bed.roomBlocked===false&&!bedEntryHold(bed,today.property.id)&&!today.unfinishedReleases?.[id]&&
   !!today.turnoverDay&&![today.turnoverDay.due,today.turnoverDay.blocked,today.turnoverDay.unblocked].some(ids=>ids.includes(id));
}

export function priorInspectionCoversUse(proof:MapInspectionProof,today:CloudbedsTodaySnapshot,uses:Record<string,UnitUse>,moves:RoomMoveEvent[],releaseSheet?:unknown){
 const history=today.mapUseHistory,at=Date.parse(proof.verifiedAt);
 if(!history||!Number.isFinite(at)||at>Date.parse(today.asOf)||proof.propertyId!==today.property.id)return false;
 const day=workDate(proof),id=proof.unitId;
 if(!day||day<history.from||day>today.date||day>housekeepingCalendarDate(new Date(at))||!proof.reservationId)return false;
 if(at<Date.parse(today.unfinishedReleases?.[id]?.checkAfter??''))return false;
 if(Date.parse(today.lastOccupiedAt?.[id]??'')>=at)return false;
 // The move ledger retains its most recent 300 moves. A truncated interval
 // cannot independently rule out another use of this physical bed.
 if(moves.length>=300&&!(Date.parse(moves[0].detectedAt)<at))return false;
 const relevant=moves.filter(move=>physicalInHouseRoomMove(move)&&[...move.addedUnits,...move.removedUnits].some(unit=>unit.roomID===id));
 if(relevant.some(move=>!(Date.parse(move.detectedAt)<=at)))return false;
 const last=uses[id];
 if(last&&last.date>day)return false;
 const differentCheckout=last?.date===day&&last.stay!==useTag(proof.reservationId);
 if(proof.roomMoveId){
   if(proof.sourceRef!==proof.workId+':move:'+proof.roomMoveId)return false;
   const move=relevant.find(row=>row.id===proof.roomMoveId&&row.reservationID===proof.reservationId&&
     row.removedUnits.some(unit=>unit.roomID===id));
   if(!move)return false;
   if(!differentCheckout)return true;
   // Checkout history only records completed stays. A later guest can use the
   // same bed and move out without checking out of the property. Require the
   // exact move to be the final observed move. Later occupancy also needs a fresh release.
   const movedAt=Date.parse(move.detectedAt);
   const occupiedAt=Date.parse(today.lastOccupiedAt?.[id]??'');
   return Boolean(last.stay&&last.segment&&day<=history.through&&move.operatingDate===day&&
     !proof.workId.endsWith('_prior')&&movedAt<at&&
     (occupiedAt<=movedAt||occupiedAt>movedAt&&listedAfterUse(releaseSheet,day,id,occupiedAt,at,today))&&
     Array.isArray(move.toUnits)&&!move.toUnits.some(unit=>unit.roomID===id)&&
     Array.isArray(move.fromUnits)&&move.fromUnits.some(unit=>unit.roomID===id)&&
     relevant.every(row=>row===move||Date.parse(row.detectedAt)<movedAt));
 }
 if(differentCheckout)return false;
 if(proof.sourceRef!==proof.workId)return false;
 if(proof.workId.endsWith('_prior')){
  const release=priorReleases(today,moves).releases[id];
  if(!release&&!last&&proof.reservationId===conditionToken(id,day))return true;
  return !!release&&release.date<day&&release.token===proof.reservationId;
 }
 if(!last)return false;
 if(last.date===day)return last.stay===useTag(proof.reservationId);
 // A later physical inspection can cover an earlier stay when a reservation
 // expires without using the bed. Require both exact history and occupancy.
 const occupiedAt=Date.parse(today.lastOccupiedAt?.[id]??'');
 return Boolean(last.stay&&last.segment&&last.date>=history.from&&last.date<day&&
   Number.isFinite(occupiedAt)&&occupiedAt<at&&operatingDateFor(new Date(occupiedAt))<=last.date);
}

// Only reconsider the gap left after the current map matched the physical
// checklist, requirement and audit record. Preserve the provider's status.
function confirmedVacancyWork(unit:InventoryMapUnit,today:CloudbedsTodaySnapshot,turnovers:CloudbedsWorkItem[]){
 if(!unit.inspectedToday||unit.reason!=='Inspection cannot be tied to the latest unit use'||
    today.completedMapUses?.[unit.unitId]?.date===today.date)return;
 const rows=turnovers.filter(t=>t.roomID===unit.unitId);
 const item=rows[0];
 if(rows.length!==1||item.readinessReason!=='DEPARTURE'||item.roomMoveId||
    item.roomOccupied!==false||item.roomBlocked!==false||item.workReleased!==true)return;
 const departures=today.departures.filter(d=>d.assignedRooms.some(u=>u.roomID===unit.unitId));
 const d=departures[0];
 if(departures.length===1&&d.reservationID===item.reservationID&&d.checkOut===today.date&&
    d.status==='checked_out'&&d.sourceStatus?.toLowerCase()==='confirmed')return item;
}

export async function carryPriorMapInspections(map:InventoryMap,today:CloudbedsTodaySnapshot,turnovers:CloudbedsWorkItem[],unconfirmed:Set<string>,tickets:MaintenanceTicket[],moveDates:ReadonlyMap<string,string>=new Map(),cases:GuestCase[]=[]){
 const history=today.mapUseHistory,activity=today.activity;
 if(!map.current||!history||history.through!==new Date(Date.parse(today.date)-86400000).toISOString().slice(0,10)
    ||!today.completedMapUses||!today.lastOccupiedAt||!activity||!Array.isArray(activity.lateArrivalUnitIds))return map;
 const occupied=exactUnitCounts(activity.inHouseUnitIds,activity.inHouseUnits);
 const incoming=exactUnitCounts(activity.pendingArrivalUnitIds,activity.pendingArrivalUnits);
 if(!occupied||!incoming)return map;
 for(const id of activity.lateArrivalUnitIds)incoming.set(id,(incoming.get(id)??0)+1);
 // A reservation-wide reconciliation reminder is not another physical use.
 // Ignore it for the map only when exact segments rule out a current stay
 // or checkout. Keep the queue, late checkouts and all actual work intact.
 const workUnits=new Set(turnovers.map(item=>item.roomID));
 const historicalReminder=(item:CloudbedsWorkItem)=>{
   const id=item.roomID;
   if(!id||item.kind!=='RECONCILE'||item.entryHold||item.lateCheckoutApprovedAt||item.departureReleaseTime||
      item.releaseState==='LATE_CHECKOUT_HOLD'||item.mappingConfidence==='UNMAPPED'||
      (item.readinessReason!=='OCCUPANCY_CONFLICT'&&item.readinessReason!=='DEPARTURE')||
      item.sourceObservedAt!==today.asOf||map.asOf!==today.asOf||map.date!==today.date||
      !today.turnoverDay||today.turnoverDay.due.includes(id)||today.turnoverDay.blocked.includes(id)||
      today.turnoverDay.unblocked.includes(id)||today.unfinishedReleases?.[id]||
      !Number.isFinite(Date.parse(today.lastOccupiedAt?.[id]??''))||!vacantDespiteAssignment(today,id))return false;
   const last=history.units[id];
   return !!last?.segment&&!!last.stay&&last.date<today.date&&
     (item.readinessReason==='OCCUPANCY_CONFLICT'||last.stay===useTag(item.reservationID));
 };
 const currentWork=new Map<string,CloudbedsWorkItem>();
 // An old automatic hold may be the only thing hiding a saved pass.
 // Keep independent holds and current work out of this historical path.
 const otherHolds=openBedBlockUnitIds(cases.filter(row=>!automaticMoveObservation(row)));
 const heldMoves=new Map<string,number>();
 if(map.date===today.date&&map.asOf===today.asOf&&map.propertyId===today.property.id){
   for(const row of cases){
     const move=automaticMoveObservation(row);
     if(!move)continue;
     const id=move.unitId;
     const room=map.rooms.find(r=>r.units.some(u=>u.unitId===id));
     const unit=room?.units.find(u=>u.unitId===id);
     if(!room||room.mappingUnknown||room.houseHold||!unit?.houseHold||!unit.cloudbedsBlockKnown||
        workUnits.has(id)||otherHolds.has(id))continue;
     if(room.roomId!==move.roomId||move.sourceDate>today.date){otherHolds.add(id);heldMoves.delete(id);continue;}
     const [physical,duplicate]=today.housekeeping.filter(u=>u.roomID===id);
     if(!physical||duplicate||physical.roomOccupied!==false||physical.sourceRoomOccupied===true||
        physical.roomBlocked!==false||bedEntryHold(physical,today.property.id))continue;
     heldMoves.set(id,Math.max(move.observed,heldMoves.get(id)??0));
   }
 }
 const candidates=map.rooms.flatMap(room=>room.units).filter(unit=>{
   const id=unit.unitId;
   if(unit.occupancy!=='VACANT'||unit.cloudbedsBlock||(unit.houseHold&&!heldMoves.has(id))||unit.entryHold||
      (unconfirmed.has(id)&&!moveDates.has(id))||
      occupied.has(id)||(incoming.get(id)??0)>1)return false;
   if(!workUnits.has(id))return heldMoves.has(id)||unit.reason==='Exact released turnover unavailable';
   if(unit.reason==='Exact released turnover unavailable'&&turnovers.filter(t=>t.roomID===id).every(historicalReminder))return true;
   // Only the historical path below can validate a pass after an archived move.
   if(unconfirmed.has(id))return false;
   const item=confirmedVacancyWork(unit,today,turnovers);
   if(!item)return false;
   currentWork.set(id,item);
   return true;
 });
 if(!candidates.length)return map;
 const uses={...history.units};
 mergeUnitUses(uses,today.completedMapUses);
 const candidateIds=new Set(candidates.map(unit=>unit.unitId));
 const latest=await latestMapInspectionReceipts(today.property.id,[...candidateIds]);
 if(!latest.length)return map;
 const ledger=(await getSharedDocument('cloudbeds-room-move-ledger-v1'))?.state as {version?:number;moves?:RoomMoveEvent[]}|undefined;
 if(ledger?.version!==1||!Array.isArray(ledger.moves))return map;
 const moves=ledger.moves;
 const blockedUnits=new Set<string>();
 for(const workId of new Set(tickets.map(ticket=>ticket.sourceWorkId))){
   const unit=workId?.match(/^turnover-\d{4}-\d{2}-\d{2}-(.+?)(?:_prior)?$/)?.[1];
   if(unit&&workId&&activeBlockingTurnoverDefects(tickets,workId).length)blockedUnits.add(unit);
 }
 const sheetScopes=new Map<string,string>();
 const receipts=latest.filter(proof=>{
   const item=currentWork.get(proof.unitId);
   const observed=heldMoves.get(proof.unitId);
   if(observed!==undefined&&(!(Date.parse(proof.verifiedAt)>observed)||
      !Number.isFinite(Date.parse(today.lastOccupiedAt?.[proof.unitId]??''))))return false;
   if(item&&(proof.workId!==item.id||proof.reservationId!==item.reservationID||proof.roomMoveId))return false;
   if(!candidateIds.has(proof.unitId)||blockedUnits.has(proof.unitId))return false;
   if(priorInspectionCoversUse(proof,today,uses,moves))return true;
   const day=workDate(proof),id=proof.unitId;
   const occupiedAt=Date.parse(today.lastOccupiedAt?.[id]??'');
   if(!day||!proof.roomMoveId||uses[id]?.date!==day||!uses[id].segment||workUnits.has(id)||
      !(occupiedAt<Date.parse(proof.verifiedAt))||!moves.some(m=>m.id===proof.roomMoveId&&Date.parse(m.detectedAt)<occupiedAt))return false;
   sheetScopes.set(id,'front-desk-turnover-sheet-'+day);
   return true;
 });
 if(!receipts.length)return map;
 const scopes=[...new Set(receipts.map(proof=>cloudbedsWorkScope(workDate(proof)!)))];
 const [requirements,docs]=await Promise.all([
   listRequirementsBySourceRefs({propertyId:today.property.id,source:'CLOUDBEDS',sourceRefs:receipts.map(p=>p.sourceRef),fresh:true}),
   getSharedDocumentsRaw([...scopes,...new Set(sheetScopes.values())])
 ]);
 const states=new Map(scopes.map(key=>[key,normalizeCloudbedsWorkRecord(docs.get(key)?.state)]));
 const ready=new Map<string,string>();
 for(const proof of receipts){
   const work=states.get(cloudbedsWorkScope(workDate(proof)!))?.[proof.workId];
   const moveDate=moveDates.get(proof.unitId);
   if(unconfirmed.has(proof.unitId)&&(!moveDate||workDate(proof)!<=moveDate))continue;
   const sheet=sheetScopes.get(proof.unitId);
   if(sheet&&!priorInspectionCoversUse(proof,today,uses,moves,docs.get(sheet)?.state))continue;
   if((sheet||unconfirmed.has(proof.unitId)||heldMoves.has(proof.unitId))&&
      (!work?.verifier||work.verifier!==work.acceptance?.verifiedBy))continue;
   const requirement=requirements.find(r=>r.id===proof.requirementId&&r.sourceRef===proof.sourceRef);
   if(work?.status==='VERIFIED'&&work.acceptance?.verifiedAt===proof.verifiedAt&&requirement?.status==='VERIFIED'
     &&requirement.policy.standardId===TURNOVER_STANDARD_KEY&&requirement.policy.standardVersion===1)ready.set(proof.unitId,proof.verifiedAt);
 }
 return {...map,rooms:map.rooms.map(room=>({...room,units:room.units.map(unit=>ready.has(unit.unitId)?
   {...unit,...(heldMoves.has(unit.unitId)?{houseHold:false,moveInspectionAt:ready.get(unit.unitId)}:{}),
    inspectedToday:operatingDateFor(new Date(ready.get(unit.unitId)!))===today.date,state:incoming.has(unit.unitId)?'INCOMING' as const:'VACANT' as const,reason:'Inspection passed after last use'}:unit)}))};
}
