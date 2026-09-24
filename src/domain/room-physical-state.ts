export type PhysicalUnitLike={
 roomOccupied:boolean;
 roomCondition:string;
 roomBlocked:boolean;
 occupancyState?:"OCCUPIED"|"VACANT"|"INCOMPLETE";
};

export function physicalOccupancyState(unit:PhysicalUnitLike){return unit.occupancyState??(unit.roomOccupied?"OCCUPIED":"VACANT");}
export function physicalUnitAxes(unit:PhysicalUnitLike,blocked=unit.roomBlocked){
 const occupancy=physicalOccupancyState(unit);
 const readiness=(unit.roomCondition||"UNKNOWN").toUpperCase();
 return`Guest ${occupancy} · Readiness ${readiness} · Inventory ${blocked?"BLOCKED":"AVAILABLE"}`;
}
