import {effectiveCloudbedsWorkState} from '@/domain/cloudbeds-readiness';
import {apapacho} from '@/config/properties/apapacho';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import type {CloudbedsTodaySnapshot,CloudbedsStay} from '@/server/cloudbeds';
import type {CloudbedsWorkItem,CloudbedsWorkState} from './cloudbeds-work';
import {turnoverAcceptanceRecord} from './turnover-acceptance';
import {bedAwaitsInspection,nextTurnoverTrainingBoundary,type TurnoverTrainingContext} from './turnover-training';
import {canonicalHousekeepingActionDateAllowed} from './housekeeping-day-view';
import {operatingDateFor} from './operating-day';
import {bedEntryHold,currentBedOccupancy,exactUnitCounts,pendingArrivalCounts} from './room-physical-state';
import {cloudbedsRequirementSourceRef} from './cloudbeds-work';

export * from './house-inventory-map-presentation';
import {INVENTORY_MAP_PROPERTY,inventoryMapCurrent,type InventoryMap,type InventoryMapUnit,type MapInspectionProof,type InventoryMapState} from './house-inventory-map-presentation';
const stamp=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):NaN;
const status=(v:string)=>v.trim().toLowerCase().replaceAll('-','_').replaceAll(' ','_');
const terminal=new Set(['canceled','cancelled','no_show','checked_out']);
const pending=new Set(['confirmed','not_confirmed','unconfirmed','not_checked_in','reserved']);
const active=new Set(['checked_in','in_house','inhouse']);
const sourceStatus=(stay:CloudbedsStay)=>status(stay.sourceStatus??stay.status);
const onUnit=(s:CloudbedsStay,id:string)=>Array.isArray(s.assignedRooms)&&s.assignedRooms.some(u=>u.roomID===id);
const date=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
// Group reservations retain old bed assignments. Only the exact physical
// segments and the original housekeeping flag can establish vacancy here.
// This does not establish a checkout, clear a restriction or prove readiness.
export function vacantDespiteAssignment(p:CloudbedsTodaySnapshot,id:string){
 const a=p.activity;
 if(!a||!p.counts.housekeepingAvailable||!id||p.property.id!==INVENTORY_MAP_PROPERTY||
    ![a.diagnostics?.inHouse,a.diagnostics?.departures].every(d=>d?.state==='COMPLETE'&&d.unassignedUnits===0)||
    a.diagnostics?.arrivals?.state!=='COMPLETE'||a.diagnostics.arrivals.unassignedUnits!==(a.unassignedPendingArrivalUnits??0)||
    !Array.isArray(a.checkoutUnitIds)||a.checkoutUnitIds.includes(id)||a.unusedDepartureUnitIds?.includes(id)||
    !Array.isArray(a.lateArrivalUnitIds))return false;
 const occupied=exactUnitCounts(a.inHouseUnitIds,a.inHouseUnits);
 const pending=pendingArrivalCounts(a);
 if(!occupied||occupied.has(id)||!pending||(pending.get(id)??0)+a.lateArrivalUnitIds.filter(x=>x===id).length>1)return false;
 const [u,duplicate]=p.housekeeping.filter(row=>row.roomID===id);
 if(!u||duplicate||u.roomBlocked!==false||bedEntryHold(u,p.property.id))return false;
 return u.occupancyBasis==='CONTRADICTORY'&&u.roomOccupied===false&&u.sourceRoomOccupied!==true||
   u.occupancyBasis==='CURRENT_IN_HOUSE'&&u.sourceRoomOccupied===false;
}
export function buildHouseInventoryMap(input:{today:CloudbedsTodaySnapshot|null;confirmedAt:string|null;current:boolean;workCurrent:boolean;training?:TurnoverTrainingContext|null;governanceIssues?:ReadonlySet<string>;holds:ReadonlySet<string>;holdsKnown:boolean;roomHolds:ReadonlySet<string>;turnover:CloudbedsWorkItem[];work:Record<string,CloudbedsWorkState>;requirementIds:ReadonlyMap<string,string>;unconfirmed:ReadonlySet<string>;proofs:MapInspectionProof[];now:number}):InventoryMap{
 const p=input.today,base={propertyId:INVENTORY_MAP_PROPERTY as typeof INVENTORY_MAP_PROPERTY,date:p?.date||'',asOf:p?.asOf||'',confirmedAt:input.confirmedAt||''};
 const current=Boolean(p?.property?.id===INVENTORY_MAP_PROPERTY&&p.counts?.housekeepingAvailable===true&&input.current&&inventoryMapCurrent(base,input.now));
 // Inspection today is a saved fact, independent of continued queue membership.
 // Current readiness still requires the separate exact current-work proof below.
 const inspectedUnits=new Set(input.proofs.filter(e=>{
  const saved=input.work[e.workId],receipt=saved?.status==='VERIFIED'?turnoverAcceptanceRecord(saved.acceptance):null,at=stamp(receipt?.verifiedAt);
  return e.propertyId===INVENTORY_MAP_PROPERTY&&['','_prior'].some(suffix=>e.workId==='turnover-'+p?.date+'-'+e.unitId+suffix)&&receipt&&e.verifiedAt===receipt.verifiedAt&&at<=input.now&&operatingDateFor(new Date(at))===p?.date;
 }).map(e=>e.unitId));
 const pendingPairs=new Set<string>();let assignmentShape=Boolean(p&&Array.isArray(p.arrivals));
 for(const s of p?.arrivals||[]){const st=sourceStatus(s);if(terminal.has(st)||active.has(st))continue;if(!pending.has(st)||s.checkIn!==p?.date||!date(s.checkOut)||s.checkOut!<=p.date||!Array.isArray(s.assignedRooms)||s.assignedRooms.length===0||!s.reservationID){assignmentShape=false;continue}for(const u of s.assignedRooms){if(!u.roomID)assignmentShape=false;else pendingPairs.add(JSON.stringify([s.reservationID,u.roomID]))}}
 // Unit coverage is independent of missing guest-level demographics/counts.
 const expected=p?.activity?.pendingArrivalUnits;
 // New snapshots carry the physical units counted by the PMS activity calculation.
 // A reservation can be checked in while another bed on it is still awaiting arrival.
 const segmentIds=p?.activity?.pendingArrivalUnitIds;
 const todayCounts=pendingArrivalCounts(p?.activity);
 const lateIds=p?.activity?.lateArrivalUnitIds;
 const segmentCounts=todayCounts&&lateIds!==null?new Map(todayCounts):null;
 if(segmentCounts)for(const id of lateIds??[])segmentCounts.set(id,(segmentCounts.get(id)??0)+1);
 const currentCounts=exactUnitCounts(p?.activity?.inHouseUnitIds,p?.activity?.inHouseUnits);
 function mapOccupancy(unit:CloudbedsTodaySnapshot['housekeeping'][number]){
  const count=currentCounts?.get(unit.roomID)??0;
  // The reservation-level overlay can include a bed the guest has already left.
  if(unit.occupancyBasis==='CONTRADICTORY'&&vacantDespiteAssignment(p!,unit.roomID))return 'VACANT';
  if(currentCounts&&count===0&&unit.occupancyBasis==='CURRENT_IN_HOUSE')
   return unit.sourceRoomOccupied===false?'VACANT':'INCOMPLETE';
  if(!currentCounts&&unit.occupancyBasis==='CURRENT_IN_HOUSE'&&unit.sourceRoomOccupied===false)return 'INCOMPLETE';
  return currentBedOccupancy(unit,count);
 }
 const arrivalCoverage=Boolean(assignmentShape&&Number.isSafeInteger(expected)&&expected!>=0&&pendingPairs.size===expected&&p?.activity?.diagnostics?.arrivals?.unassignedUnits===0);
 const all=p?.housekeeping||[],byId=new Map<string,number>();for(const u of all)byId.set(u.roomID,(byId.get(u.roomID)||0)+1);
 const mapped=all.map(unit=>({unit,mapping:mapCloudbedsUnit(unit.roomID,unit.roomName)}));
 const rooms=apapacho.rooms.map(room=>{
  const rows=[...new Map(mapped.filter(x=>x.mapping.houseRoomId===room.id).map(x=>[x.unit.roomID,x])).values()],bedNumbers=new Map<number|null,number>();for(const r of rows)bedNumbers.set(r.mapping.bedNumber,(bedNumbers.get(r.mapping.bedNumber)||0)+1);
  const mappingUnknown=room.kind==='PRIVATE'?rows.length!==1:rows.length===0||rows.some(r=>r.mapping.bedNumber===null||r.mapping.bedNumber<1||bedNumbers.get(r.mapping.bedNumber)!==1);
  // An ambiguous private-room mapping cannot manufacture multiple assignable units.
  const exact=room.kind==='PRIVATE'&&rows.length!==1?[]:rows;
  const units=exact.map(({unit:u,mapping}):InventoryMapUnit=>{
   const occupancy=mappingUnknown||byId.get(u.roomID)!==1?'INCOMPLETE' as const:mapOccupancy(u);
   const cloudbedsBlock=u.roomBlocked===true,houseHold=input.holds.has(u.roomID)||input.roomHolds.has(room.id);
   const exactUnit=current&&!mappingUnknown&&byId.get(u.roomID)===1;
   const pendingArrivalCount=exactUnit&&segmentCounts?(segmentCounts.get(u.roomID)??0):null;
   // The arrival segment proves a reservation for this unit independently of inspection.
   // Split stays can still reference this bed on older reservation-level room lists.
   const incomingOnly=pendingArrivalCount===1&&currentCounts!==null&&!currentCounts.has(u.roomID)
    &&u.roomBlocked===false&&!houseHold&&(occupancy==='VACANT'||occupancy==='INCOMPLETE'&&u.occupancyBasis==='CONTRADICTORY'&&u.roomOccupied===false);
   const entryHold=exactUnit&&occupancy!=='OCCUPIED'?bedEntryHold(u,p?.property?.id):undefined;
   const releasePending=exactUnit&&occupancy==='VACANT'&&Boolean(p?.unfinishedReleases?.[u.roomID]||
    p?.completedMapUses?.[u.roomID]?.date===p?.date||input.turnover.some(t=>t.roomID===u.roomID&&t.kind==='TURNOVER'&&t.workReleased));
   const result=(state:InventoryMapState,reason:string,inspectedToday=inspectedUnits.has(u.roomID))=>({
    unitId:u.roomID,...(entryHold?{entryHold}:{}),...(releasePending?{releasePending:true}:{}),bedNumber:room.kind==='PRIVATE'?null:mapping.bedNumber,
    state:state==='UNKNOWN'&&incomingOnly?'ASSIGNED' as const:state,pendingArrivalCount,cloudbedsBlock,
    cloudbedsBlockKnown:typeof u.roomBlocked==='boolean',houseHold,inspectedToday,occupancy,reason
   });
   if(houseHold)return result('BLOCKED','House OS hold · assignment prohibited');
   if(!current)return result('UNKNOWN','Current property/date/source evidence unavailable');
   if(cloudbedsBlock)return result('BLOCKED','Cloudbeds block · assignment prohibited');
   if(mappingUnknown||byId.get(u.roomID)!==1)return result('UNKNOWN','Physical unit mapping ambiguous');
   const items=input.turnover.filter(t=>t.roomID===u.roomID&&t.kind==='TURNOVER'),item=items.length===1?items[0]:undefined,record=item?input.work[item.id]:undefined;
   const w=item?.conditionCheck&&record?effectiveCloudbedsWorkState(item,record):record;
   const acceptance=w?.status==='VERIFIED'?turnoverAcceptanceRecord(w.acceptance):null;
   const proofs=acceptance&&item?input.proofs.filter(e=>e.propertyId===INVENTORY_MAP_PROPERTY&&e.unitId===u.roomID&&e.workId===item.id&&e.sourceRef===cloudbedsRequirementSourceRef(item)&&e.reservationId===item.reservationID&&e.verifiedAt===acceptance.verifiedAt&&e.requirementId===input.requirementIds.get(item.id)&&e.roomMoveId===(item.roomMoveId||null)):[];
   const verifiedAt=stamp(acceptance?.verifiedAt),inspectedToday=inspectedUnits.has(u.roomID),currentInspection=proofs.length>0&&verifiedAt<=input.now&&canonicalHousekeepingActionDateAllowed(p!.date,new Date(verifiedAt));
   if(occupancy==='OCCUPIED')return result('OCCUPIED','Current checked-in occupancy',inspectedToday);
   if(entryHold)return result('UNKNOWN',entryHold);
   if(occupancy!=='VACANT')return result('UNKNOWN','Occupancy unresolved',inspectedToday);
   // inventoryMapCurrent already checks both CDMX clocks. workCurrent requires
   // the exact queue date, current House controls and fresh physical evidence.
   if(!input.workCurrent)return result('UNKNOWN','Dated inspection/readiness source unavailable',inspectedToday);
   if(!input.holdsKnown||typeof u.roomBlocked!=='boolean')return result('UNKNOWN','Hold or governed readiness evidence unconfirmed',inspectedToday);
   if(!item||item.workReleased!==true||item.roomOccupied===true||item.roomBlocked===true||items.length!==1)return result('UNKNOWN','Exact released turnover unavailable',inspectedToday);
   if(currentCounts?currentCounts.has(u.roomID):!Array.isArray(p!.inHouse)||p!.inHouse.some(s=>onUnit(s,u.roomID)&&active.has(sourceStatus(s))))return result('UNKNOWN','Current stay conflicts with vacancy',inspectedToday);
   if (!w || ['OPEN','IN_PROGRESS','REJECTED','SUBMITTED'].includes(w.status)) {
    const saved=w??{status:'OPEN',evidence:[]};
    const awaiting=(time:number)=>bedAwaitsInspection(item,saved,input.training,new Date(time),false,saved.status!=='REJECTED');
    const inspection=awaiting(input.now);
    const row=inspection?result('INSPECTION',saved.status==='REJECTED'?'Reinspect after rework':'Awaiting physical inspection'):result('CLEANING',saved.status==='REJECTED'?'Inspection failed; rework required':'Turnover pending or underway');
    // Keep an open panel in step with Reception through a handoff while the same source is current.
    const boundary=input.training&&nextTurnoverTrainingBoundary(new Date(input.now));
    if (boundary && inventoryMapCurrent(base,boundary) && boundary-Date.parse(input.training!.asOf)<=300000 && awaiting(boundary)!==inspection) {
     return {...row,inspectionChange:{at:boundary,state:inspection?'CLEANING':'INSPECTION'}};
    }
    return row;
   }
   // A confirmed release remains work while its backing record catches up.
   // That record is still mandatory for signing off or displaying readiness.
   if(input.governanceIssues?.has(item.id))return result('UNKNOWN','Current turnover linkage unavailable',inspectedToday);
   if(input.unconfirmed.has(u.roomID)||!acceptance||!currentInspection)return result('UNKNOWN','Exact current turnover inspection proof unavailable');
   const departures=p!.departures.filter(s=>onUnit(s,u.roomID)&&!['canceled','cancelled','no_show'].includes(sourceStatus(s)));
   const useKnown=item.readinessReason==='PRIOR_RELEASE'?item.reservationID===p!.unfinishedReleases?.[u.roomID]?.token&&
    (!item.conditionCheck||stamp(item.conditionCheckAfter)<=verifiedAt)&&
    p!.completedMapUses?.[u.roomID]?.date!==p!.date&&!(stamp(p!.lastOccupiedAt?.[u.roomID])>=verifiedAt):
    item.readinessReason==='DEPARTURE'?departures.length===1&&departures[0].reservationID===item.reservationID&&sourceStatus(departures[0])==='checked_out'&&departures[0].checkOut===p!.date:
    item.readinessReason==='ROOM_MOVE'&&Boolean(item.roomMoveId)&&Number.isFinite(stamp(item.assignmentChangedAt))&&stamp(item.assignmentChangedAt)<=verifiedAt;
   if(!useKnown)return result('UNKNOWN','Inspection cannot be tied to the latest unit use',inspectedToday);
   let incomingCount:number;
   if(segmentIds!==undefined){
    if(!segmentCounts)return result('UNKNOWN','Incoming assignment coverage incomplete',inspectedToday);
    incomingCount=segmentCounts.get(u.roomID)??0;
   }else{
    // Older saved snapshots have reservation-level evidence only.
    if(!arrivalCoverage)return result('UNKNOWN','Incoming assignment coverage incomplete',inspectedToday);
    const assigned=p!.arrivals.filter(s=>onUnit(s,u.roomID)&&!terminal.has(sourceStatus(s)));
    const incoming=assigned.filter(s=>pending.has(sourceStatus(s))&&s.checkIn===p!.date&&date(s.checkOut)&&s.checkOut!>p!.date);
    if(assigned.length!==incoming.length||new Set(incoming.map(s=>s.reservationID)).size!==incoming.length)return result('UNKNOWN','Incoming assignment ambiguous or conflicting',inspectedToday);
    incomingCount=incoming.length;
   }
   if(incomingCount>1)return result('UNKNOWN','Incoming assignment ambiguous or conflicting',inspectedToday);
   return incomingCount===1?result('INCOMING','Exact incoming assignment; inspection passed since last use',inspectedToday):result('VACANT','Vacant; inspection passed since last use; no assignment/hold/block',inspectedToday);
  }).sort((a,b)=>(a.bedNumber??999)-(b.bedNumber??999));
  return{roomId:room.id,units,mappingUnknown,...(input.roomHolds.has(room.id)?{houseHold:true as const}:{})};
 });
 const located=new Set(rooms.flatMap(room=>room.units.map(unit=>unit.unitId)));
 const unlocatedHolds=[...input.holds].filter(id=>!located.has(id)).length;
 const observedOccupancy={occupied:0,vacant:0,unknown:0};
 for(const unit of all) {
  const count=byId.get(unit.roomID);
  if(!count)continue;
  const occupancy=count===1?mapOccupancy(unit):'INCOMPLETE';
  byId.delete(unit.roomID);
  if(occupancy==='OCCUPIED')observedOccupancy.occupied++;
  else if(occupancy==='VACANT')observedOccupancy.vacant++;
  else observedOccupancy.unknown++;
 }
 return{...base,...(unlocatedHolds?{unlocatedHolds}:{}),...(p?.property?.id===INVENTORY_MAP_PROPERTY&&p.counts?.housekeepingAvailable&&all.length?{observedOccupancy}:{}),current,rooms,unplacedUnits:mapped.filter(x=>!x.mapping.houseRoomId).length};
}
