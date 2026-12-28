import type {CloudbedsTodaySnapshot} from './cloudbeds';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {inspectionProperty} from '@/domain/bed-inspection-report';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {apapacho} from '@/config/properties/apapacho';
import {bedEntryHold,confirmedUnitCheckIn,exactUnitCounts} from '@/domain/room-physical-state';
import {inspectionDeadline,validInspectionReleases,type InspectionReleases} from '@/domain/turnover-inspection-deadline';
import {currentPhysicalBlocks} from './current-physical-blocks';
import {operatingDateFor} from '@/domain/operating-day';
import {getSharedDocumentRaw,saveSharedDocument} from './house-store';

export const inspectionHistoryScope=(day:string)=>'inspection-occupancy-'+inspectionProperty+'-'+day;
export type Observation={roomID:string;workId:string;label:string;occupiedAt?:string};

// Remember a release even when it disappears from the queue at check-in.
// No guest data and no changes to the inspection, original sheet or work status.
export function observeTurnovers(previous:Observation[],pms:CloudbedsTodaySnapshot,queue:CloudbedsWorkQueue){
  const counts=exactUnitCounts(pms.activity?.inHouseUnitIds,pms.activity?.inHouseUnits);
  if(!counts||!pms.counts.housekeepingAvailable||queue.asOf!==pms.asOf||queue.date!==pms.date||
    queue.property?.id!==inspectionProperty||pms.property.id!==inspectionProperty||queue.sourceFreshness!=='LIVE')return previous;
  const rows=previous.slice();
  for(const unit of pms.housekeeping){
    const roomID=unit.roomID;
    if(pms.housekeeping.filter(u=>u.roomID===roomID).length!==1)continue;
    const mapped=mapCloudbedsUnit(roomID,unit.roomName);
    const room=apapacho.rooms.find(r=>r.id===mapped.houseRoomId);
    if(!room||(room.kind==='PRIVATE'?mapped.bedNumber!==null:!mapped.bedNumber))continue;
    const label=String(mapped.houseRoomNumber).padStart(2,'0')+' · '+room.name+(mapped.bedNumber?' · Bed '+mapped.bedNumber:'');
    const use=pms.completedMapUses?.[roomID];
    const released=queue.turnover.find(t=>t.roomID===roomID&&t.kind==='TURNOVER'&&t.workReleased===true);
    const workId=use?.date===pms.date&&use.segment?'turnover-'+pms.date+'-'+roomID:released?.id;
    const occupied=confirmedUnitCheckIn(unit,counts.get(roomID));
    if(workId&&!rows.some(r=>r.workId===workId)){
      rows.push({roomID,workId,label});
    }
    if(!occupied)continue;
    for(let i=0;i<rows.length;i++){
      const row=rows[i];
      if(row.roomID===roomID&&!row.occupiedAt)rows[i]={...row,occupiedAt:pms.asOf};
    }
  }
  return rows.length===previous.length&&rows.every((r,i)=>r===previous[i])?previous:rows;
}

// Do not retrofit a release time onto old reoccupation rows. A checkout
// record and an occupied bed in the same snapshot do not prove a turnover.
// Keep one obligation for each physical unit on the day it was released.
export function observeInspectionReleases(previous:InspectionReleases|undefined,pms:CloudbedsTodaySnapshot,queue:CloudbedsWorkQueue,legacy:Observation[]=[]){
  const at=Date.parse(pms.asOf),date=operatingDateFor(new Date(at));
  const counts=exactUnitCounts(pms.activity?.inHouseUnitIds,pms.activity?.inHouseUnits);
  if(!counts||!pms.counts.housekeepingAvailable||!pms.housekeeping.length||queue.asOf!==pms.asOf||
     queue.date!==pms.date||queue.property?.id!==inspectionProperty||pms.property.id!==inspectionProperty||
     queue.sourceFreshness!=='LIVE'||(previous&&Date.parse(previous.asOf)>=at))return previous;
  const cutoff=inspectionDeadline(date);
  const releases=new Map(previous?.rows.map(r=>[r.roomID,r]));
  const inventory=pms.housekeeping.map(unit=>({unit,mapping:mapCloudbedsUnit(unit.roomID,unit.roomName)}));
  const sameDay=pms.date===date;
  let incomplete=!!(sameDay&&pms.activity?.diagnostics?.departures?.state==='INCOMPLETE');
  const ids=new Set(releases.keys());
  if(sameDay)for(const item of queue.turnover){
    if(item.kind==='TURNOVER'&&item.roomID&&item.workReleased&&
      (item.readinessReason==='DEPARTURE'||item.readinessReason==='ROOM_MOVE')&&!item.conditionCheck&&!item.priorReleaseDate)ids.add(item.roomID);
  }
  for(const roomID of ids){
    const old=releases.get(roomID);
    if(old?.occupiedAt)continue;
    const entry=inventory.find(r=>r.unit.roomID===roomID);
    if(!entry){incomplete=true;continue;}
    const {unit,mapping}=entry;
    const {houseRoomId,bedNumber}=mapping;
    const room=apapacho.rooms.find(r=>r.id===houseRoomId);
    if(!houseRoomId||!room||(room.kind==='PRIVATE'?bedNumber!==null:!bedNumber)||
      inventory.filter(r=>r.unit.roomID===roomID||r.mapping.houseRoomId===houseRoomId&&r.mapping.bedNumber===bedNumber).length!==1||
      (old&&(old.houseRoomId!==houseRoomId||old.bedNumber!==bedNumber))){
      incomplete=true;continue;
    }
    const items=queue.turnover.filter(t=>t.roomID===roomID);
    const item=items[0];
    const locked=old&&Date.parse(old.releasedAt)<=cutoff&&at>cutoff;
    // The following calendar day's checkouts cannot create, revoke or
    // relabel yesterday's work. Continue to watch for overnight first use.
    if(sameDay&&!locked&&old&&(item?.releaseState==='LATE_CHECKOUT_HOLD'||item?.releaseState==='DEPARTURE_CONFIRMATION_REQUIRED')){
      releases.delete(roomID);continue;
    }
    if(confirmedUnitCheckIn(unit,counts.get(roomID))){
      if(old)releases.set(roomID,{...old,occupiedAt:pms.asOf});
      continue;
    }
    if(locked||!sameDay)continue;
    if(items.length>1||counts.has(roomID)||unit.occupancyState==='INCOMPLETE'||unit.blockKnown===false){
      incomplete=true;continue;
    }
    if(queue.physicalBlocks?.status!=='CURRENT'){incomplete=true;continue;}
    if(queue.physicalBlocks.unitIds.includes(roomID)||unit.roomBlocked||bedEntryHold(unit,inspectionProperty)||item?.entryHold||
       item?.roomBlocked||!item||!item.workReleased){
      releases.delete(roomID);continue;
    }
    const workId='turnover-'+date+'-'+roomID;
    if(item.kind!=='TURNOVER'||item.id!==workId||item.ownerFunction!=='Cleaning'||item.releaseState!=='RELEASED'||
      item.houseRoomId!==houseRoomId||item.bedNumber!==bedNumber||!['EXACT_ID','EXACT_LABEL'].includes(item.mappingConfidence??'')||
      item.conditionCheck||item.priorReleaseDate||item.confirmedCheckIn||item.roomOccupied!==false||item.roomBlocked!==false||
      unit.roomOccupied!==false||unit.occupancyState!=='VACANT'||unit.sourceRoomOccupied===true||unit.roomBlocked!==false){
      incomplete=true;continue;
    }
    if(item.readinessReason==='DEPARTURE'){
      const use=pms.completedMapUses?.[roomID];
      // A reservation that was never physically used, or a stale assignment
      // whose last use was yesterday, is not a new check-out.
      if(!(use?.date===date&&use.segment)){
        if(!Array.isArray(pms.activity?.checkoutUnitIds)){incomplete=true;continue;}
        if(!pms.activity.checkoutUnitIds.includes(roomID)||pms.activity.unusedDepartureUnitIds?.includes(roomID)||
          pms.activity.lateArrivalUnitIds?.includes(roomID))continue;
      }
    }else if(item.readinessReason!=='ROOM_MOVE'||!item.roomMoveVacancyConfirmed||
      !item.roomMoveId||!item.previousRoomIDs?.includes(roomID)||item.requirementSourceRef!==workId+':move:'+item.roomMoveId){
      incomplete=true;continue;
    }
    if(!old){
      const inProgress=!previous&&item.readinessReason==='DEPARTURE'&&!pms.turnoverDay?.unblocked.includes(roomID)&&
        legacy.some(r=>r.roomID===roomID&&r.workId===workId&&!r.occupiedAt);
      releases.set(roomID,{roomID,workId,houseRoomId,bedNumber,releasedAt:pms.asOf,...(inProgress?{inProgress:true as const}:{})});
    }
  }
  return {asOf:pms.asOf,rows:[...releases.values()],...(incomplete?{incomplete:true}:{})};
}

export async function captureInspectionHistory(pms:CloudbedsTodaySnapshot,queue:CloudbedsWorkQueue){
  const day=operatingDateFor(new Date(pms.asOf));
  const scope=inspectionHistoryScope(day);
  const candidates=queue.turnover.flatMap(t=>t.roomID&&t.houseRoomId&&t.kind==='TURNOVER'&&t.workReleased&&
    (t.readinessReason==='DEPARTURE'||t.readinessReason==='ROOM_MOVE')?
      [{unitId:t.roomID,houseRoomId:t.houseRoomId,workId:t.id}]:[]);
  // Reuse the turnover sheet's saved House, maintenance and individual bed
  // restrictions. No new provider requests, checks or inspection writes.
  const physicalBlocks=queue.physicalBlocks??(day===queue.date&&candidates.length?
    await currentPhysicalBlocks(queue,undefined,candidates):{status:'CURRENT' as const,unitIds:[]});
  for(let attempt=0;attempt<2;attempt++){
    const doc=await getSharedDocumentRaw(scope);
    const state=doc?.state as {rows:Observation[];releases?:InspectionReleases}|undefined;
    const rows=doc?state?.rows:[];
    if(!Array.isArray(rows)||state?.releases!==undefined&&!validInspectionReleases(state.releases,day))throw Error('Invalid inspection history');
    if(state?.releases&&Date.parse(state.releases.asOf)>=Date.parse(pms.asOf))return;
    const next=observeTurnovers(rows,pms,queue);
    const releases=observeInspectionReleases(state?.releases,pms,{...queue,physicalBlocks},rows);
    if(next===rows&&releases===state?.releases)return;
    const result=await saveSharedDocument(scope,{...state,rows:next,releases},doc?.revision??0,'SYSTEM · Occupancy after release');
    if(result.ok)return;
  }
  throw Error('Inspection history changed during refresh');
}
