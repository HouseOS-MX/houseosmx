import type {CloudbedsTodaySnapshot as Snapshot} from './cloudbeds';
import {exactUnitCounts} from '@/domain/room-physical-state';
import {turnoverTrainingClock} from '@/domain/turnover-training';

// Unit IDs only. These observations explain changes, never release a unit or prove inspection.
export type TurnoverDay={due:string[];overnight:string[];unblocked:string[];blocked:string[]};
export function turnoverObservations(previous:Snapshot|null,next:Snapshot):TurnoverDay{
 const prior=previous?.property.id===next.property.id&&previous.date<=next.date?previous:null;
 const same=prior?.date===next.date?prior.turnoverDay:undefined;
 const due=new Set(same?.due);
 for(const id of next.activity?.checkoutUnitIds??[])due.add(id);
 const overnight=new Set(same?.overnight),unblocked=new Set(same?.unblocked);
 const blocked=new Set(prior?.turnoverDay?.blocked??prior?.housekeeping.filter(u=>u.roomBlocked).map(u=>u.roomID));
 const clock=turnoverTrainingClock(new Date(next.asOf));
 const occupied=exactUnitCounts(next.activity?.inHouseUnitIds,next.activity?.inHouseUnits);
 if(next.counts.housekeepingAvailable)for(const unit of next.housekeeping){
  const id=unit.roomID;
  if(!id||next.housekeeping.filter(x=>x.roomID===id).length!==1)continue;
  if(unit.roomBlocked){blocked.add(id);unblocked.delete(id);}
  else if(unit.roomBlocked===false&&unit.blockKnown!==false&&blocked.delete(id))unblocked.add(id);
  if(unit.roomOccupied||occupied?.has(id)){
   overnight.delete(id);unblocked.delete(id);
  }else if(clock?.date===next.date&&clock.minute<420&&occupied&&unit.roomOccupied===false&&!unit.roomBlocked){
   overnight.add(id);
  }
 }
 return {due:[...due],overnight:[...overnight],unblocked:[...unblocked],blocked:[...blocked]};
}
