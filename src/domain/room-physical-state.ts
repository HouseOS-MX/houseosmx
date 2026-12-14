export type PhysicalUnitLike={
 roomOccupied:boolean;
 roomCondition:string;
 roomBlocked:boolean;
 occupancyState?:"OCCUPIED"|"VACANT"|"INCOMPLETE";
};

/** A Cloudbeds service restriction is an entry hold, never an inventory block or an inspection. */
export function bedEntryHold(unit:{doNotDisturb?:boolean;refusedService?:boolean;blockKnown?:boolean}){
 if(unit.doNotDisturb)return 'Do Not Disturb';
 if(unit.refusedService)return 'Service refused';
 if(unit.blockKnown===false)return 'Block status unknown';
 return undefined;
}

export function physicalOccupancyState(unit:PhysicalUnitLike){return unit.occupancyState??(unit.roomOccupied?"OCCUPIED":"VACANT");}
export function exactUnitCounts(ids:unknown,total:unknown){
 if(!Array.isArray(ids)||ids.length!==total||!ids.every(id=>typeof id==='string'&&id.trim().length>0))return null;
 const counts=new Map<string,number>();
 for(const id of ids)counts.set(id,(counts.get(id)??0)+1);
 return counts;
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
