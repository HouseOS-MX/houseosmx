import {operatingDateFor} from './operating-day';
export const INVENTORY_MAP_PROPERTY='8335835769864192';
export type InventoryMapState='OCCUPIED'|'INCOMING'|'VACANT'|'CLEANING'|'INSPECTION'|'BLOCKED'|'UNKNOWN';
export const inventoryMapLabels:Record<InventoryMapState,string>={OCCUPIED:'Checked in',INCOMING:'Awaiting arrival · ready',VACANT:'Ready to assign · inspected',CLEANING:'Cleaning pending / underway',INSPECTION:'Awaiting inspection',BLOCKED:'Assignment blocked',UNKNOWN:'State unconfirmed'};
/** Private server proof; never send reservation/requirement identifiers to the map. */
export type MapInspectionProof={propertyId:string;workId:string;unitId:string;reservationId:string;sourceRef:string;requirementId:string;verifiedAt:string;roomMoveId:string|null};
export type InventoryMapUnit={unitId:string;bedNumber:number|null;state:InventoryMapState;cloudbedsBlock:boolean;houseHold:boolean;inspectedToday:boolean;occupancy?:'OCCUPIED'|'VACANT'|'INCOMPLETE';reason:string;inspectionChange?:{at:number;state:'CLEANING'|'INSPECTION'}};
export type InventoryMapRoom={roomId:string;units:InventoryMapUnit[];mappingUnknown:boolean;houseHold?:true};
export type InventoryMap={propertyId:typeof INVENTORY_MAP_PROPERTY;date:string;asOf:string;confirmedAt:string;rooms:InventoryMapRoom[];unplacedUnits:number;current:boolean;unlocatedHolds?:number;observedOccupancy?:{occupied:number;vacant:number;unknown:number}};
const stamp=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):NaN;
const date=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function inventoryMapCurrent(map:Pick<InventoryMap,'asOf'|'confirmedAt'|'date'>,now:number){const source=stamp(map.asOf),confirmed=stamp(map.confirmedAt),calendar=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));return date(map.date)&&(map.date===operatingDateFor(new Date(now))||map.date===calendar)&&source<=confirmed&&confirmed<=now&&now-source<=300000&&now-confirmed<=300000;}

export function preferredInventoryMap(canonical:InventoryMap|null|undefined, physical:InventoryMap, now:number) {
 if (canonical?.propertyId!==INVENTORY_MAP_PROPERTY) return physical;
 if (canonical.current && inventoryMapCurrent(canonical,now) && (!physical.current || Date.parse(canonical.asOf)>=Date.parse(physical.asOf))) return canonical;
 if (physical.current && inventoryMapCurrent(physical,now)) return physical;
 return canonical ?? physical;
}
