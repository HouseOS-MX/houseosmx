import type {CloudbedsActivity} from './cloudbeds-activity';

export type PhysicalUnitLike={
 roomOccupied:boolean;
 roomCondition:string;
 roomBlocked:boolean;
 occupancyState?:"OCCUPIED"|"VACANT"|"INCOMPLETE";
};

// Apapacho does not use Cloudbeds DND. Keep the provider record intact and
// apply the exception only to this property, never to a staff-recorded hold.
export function usesCloudbedsDnd(propertyId:string|undefined){
 return propertyId!=='8335835769864192';
}

type ServiceFlags={doNotDisturb?:boolean;refusedService?:boolean};
export function cloudbedsServiceHold(unit:ServiceFlags,propertyId:string|undefined){
 if(unit.doNotDisturb&&usesCloudbedsDnd(propertyId))return 'Do Not Disturb';
 if(unit.refusedService)return 'Service refused';
 return undefined;
}

export function bedEntryHold(unit:ServiceFlags&{blockKnown?:boolean},propertyId:string|undefined){
 return cloudbedsServiceHold(unit,propertyId)??(unit.blockKnown===false?'Block status unknown':undefined);
}

export function physicalOccupancyState(unit:PhysicalUnitLike){return unit.occupancyState??(unit.roomOccupied?"OCCUPIED":"VACANT");}
export function exactUnitCounts(ids:unknown,total:unknown){
 if(!Array.isArray(ids)||ids.length!==total||!ids.every(id=>typeof id==='string'&&id.trim().length>0))return null;
 const counts=new Map<string,number>();
 for(const id of ids)counts.set(id,(counts.get(id)??0)+1);
 return counts;
}

// Count only known physical assignments. Never infer unassigned segments from a
// short or missing ID list, or from the broader all-arrivals diagnostic alone.
export function pendingArrivalCounts(activity?:CloudbedsActivity|null){
 const total=activity?.pendingArrivalUnits;
 if(total==null||!Number.isSafeInteger(total))return null;
 const unassigned=activity?.unassignedPendingArrivalUnits??0;
 if(!Number.isSafeInteger(unassigned)||unassigned<0||
    unassigned>(activity?.diagnostics?.arrivals?.unassignedUnits??0))return null;
 return exactUnitCounts(activity?.pendingArrivalUnitIds,total-unassigned);
}

export function currentBedOccupancy(unit:PhysicalUnitLike&{occupancyBasis?:string},activeSegments:number){
 const occupancy=physicalOccupancyState(unit);
 if(activeSegments>1||(activeSegments===1&&occupancy==='VACANT'))return 'INCOMPLETE' as const;
 // Whole-reservation room lists can include an earlier bed after a move.
 if(occupancy==='INCOMPLETE'&&unit.occupancyBasis==='CONTRADICTORY'&&activeSegments===1)return 'OCCUPIED' as const;
 return occupancy;
}
export function physicalUnitAxes(unit:PhysicalUnitLike,blocked=unit.roomBlocked,unconfirmed=false){
 const occupancy=physicalOccupancyState(unit);
 const readiness=unconfirmed?'UNCONFIRMED · commissioning history is not verification':(unit.roomCondition||"UNKNOWN").toUpperCase();
 return`Guest ${occupancy} · Readiness ${readiness} · Inventory ${blocked?"BLOCKED":"AVAILABLE"}`;
}

export function confirmedUnitCheckIn(unit:PhysicalUnitLike&{occupancyBasis?:string},segments:number|undefined){
 return segments===1&&currentBedOccupancy(unit,segments)==='OCCUPIED';
}
