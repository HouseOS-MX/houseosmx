import type {CloudbedsTodaySnapshot} from './cloudbeds';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {inspectionProperty} from '@/domain/bed-inspection-report';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {apapacho} from '@/config/properties/apapacho';
import {confirmedUnitCheckIn,exactUnitCounts} from '@/domain/room-physical-state';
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

export async function captureInspectionHistory(pms:CloudbedsTodaySnapshot,queue:CloudbedsWorkQueue){
  const day=operatingDateFor(new Date(pms.asOf));
  const scope=inspectionHistoryScope(day);
  for(let attempt=0;attempt<2;attempt++){
    const doc=await getSharedDocumentRaw(scope);
    const rows:Observation[]=doc?(doc.state as {rows:Observation[]}).rows:[];
    if(!Array.isArray(rows))throw Error('Invalid inspection history');
    const next=observeTurnovers(rows,pms,queue);
    if(next===rows)return;
    const result=await saveSharedDocument(scope,{rows:next},doc?.revision??0,'SYSTEM · Occupancy after release');
    if(result.ok)return;
  }
  throw Error('Inspection history changed during refresh');
}
