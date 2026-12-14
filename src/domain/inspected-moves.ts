import type {GuestCase} from './types';
import {automaticRoomMoveIdentity} from './commissioning-room-move';
import {routineRoomMoveTurnover} from './room-move-presentation';
import {inventoryMapCurrent,type InventoryMap} from './house-inventory-map-presentation';

// Only an untouched observation can expire. Never remove a staff hold by unit ID alone.
export function automaticMoveObservation(row:GuestCase){
 const identity=automaticRoomMoveIdentity(row);
 const observed=Date.parse(row.time);
 if(!identity||row.cleaningObstruction||!routineRoomMoveTurnover(row)||!Number.isFinite(observed))return;
 return {...identity,roomId:row.roomId,observed};
}

// Reuse the server's receipt decision only for the same current read. This is
// presentation evidence, never authority to accept an inspection or edit a case.
export function inspectedMoves(map:InventoryMap|undefined|null,asOf:string,now:number){
 const passes=new Map<string,{roomId:string;at:number}>();
 if(!map?.current||map.asOf!==asOf||!inventoryMapCurrent(map,now))return passes;
 for(const room of map.rooms){
  if(room.houseHold||room.mappingUnknown)continue;
  for(const unit of room.units){
   if(!unit.moveInspectionAt||unit.houseHold||unit.entryHold||unit.cloudbedsBlock||!unit.cloudbedsBlockKnown||
      unit.occupancy!=='VACANT'||!['INCOMING','VACANT'].includes(unit.state))continue;
   const at=Date.parse(unit.moveInspectionAt);
   if(at<=Date.parse(asOf))passes.set(unit.unitId,{roomId:room.roomId,at});
  }
 }
 return passes;
}

export function inspectedMoveCase(row:GuestCase,passes:ReturnType<typeof inspectedMoves>){
 const move=automaticMoveObservation(row);
 if(!move)return false;
 const pass=passes.get(move.unitId);
 return !!pass&&pass.roomId===move.roomId&&pass.at>move.observed;
}
