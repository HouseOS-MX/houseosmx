import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {Requirement} from './requirement';
import {currentBedOccupancy,exactUnitCounts} from './room-physical-state';

const propertyId='8335835769864192';
export const assignmentHistoryScope='frontdesk-assignment-history';
export type BedOccupancyHistory=Record<string,string>;

/** One last confirmed occupancy time per physical bed. It survives the next
 * checkout, so that a later vacancy cannot revive an earlier move reminder. */
export function withConfirmedOccupancy(previous:BedOccupancyHistory,snapshot:CloudbedsTodaySnapshot,now:number,maxAgeMs:number){
  const observed=Date.parse(snapshot.asOf),age=now-observed;
  if(snapshot.property?.id!==propertyId||!Number.isFinite(age)||age<0||age>maxAgeMs||
    !snapshot.counts?.housekeepingAvailable||!Array.isArray(snapshot.housekeeping))return previous;
  const counts=exactUnitCounts(snapshot.activity?.inHouseUnitIds,snapshot.activity?.inHouseUnits);
  if(!counts)return previous;
  const unique=new Set<string>(),duplicates=new Set<string>();
  for(const unit of snapshot.housekeeping){
    if(unique.has(unit.roomID))duplicates.add(unit.roomID);
    unique.add(unit.roomID);
  }
  const next={...previous};
  for(const unit of snapshot.housekeeping){
    if(duplicates.has(unit.roomID)||counts.get(unit.roomID)!==1||currentBedOccupancy(unit,1)!=='OCCUPIED'||
      !mapCloudbedsUnit(unit.roomID,unit.roomName).houseRoomId)continue;
    if(!(Date.parse(previous[unit.roomID])>=observed))next[unit.roomID]=snapshot.asOf;
  }
  return next;
}

export function roomMoveClearedFromPanel(row:Requirement,occupied:BedOccupancyHistory,asOf:string){
  if(row.propertyId!==propertyId||row.policy.source!=='PUBLISHED_STANDARD'||row.policy.creationIssue)return false;
  let unitId:string|undefined;
  if(row.source==='GUEST'&&row.subjectType==='GUEST_CASE'&&row.subjectId===row.sourceRef&&row.policy.standardId==='std-frontdesk-room-move-turnover'){
    unitId=/^FD-AUTO-MOVE-[^-]+-(\d+-\d+)-\d{4}-\d{2}-\d{2}$/.exec(row.sourceRef)?.[1];
  }else if(row.source==='CLOUDBEDS'&&row.policy.standardId==='std-cloudbeds-turnover'){
    const move=/^turnover-(\d{4}-\d{2}-\d{2})-(\d+-\d+):move:room-move:([^:]+):[^:]+:([^>]+)>([^>]+)$/.exec(row.sourceRef);
    if(move&&move[1]===move[3]&&move[4].split('|').includes(move[2])&&!move[5].split('|').includes(move[2]))unitId=move[2];
  }
  if(!unitId)return false;
  const at=Date.parse(occupied[unitId]);
  const moved=Math.max(Date.parse(row.createdAt),Date.parse(row.policy.guestCaseReopenedAt||row.createdAt));
  return at>moved&&at<=Date.parse(asOf);
}
