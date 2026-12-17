import type {CloudbedsTodaySnapshot as Snapshot} from './cloudbeds';
import {bedEntryHold,exactUnitCounts} from '@/domain/room-physical-state';
import {operatingDateFor} from '@/domain/operating-day';
import {useTag} from './map-unit-use';

export function conditionToken(id:string,date:string){
 return useTag(JSON.stringify(['condition',id,date]));
}

// A released block or a reversal after observed occupancy needs inspection.
// A new reservation alone is never evidence of use. Keep the prior-release
// work key separate from any actual checkout on the same service day.
export function withConditionChecks(today:Snapshot):Snapshot{
 const {activity,mapUseHistory:history,turnoverDay:trace,unfinishedReleases:prior}=today;
 const occupied=exactUnitCounts(activity?.inHouseUnitIds,activity?.inHouseUnits);
 const pending=exactUnitCounts(activity?.pendingArrivalUnitIds,activity?.pendingArrivalUnits);
 const source=Date.parse(today.asOf);
 if(!prior||!trace||!history||!today.completedMapUses||!today.lastOccupiedAt||!occupied||!pending||
    !Number.isFinite(source)||!today.counts.housekeepingAvailable||today.property.id!=='8335835769864192')return today;
 const releases={...prior};
 for(const unit of today.housekeeping){
  const id=unit.roomID,last=today.lastOccupiedAt[id],used=Date.parse(last??'');
  const existing=prior[id];
  const vacant=!occupied.has(id)&&unit.occupancyState==='VACANT'&&unit.roomOccupied===false&&unit.sourceRoomOccupied!==true;
  if(!vacant||unit.roomBlocked||trace.blocked.includes(id)){
   // A later clearance must not inherit a pass from before the restriction.
   if(existing?.checkAfter){
    const {date,token}=existing;
    releases[id]={date,token};
   }
   continue;
  }
  if(!id||unit.roomBlocked!==false||bedEntryHold(unit,today.property.id)||
     today.housekeeping.filter(row=>row.roomID===id).length!==1||(pending.get(id)??0)>1||
     today.completedMapUses[id]?.date===today.date||activity?.checkoutUnitIds?.includes(id)||
     (last&&(!Number.isFinite(used)||used>=source)))continue;
  const ended=trace.unblocked.includes(id);
  const returned=Number.isFinite(used)&&operatingDateFor(new Date(used))===today.date&&pending.get(id)===1;
  if(!ended&&!returned)continue;
  const previous=history.units[id];
  const release=existing??(previous?.stay&&previous.segment?{
    date:previous.date,token:useTag(JSON.stringify([id,previous.date,previous.stay,previous.segment]))
  }:{date:today.date,token:conditionToken(id,today.date)});
  if(release.date<history.from||release.date>today.date)continue;
  const after=Date.parse(existing?.checkAfter??'');
  const reason=ended?'BLOCK_ENDED':'OCCUPANCY_ENDED';
  releases[id]={...release,checkReason:reason,checkAfter:existing?.checkReason===reason&&
    after<=source&&(!last||after>used)?existing.checkAfter:today.asOf};
 }
 return {...today,unfinishedReleases:releases};
}
