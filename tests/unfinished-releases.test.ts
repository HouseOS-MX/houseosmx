import {it,expect} from 'vitest';
import {unfinishedReleases} from '@/server/unfinished-releases';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {useTag} from '@/server/map-unit-use';
import {priorInspectionCoversUse} from '@/server/map-prior-inspections';
import {buildHouseInventoryMap, type MapInspectionProof} from '@/domain/house-inventory-map';
import {createTurnoverAcceptanceRecord, TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';
import {trainingContextForQueue,verificationBedList} from '@/domain/turnover-training';
import {activeBlockingTurnoverDefects} from '@/domain/housekeeping-defects';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';

const date='2026-12-13',asOf=date+'T20:10:00Z',propertyId='8335835769864192';
const pass:MapInspectionProof={unitId:'A',workId:'turnover-2026-12-12-A',sourceRef:'turnover-2026-12-12-A',
 reservationId:'fixture',requirementId:'test',roomMoveId:null,verifiedAt:'2026-12-12T21:00:00Z',propertyId};
function fixture(){
 const release={date:'2026-12-12',stay:useTag('fixture'),segment:useTag('fixture-segment')};
 const today={property:{id:propertyId},date,asOf,counts:{housekeepingAvailable:true,departures:0,arrivals:1},
  activity:{inHouseUnits:0,inHouseUnitIds:[],pendingArrivalUnits:1,pendingArrivalUnitIds:['A'],lateArrivalUnitIds:[]},
  departures:[],inHouse:[],arrivals:[{reservationID:'next',status:'confirmed',assignedRooms:[{roomID:'A',roomName:'1 PR el aqua melon f1'}]}],
  housekeeping:['1 PR el aqua melon f1','2 - bed 4'].map((roomName,i)=>({roomID:i?'B':'A',roomName,roomOccupied:false,roomBlocked:false,occupancyState:'VACANT'})),
  completedMapUses:{},lastOccupiedAt:{A:'2026-12-12T13:40:00Z'},mapUseHistory:{from:'2026-12-01',through:'2026-12-12',units:{A:release,B:release}}
 } as unknown as CloudbedsTodaySnapshot;
 today.unfinishedReleases=unfinishedReleases(today,[],[{...pass,verifiedAt:'2026-12-06T22:00:00Z'}]);
 return today;
}
function build(today:CloudbedsTodaySnapshot,current=true){
 return {...buildCloudbedsOperationsQueue(today,{sourceConfirmation:{at:asOf,current},trainingPolicy:{enabled:true,available:true,propertyId,revision:1}}),sourceFreshness:'LIVE'};
}
it('recovers the private room once and the dorm bed once without manufacturing a departure or a pass',()=>{
 const today=fixture(),queue=build(today);
 expect(queue.counts.departures).toBe(0);
 expect(verificationBedList(queue,{},new Set(),new Date(asOf)).map(i=>i.roomID)).toEqual(['A','B']);
 expect(queue.turnover.every(t=>t.readinessReason==='PRIOR_RELEASE')).toBe(true);
 expect(unfinishedReleases(today,[],[pass])).not.toHaveProperty('A');
 expect(unfinishedReleases(today,[],[])).toHaveProperty('A');
 expect(activeBlockingTurnoverDefects([{sourceWorkId:'turnover-2026-12-12-A',defectImpact:'BLOCKING',status:'OPEN'} as never],'turnover-2026-12-13-A_prior')).toHaveLength(1);
});
it('requires a linked physical acceptance and retains it after rollover until later use',()=>{
 const today=fixture(),queue=build(today),item=queue.turnover.find(t=>t.roomID==='A')!;
 const proof={...pass,workId:item.id,sourceRef:item.id,reservationId:item.reservationID,verifiedAt:asOf};
 const acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Desk',asOf);
 const work={[item.id]:{status:'VERIFIED' as const,evidence:[],acceptance}};
 const state=(proofs:MapInspectionProof[],saved:typeof work|{}={})=>buildHouseInventoryMap({
  today,current:true,confirmedAt:asOf,now:Date.parse(asOf),workCurrent:true,holdsKnown:true,
  holds:new Set(),roomHolds:new Set(),unconfirmed:new Set(),turnover:queue.turnover,training:trainingContextForQueue(queue),
  work:saved,proofs,requirementIds:new Map([[item.id,'test']])
 }).rooms[0].units[0];
 expect(state([]).state).toBe('INSPECTION');
 expect(state([],work).state).toBe('ASSIGNED');
 expect(state([proof],work)).toMatchObject({state:'INCOMING',inspectedToday:true});
 expect(verificationBedList(queue,work,new Set(),new Date(asOf)).map(i=>i.roomID)).toEqual(['B']);
 const next={...today,date:'2026-12-14',asOf:'2026-12-14T20:00:00Z'};
 expect(unfinishedReleases(next,[],[proof])).not.toHaveProperty('A');
 expect(priorInspectionCoversUse(proof,next,today.mapUseHistory!.units,[])).toBe(true);
 next.lastOccupiedAt={A:'2026-12-13T21:00:00Z'};
 expect(priorInspectionCoversUse(proof,next,today.mapUseHistory!.units,[])).toBe(false);
});
it('never releases on assignment alone or with stale, blocked, occupied, ambiguous or later conflicting evidence',()=>{
 const today=fixture(),a=today.housekeeping[0];
 expect(build(today,false).turnover).toHaveLength(0);
 expect(build({...today,unfinishedReleases:{}}).turnover).toHaveLength(0);
 for(const change of [{roomOccupied:true},{roomBlocked:true},{sourceRoomOccupied:true},{doNotDisturb:true},{refusedService:true},{blockKnown:false}]){
  expect(build({...today,housekeeping:[{...a,...change}]}).turnover).toHaveLength(0);
 }
 expect(build({...today,housekeeping:[a,a]}).turnover).toHaveLength(0);
 expect(build({...today,activity:undefined}).turnover).toHaveLength(0);
 expect(build({...today,lastOccupiedAt:{A:asOf}}).turnover.map(t=>t.roomID)).toEqual(['B']);
 expect(build({...today,completedMapUses:{A:{date,stay:'other',segment:'other'}}}).turnover.map(t=>t.roomID)).toEqual(['B']);
});
it('carries a physical room move and ignores an unused reservation change',()=>{
 const today=fixture();
 const move={id:'fixture-move',operatingDate:'2026-12-12',fromPhase:'IN_HOUSE',toPhase:'IN_HOUSE',detectedAt:'2026-12-12T21:15:00Z',removedUnits:[{roomID:'A'}],addedUnits:[{roomID:'B'}]};
 expect(unfinishedReleases(today,[move as never],[pass])).toHaveProperty('A');
 expect(unfinishedReleases(today,[{...move,fromPhase:'ARRIVAL'} as never],[pass])).not.toHaveProperty('A');
});
it('does not transfer a prior inspection to another checkout on the same day',()=>{
 const today=fixture();
 today.departures=[{reservationID:'new',guestName:'New',checkIn:'2026-12-12',checkOut:date,status:'checked_out',occupiedUnits:1,assignedRooms:[today.housekeeping[0]]} as never];
 const current=build(today).turnover.filter(t=>t.roomID==='A');
 expect(current).toHaveLength(1);
 expect(current[0]).toMatchObject({id:'turnover-2026-12-13-A',readinessReason:'DEPARTURE',reservationID:'new'});
});

it.each(['doNotDisturb','refusedService'] as const)('shows a restricted prior release in desk review until %s clears',field=>{
 const today=fixture();
 today.housekeeping[0][field]=true;
 const project=()=>{
  const queue=build(today);
  const map=buildHouseInventoryMap({today,current:true,confirmedAt:asOf,now:Date.parse(asOf),workCurrent:true,holdsKnown:true,
   holds:new Set(),roomHolds:new Set(),unconfirmed:new Set(),turnover:queue.turnover,training:trainingContextForQueue(queue),
   work:{},proofs:[],requirementIds:new Map()});
  return {unit:map.rooms[0].units[0],ids:verificationBedList(queue,{},new Set(),new Date(asOf)).map(item=>item.roomID)};
 };
 const held=project();
 expect(held.unit.entryHold).toBe(field==='doNotDisturb'?'Do Not Disturb':'Service refused');
 expect(held.ids).not.toContain('A');
 today.housekeeping[0][field]=false;
 const clear=project();
 expect(clear.unit.state).toBe('INSPECTION');
 expect(clear.ids).toContain('A');
});
