import {describe,expect,it} from 'vitest';
import {overviewRoomMap,displayRoomMap} from '@/domain/overview-room-map';

const beds=Array.from({length:6},(_,i)=>({
 roomID:'unit-'+(i+1),roomName:'02 - bed '+(i+1),roomCondition:'clean',
 roomBlocked:[2,4,5].includes(i+1),roomOccupied:[1,3,6].includes(i+1),
}));
function room(holds:string[],houseHoldsUnavailable=false,units=beds){
 return overviewRoomMap({housekeeping:units},[],{},{},new Set(holds),{verifiedOnly:true,houseHoldsUnavailable}).find(row=>row.room.id==='room-2')!;
}
describe('room map block sources',()=>{
 it('counts unique Cloudbeds beds and labels the separate House OS bed even if occupied',()=>{
  const row=room(['unit-1','unit-1','unit-1']);
  expect(row.occupancyLabel).toBe('3/6 occupied');
  expect(row.readinessLabel).toBe('3 Cloudbeds blocks · House OS hold · Bed 1 · release prohibited');
  expect(row.status).toBe('BLOCKED');
 });
 it('keeps overlapping sources and follows Cloudbeds when a block is removed',()=>{
  expect(room(['unit-2']).readinessLabel).toContain('3 Cloudbeds blocks · House OS hold · Bed 2');
  const cleared=beds.map(unit=>({...unit,roomBlocked:false}));
  expect(room(['unit-2'],false,cleared).readinessLabel).toBe('House OS hold · Bed 2 · release prohibited');
  expect(room([]).readinessLabel).toBe('3 Cloudbeds blocks · release prohibited');
  expect(room([],false,cleared).status).toBe('OCCUPIED');
 });
 it('does not present unavailable or expired evidence as a confirmed inventory block',()=>{
  expect(room(['unit-1'],true).readinessLabel).toBe('3 Cloudbeds blocks · House OS hold status unavailable · release prohibited');
  const expired=displayRoomMap({state:'FAILED',asOf:null,data:[room(['unit-1'])]},Date.now()).find(row=>row.room.id==='room-2');
  expect(expired?.readinessLabel).toBe('Recorded House hold · release prohibited');
 });
});

