import type {InventoryMap,MapInspectionProof} from '@/domain/house-inventory-map-presentation';
import {exactUnitCounts} from '@/domain/room-physical-state';
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord,type CloudbedsWorkItem} from '@/domain/cloudbeds-work';
import {operatingDateFor} from '@/domain/operating-day';
import {physicalInHouseRoomMove,type RoomMoveEvent} from '@/domain/room-move';
import type {MaintenanceTicket} from '@/domain/tools';
import {activeBlockingTurnoverDefects} from '@/domain/housekeeping-defects';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {latestMapInspectionReceipts,listRequirementsBySourceRefs} from './binding-store';
import {getSharedDocument,getSharedDocumentsRaw} from './house-store';
import {mergeUnitUses,useTag,type UnitUse} from './map-unit-use';
import {TURNOVER_STANDARD_KEY} from './turnover-three-s';

function workDate(proof:MapInspectionProof){
 const date=proof.workId?.slice('turnover-'.length,'turnover-'.length+10);
 return /^\d{4}-\d{2}-\d{2}$/.test(date)&&proof.workId===`turnover-${date}-${proof.unitId}`?date:null;
}

export function priorInspectionCoversUse(proof:MapInspectionProof,today:CloudbedsTodaySnapshot,uses:Record<string,UnitUse>,moves:RoomMoveEvent[]){
 const history=today.mapUseHistory,at=Date.parse(proof.verifiedAt);
 if(!history||!Number.isFinite(at)||at>Date.parse(today.asOf)||proof.propertyId!==today.property.id)return false;
 const day=workDate(proof),id=proof.unitId;
 if(!day||day<history.from||day>today.date||day>operatingDateFor(new Date(at))||!proof.reservationId)return false;
 if(Date.parse(today.lastOccupiedAt?.[id]??'')>=at)return false;
 // The move ledger retains its most recent 300 moves. A truncated interval
 // cannot independently rule out another use of this physical bed.
 if(moves.length>=300&&!(Date.parse(moves[0].detectedAt)<at))return false;
 const relevant=moves.filter(move=>physicalInHouseRoomMove(move)&&[...move.addedUnits,...move.removedUnits].some(unit=>unit.roomID===id));
 if(relevant.some(move=>!(Date.parse(move.detectedAt)<=at)))return false;
 const last=uses[id];
 if(last&&(last.date>day||last.date===day&&last.stay!==useTag(proof.reservationId)))return false;
 if(proof.roomMoveId)return proof.sourceRef===proof.workId+':move:'+proof.roomMoveId && relevant.some(move=>
   move.id===proof.roomMoveId&&move.reservationID===proof.reservationId&&move.removedUnits.some(unit=>unit.roomID===id));
 return proof.sourceRef===proof.workId&&last?.date===day&&last.stay===useTag(proof.reservationId);
}

export async function carryPriorMapInspections(map:InventoryMap,today:CloudbedsTodaySnapshot,turnovers:CloudbedsWorkItem[],unconfirmed:Set<string>,tickets:MaintenanceTicket[]){
 const history=today.mapUseHistory,activity=today.activity;
 if(!map.current||!history||history.through!==new Date(Date.parse(today.date)-86400000).toISOString().slice(0,10)
    ||!today.completedMapUses||!today.lastOccupiedAt||!activity||!Array.isArray(activity.lateArrivalUnitIds))return map;
 const occupied=exactUnitCounts(activity.inHouseUnitIds,activity.inHouseUnits);
 const incoming=exactUnitCounts(activity.pendingArrivalUnitIds,activity.pendingArrivalUnits);
 if(!occupied||!incoming)return map;
 for(const id of activity.lateArrivalUnitIds)incoming.set(id,(incoming.get(id)??0)+1);
 const workUnits=new Set(turnovers.map(item=>item.roomID));
 const candidates=map.rooms.flatMap(room=>room.units).filter(unit=>unit.occupancy==='VACANT'&&!unit.cloudbedsBlock&&!unit.houseHold&&
   unit.reason==='Exact released turnover unavailable'&&!workUnits.has(unit.unitId)&&!unconfirmed.has(unit.unitId)&&
   !occupied.has(unit.unitId)&&(incoming.get(unit.unitId)??0)<=1);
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
   const unit=workId?.match(/^turnover-\d{4}-\d{2}-\d{2}-(.+)$/)?.[1];
   if(unit&&workId&&activeBlockingTurnoverDefects(tickets,workId).length)blockedUnits.add(unit);
 }
 const receipts=latest.filter(proof=>candidateIds.has(proof.unitId)&&!blockedUnits.has(proof.unitId)&&priorInspectionCoversUse(proof,today,uses,moves));
 if(!receipts.length)return map;
 const scopes=[...new Set(receipts.map(proof=>cloudbedsWorkScope(workDate(proof)!)))];
 const [requirements,docs]=await Promise.all([
   listRequirementsBySourceRefs({propertyId:today.property.id,source:'CLOUDBEDS',sourceRefs:receipts.map(p=>p.sourceRef),fresh:true}),
   getSharedDocumentsRaw(scopes)
 ]);
 const states=new Map([...docs].map(([key,doc])=>[key,normalizeCloudbedsWorkRecord(doc.state)]));
 const ready=new Map<string,boolean>();
 for(const proof of receipts){
   const work=states.get(cloudbedsWorkScope(workDate(proof)!))?.[proof.workId];
   const requirement=requirements.find(r=>r.id===proof.requirementId&&r.sourceRef===proof.sourceRef);
   if(work?.status==='VERIFIED'&&work.acceptance?.verifiedAt===proof.verifiedAt&&requirement?.status==='VERIFIED'
     &&requirement.policy.standardId===TURNOVER_STANDARD_KEY&&requirement.policy.standardVersion===1)ready.set(proof.unitId,operatingDateFor(new Date(proof.verifiedAt))===today.date);
 }
 return {...map,rooms:map.rooms.map(room=>({...room,units:room.units.map(unit=>ready.has(unit.unitId)?
   {...unit,inspectedToday:ready.get(unit.unitId)!,state:incoming.has(unit.unitId)?'INCOMING' as const:'VACANT' as const,reason:'Inspection passed after last use'}:unit)}))};
}
