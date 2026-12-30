import {operatingDateFor} from './operating-day';
export const INVENTORY_MAP_PROPERTY='8335835769864192';
export type InventoryMapState='OCCUPIED'|'INCOMING'|'ASSIGNED'|'VACANT'|'CLEANING'|'INSPECTION'|'BLOCKED'|'UNKNOWN';
export const inventoryMapLabels:Record<Exclude<InventoryMapState,'ASSIGNED'>,string>={OCCUPIED:'Checked in',INCOMING:'Awaiting arrival · ready',VACANT:'Ready to assign · inspected',CLEANING:'Cleaning pending / underway',INSPECTION:'Awaiting inspection',BLOCKED:'Cloudbeds block',UNKNOWN:'State unconfirmed'};
/** Private server proof; never send reservation/requirement identifiers to the map. */
export type MapInspectionProof={propertyId:string;workId:string;unitId:string;reservationId:string;sourceRef:string;requirementId:string;verifiedAt:string;roomMoveId:string|null};
export type InventoryMapUnit={inspectionAnchor?:string;unitId:string;bedNumber:number|null;state:InventoryMapState;entryHold?:string;moveInspectionAt?:string;releasePending?:boolean;cloudbedsBlock:boolean;cloudbedsBlockKnown?:boolean;pendingArrivalCount?:number|null;houseHold:boolean;inspectedToday:boolean;occupancy?:'OCCUPIED'|'VACANT'|'INCOMPLETE';reason:string;inspectionChange?:{at:number;state:'CLEANING'|'INSPECTION'}};
export type InventoryMapRoom={roomId:string;units:InventoryMapUnit[];mappingUnknown:boolean;houseHold?:true};
export type InventoryMap={propertyId:typeof INVENTORY_MAP_PROPERTY;date:string;asOf:string;confirmedAt:string;rooms:InventoryMapRoom[];unplacedUnits:number;current:boolean;workRevision?:number;unlocatedHolds?:number;observedOccupancy?:{occupied:number;vacant:number;unknown:number}};
const stamp=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):NaN;
const date=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function inventoryMapCurrent(map:Pick<InventoryMap,'asOf'|'confirmedAt'|'date'>,now:number){const source=stamp(map.asOf),confirmed=stamp(map.confirmedAt),calendar=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));return date(map.date)&&(map.date===operatingDateFor(new Date(now))||map.date===calendar)&&source<=confirmed&&confirmed<=now&&now-source<=300000&&now-confirmed<=300000;}

/** The map, inspection list and current print use the same unresolved-unit decision.
 * Review rows are informational only and never grant permission to enter or release. */
export function bedReviewReason(unit:InventoryMapUnit){
 if(unit.cloudbedsBlock||unit.occupancy==='OCCUPIED'||unit.state==='OCCUPIED')return;
 if(unit.entryHold)return unit.entryHold;
 if(unit.houseHold&&unit.occupancy==='VACANT')return 'House OS hold';
 if(unit.state!=='ASSIGNED'&&!(unit.state==='UNKNOWN'&&unit.releasePending))return;
 if(unit.occupancy!=='VACANT')return 'Confirm vacancy in Cloudbeds';
 if(unit.inspectedToday)return 'Check inspection records';
 return unit.pendingArrivalCount===1?'Arrival assigned · check inspection':'Confirm release and inspection';
}

export function preferredInventoryMap(canonical:InventoryMap|null|undefined, physical:InventoryMap, now:number) {
 if(canonical?.propertyId!==INVENTORY_MAP_PROPERTY)return physical;
 const physicalCurrent=physical.current&&inventoryMapCurrent(physical,now);
 if(canonical.date!==physical.date&&physicalCurrent)return physical;
 // An occupancy-only refresh cannot undo a saved inspection. Apply newly observed
 // blocks and changed physical occupancy only to the exact unit they concern.
 const newer=physicalCurrent&&canonical.date===physical.date&&Date.parse(physical.asOf)>Date.parse(canonical.asOf);
 const physicalUnits=new Map(physical.rooms.flatMap(room=>room.units.map(unit=>[unit.unitId,unit] as const)));
 let changed=false;
 const rooms=canonical.rooms.map(room=>{
  const units=room.units.map(unit=>{
   const live=physicalUnits.get(unit.unitId);
   if(!live)return unit;
   const blockKnown=live.cloudbedsBlock||live.cloudbedsBlockKnown===true;
   const blockChanged=blockKnown&&live.cloudbedsBlock!==unit.cloudbedsBlock;
   // Earlier snapshots can already prove a single inspected arrival or an inspected free bed.
   const previousCount=unit.pendingArrivalCount??(unit.state==='INCOMING'?1:unit.state==='VACANT'?0:unit.pendingArrivalCount);
   const assignmentChanged=['UNKNOWN','ASSIGNED','INCOMING','VACANT'].includes(unit.state)
    && live.pendingArrivalCount!==undefined&&live.pendingArrivalCount!==previousCount;
   if(newer&&(unit.entryHold!==live.entryHold||blockChanged||assignmentChanged||live.occupancy!==undefined&&live.occupancy!==unit.occupancy)){
    changed=true;
    return {...live,houseHold:unit.houseHold||live.houseHold,cloudbedsBlock:blockKnown?live.cloudbedsBlock:unit.cloudbedsBlock};
   }
   if(live.houseHold&&!unit.houseHold){changed=true;return {...unit,houseHold:true};}
   return unit;
  });
  return {...room,units};
 });
 return changed?{...canonical,rooms}:canonical;
}
